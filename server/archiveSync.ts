/**
 * Keeps local/default-archive.json up to date from this computer's WeChat — no browser needed.
 *
 * `npm run sync` runs it once (scripts/sync.mjs); the dev / preview server and `npm run share`
 * run that script in a child process every so often, so the chat stays current while either
 * is up. The WeChat databases always hold the whole history, so a sync extracts the chat again
 * and lets the fresh copy replace the stretch of time it covers (see mergeLatest).
 *
 * Several processes may touch the file (the page saving a bookmark, the share server's timer,
 * a scheduled task), so every read-modify-write holds a small lock file and replaces the
 * archive atomically.
 */
import { closeSync, existsSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mergeLatest } from '../src/lib/archive'
import { applyParticipantRoles, parseChatFile } from '../src/lib/importer'
import { decodeSnapshotRows, encodeSnapshotRows, type ArchiveOrigin, type SnapshotPayload } from '../src/lib/rows'
import type { ArchiveExtras, Profile, Speaker } from '../src/types'
import { ensureDecryptedDir, loadKeyMap, resolveDbStorage } from './wechatDecryptor'
import { extractChat, listSessions, resolveDecryptedDir } from './wechatExtractor'

export function archivePaths(root = process.cwd()) {
  return {
    archive: resolve(root, 'local', 'default-archive.json'),
    status: resolve(root, 'local', 'sync-status.json'),
    log: resolve(root, 'local', 'sync.log'),
  }
}

export interface SyncResult {
  /** updated: new messages were written; unchanged: already current; skipped: nothing to sync from */
  status: 'updated' | 'unchanged' | 'skipped' | 'error'
  added: number
  total: number
  message: string
  checkedAt: string
}

/** What the page shows: when the archive was last checked and last changed. */
export interface SyncStatus {
  checkedAt: string
  result: SyncResult
  /** last time a sync brought in new messages */
  updatedAt?: string
}

/* ---------------------------------- lock --------------------------------- */

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** Runs `work` while holding `<file>.lock`; a lock older than two minutes is taken as abandoned. */
export async function withLock<T>(file: string, work: () => T | Promise<T>): Promise<T> {
  const lock = `${file}.lock`
  for (let attempt = 0; ; attempt += 1) {
    try {
      closeSync(openSync(lock, 'wx'))
      break
    } catch {
      try {
        if (Date.now() - statSync(lock).mtimeMs > 120_000) unlinkSync(lock)
      } catch {
        // gone in the meantime
      }
      if (attempt > 100) throw new Error('默认档案正被另一个进程占用')
      await sleep(200)
    }
  }
  try {
    return await work()
  } finally {
    try {
      unlinkSync(lock)
    } catch {
      // already removed
    }
  }
}

export function readArchive(file: string): SnapshotPayload | null {
  if (!existsSync(file)) return null
  try {
    const payload = JSON.parse(readFileSync(file, 'utf8')) as SnapshotPayload
    return payload.version === 1 && Array.isArray(payload.rows) ? payload : null
  } catch {
    return null
  }
}

/** Replaces the file in one step, so readers never see half of it. */
export function writeArchive(file: string, payload: SnapshotPayload) {
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, JSON.stringify(payload))
  renameSync(temp, file)
}

/** Saves names, bookmarks, notes and words from the page without touching the messages. */
export async function patchArchive(file: string, change: { profile?: Profile; extras?: ArchiveExtras }) {
  return withLock(file, () => {
    const current = readArchive(file)
    if (!current) throw new Error('没有默认档案')
    writeArchive(file, {
      ...current,
      ...(change.profile ? { profile: change.profile } : {}),
      ...(change.extras ? { extras: change.extras } : {}),
    })
  })
}

/* ---------------------------------- sync --------------------------------- */

/** The contact the archive came from; older archives only have it in their file name. */
function originOf(payload: SnapshotPayload, dir: string): ArchiveOrigin | null {
  if (payload.origin?.kind === 'wechat' && payload.origin.username) return payload.origin
  const name = payload.sourceName.match(/^(?:chat_|微信_)(.+)\.json$/)?.[1]?.trim()
  if (!name) return null
  const matches = listSessions(dir).sessions.filter((session) => [session.name, session.remark, session.nickname].includes(name))
  return matches.length === 1 ? { kind: 'wechat', username: matches[0].username, name: matches[0].name } : null
}

export async function syncDefaultArchive(root = process.cwd()): Promise<SyncResult> {
  const paths = archivePaths(root)
  const checkedAt = new Date().toISOString()
  const result = (status: SyncResult['status'], message: string, added = 0, total = 0): SyncResult => ({ status, added, total, message, checkedAt })

  const payload = readArchive(paths.archive)
  if (!payload) return result('skipped', '还没有默认档案（npm run set-default）')
  const dbStorage = resolveDbStorage()
  const keyMap = loadKeyMap()
  if (!dbStorage) return result('skipped', '没有找到本机微信的 db_storage 目录')
  if (!Object.keys(keyMap).length) return result('skipped', '还没有数据库密钥：先在网页「导入聊天」里完成一次微信提取')

  // decrypt and read outside the lock: it takes a while and the file isn't touched yet
  const decrypt = ensureDecryptedDir(dbStorage, keyMap)
  const dir = resolveDecryptedDir(decrypt.dir)
  if (!dir) return result('error', '解密微信数据库失败')
  const origin = originOf(payload, dir)
  if (!origin) return result('skipped', '这份默认档案不是从本机微信提取的，无法自动更新')
  const parsed = parseChatFile(JSON.stringify(extractChat(dir, origin.username)), `微信_${origin.name}.json`)
  if (parsed.status === 'error') return result('error', parsed.diagnostics.find((item) => item.severity === 'error')?.message ?? '解析失败')
  const roles: Record<string, Speaker> = {}
  parsed.participants.forEach((participant) => {
    if (participant.suggestedRole !== 'unknown') roles[participant.name] = participant.suggestedRole
  })
  const fresh = applyParticipantRoles(parsed.messages, roles).sort((a, b) => a.ts - b.ts)

  return withLock(paths.archive, () => {
    // read again: the page may have saved a bookmark while WeChat was being read
    const current = readArchive(paths.archive)
    if (!current) return result('skipped', '默认档案不见了')
    const before = decodeSnapshotRows(current.rows)
    const { messages, added, rewritten } = mergeLatest(before, fresh)
    const changed = added > 0 || messages.length !== before.length || rewritten
    if (changed || !current.origin) {
      writeArchive(paths.archive, {
        ...current,
        origin,
        ...(changed ? { syncedAt: checkedAt, rows: encodeSnapshotRows(messages) } : {}),
      })
    }
    return changed
      ? result('updated', added > 0 ? `新增 ${added} 条消息` : '已更新', added, messages.length)
      : result('unchanged', '已经是最新的', 0, messages.length)
  })
}

export function readStatus(root = process.cwd()): SyncStatus | null {
  try {
    return JSON.parse(readFileSync(archivePaths(root).status, 'utf8')) as SyncStatus
  } catch {
    return null
  }
}

/** Remembers the last check (and the last time it brought something new) for the page. */
export function writeStatus(result: SyncResult, root = process.cwd()) {
  const previous = readStatus(root)
  const status: SyncStatus = {
    checkedAt: result.checkedAt,
    result,
    updatedAt: result.status === 'updated' ? result.checkedAt : previous?.updatedAt,
  }
  writeFileSync(archivePaths(root).status, JSON.stringify(status))
  return status
}
