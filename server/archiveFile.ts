/**
 * Reading and changing local/default-archive.json safely. Several processes touch it — the
 * dev server, the share server, the background sync — so every read-modify-write holds a lock
 * file and replaces the archive in one step.
 *
 * Deliberately knows nothing about WeChat: the share server, which faces the internet, loads
 * this module and must not be able to reach the chat databases or their keys.
 */
import { appendFileSync, closeSync, existsSync, openSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { applyExtrasOps, checkExtrasSize, normalizeExtras, parseExtrasOps, type ExtrasOp } from '../src/lib/extrasOps'
import type { SnapshotPayload } from '../src/lib/rows'
import type { ArchiveExtras, Profile, Speaker } from '../src/types'

export { ChangeError } from '../src/lib/extrasOps'

export function archivePaths(root = process.cwd()) {
  return {
    archive: resolve(root, 'local', 'default-archive.json'),
    status: resolve(root, 'local', 'sync-status.json'),
    log: resolve(root, 'local', 'sync.log'),
    /** what each of the two changed, with what was there before */
    changes: resolve(root, 'local', 'changes.log'),
  }
}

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
      if (attempt > 200) throw new Error('默认档案正被另一个进程占用')
      await sleep(50 + Math.random() * 100)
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
export async function writeArchive(file: string, payload: SnapshotPayload) {
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, JSON.stringify(payload))
  for (let attempt = 0; ; attempt += 1) {
    try {
      renameSync(temp, file)
      return
    } catch (error) {
      // Windows refuses the swap for the moment another process is reading the file
      if (attempt >= 20) {
        unlinkSync(temp)
        throw error
      }
      await sleep(50)
    }
  }
}

/** Saves the names and days from the settings page. */
export async function saveProfile(file: string, profile: Profile) {
  return withLock(file, async () => {
    const current = readArchive(file)
    if (!current) throw new Error('没有默认档案')
    await writeArchive(file, { ...current, profile })
  })
}

export interface ChangeResult {
  extras: ArchiveExtras
  /** the file's time before and after, so a page can tell whether it missed anything else */
  previousMtime: number
  archiveMtime: number
}

/** What a change is about to replace, for the log. */
function before(extras: ArchiveExtras, change: ExtrasOp) {
  if (change.op === 'wish.edit' || change.op === 'wish.remove') return extras.wishes.find((wish) => wish.id === change.id)
  if (change.op === 'comment.remove') return extras.comments.find((comment) => comment.id === change.id)
  if (change.op === 'note') return extras.notes[change.date]
  if (change.op === 'bookmark') return extras.bookmarks.includes(change.key)
  if (change.op === 'dictionary') return extras.dictionary
  return undefined
}

/** Keeps every change and what it replaced, so nothing either of them wrote is lost for good. */
function logChanges(file: string, extras: ArchiveExtras, ops: ExtrasOp[], by: Speaker) {
  const at = new Date().toISOString()
  try {
    if (existsSync(file) && statSync(file).size > 2_000_000) writeFileSync(file, readFileSync(file, 'utf8').split('\n').slice(-2000).join('\n'))
    appendFileSync(file, ops.map((change) => `${JSON.stringify({ at, by, ...change, before: before(extras, change) })}\n`).join(''))
  } catch {
    // the log is a safety net; failing to write it shouldn't lose the change itself
  }
}

/** Applies one person's changes to the newest file. Throws ChangeError for what isn't allowed. */
export async function changeExtras(paths: ReturnType<typeof archivePaths>, raw: unknown, by: Speaker): Promise<ChangeResult> {
  const ops = parseExtrasOps(raw, by)
  return withLock(paths.archive, async () => {
    const current = readArchive(paths.archive)
    if (!current) throw new Error('没有默认档案')
    const previousMtime = statSync(paths.archive).mtimeMs
    const old = normalizeExtras(current.extras)
    const extras = applyExtrasOps(old, ops, by)
    if (JSON.stringify(extras) === JSON.stringify(old)) return { extras: old, previousMtime, archiveMtime: previousMtime }
    checkExtrasSize(extras)
    logChanges(paths.changes, old, ops, by)
    await writeArchive(paths.archive, { ...current, extras })
    return { extras, previousMtime, archiveMtime: statSync(paths.archive).mtimeMs }
  })
}
