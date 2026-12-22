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
import { readFileSync, writeFileSync } from 'node:fs'
import { mergeLatest } from '../src/lib/archive'
import { applyParticipantRoles, parseChatFile } from '../src/lib/importer'
import { decodeSnapshotRows, encodeSnapshotRows, type ArchiveOrigin, type SnapshotPayload } from '../src/lib/rows'
import type { Speaker } from '../src/types'
import { archivePaths, readArchive, withLock, writeArchive } from './archiveFile'
import { ensureDecryptedDir, loadKeyMap, resolveDbStorage } from './wechatDecryptor'
import { extractChat, listSessions, resolveDecryptedDir } from './wechatExtractor'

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

  return withLock(paths.archive, async () => {
    // read again: the page may have saved a bookmark while WeChat was being read
    const current = readArchive(paths.archive)
    if (!current) return result('skipped', '默认档案不见了')
    const before = decodeSnapshotRows(current.rows)
    const { messages, added, rewritten } = mergeLatest(before, fresh)
    const changed = added > 0 || messages.length !== before.length || rewritten
    if (changed || !current.origin) {
      await writeArchive(paths.archive, {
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
