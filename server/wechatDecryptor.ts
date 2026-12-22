/**
 * Decrypts the live WeChat 4.x databases in place (`<wx>/db_storage/...`) using
 * per-database keys the user supplies once, writing plain SQLite copies into a
 * local cache that mirrors JunHaiChatExport's `decrypted/` layout — so the
 * existing extractor can read them and the analysis always reflects current data.
 *
 * Each database file is SQLCipher-like: 4096-byte pages, AES-256-CBC per page
 * with the IV stored in the page's 80-byte reserve. The key is looked up by the
 * file's own 16-byte salt (its first 16 bytes). Everything stays on this machine.
 */
import { execFile } from 'node:child_process'
import { createDecipheriv } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PAGE_SIZE = 4096
const RESERVE = 80 // 16-byte IV + 64-byte HMAC
const IV_OFFSET = PAGE_SIZE - RESERVE
const SQLITE_HEADER = Buffer.from('SQLite format 3\0', 'latin1')

const APP_DIR = join(homedir(), '.visual-chat-analysis')
const KEY_STORE = join(APP_DIR, 'wechat-keys.json')
const CACHE_DIR = join(APP_DIR, 'decrypted')

/* --------------------------------- keys ---------------------------------- */

export type KeyMap = Record<string, string>

export function loadKeyMap(): KeyMap {
  try {
    const parsed = JSON.parse(readFileSync(KEY_STORE, 'utf8')) as unknown
    if (parsed && typeof parsed === 'object') {
      const map: KeyMap = {}
      for (const [salt, key] of Object.entries(parsed as Record<string, unknown>)) {
        if (/^[0-9a-f]{32}$/i.test(salt) && typeof key === 'string' && /^[0-9a-f]{64}$/i.test(key)) {
          map[salt.toLowerCase()] = key.toLowerCase()
        }
      }
      return map
    }
  } catch {
    // no store yet or unreadable
  }
  return {}
}

/**
 * Parses a pasted key dump into (salt → key) pairs. Accepts the common layouts:
 * "salt <32hex>" / "key <64hex>" on separate lines, or a 32-hex and 64-hex token
 * on one line, in any order. A 32-hex token is a salt; the next 64-hex token is its key.
 */
export function parseKeyDump(text: string): KeyMap {
  const map: KeyMap = {}
  const tokens = text.toLowerCase().match(/[0-9a-f]{32,64}/g) ?? []
  let pendingSalt: string | null = null
  for (const token of tokens) {
    if (token.length === 32) {
      pendingSalt = token
    } else if (token.length === 64 && pendingSalt) {
      map[pendingSalt] = token
      pendingSalt = null
    }
  }
  return map
}

/** Writes the merged key map to the local store and returns added/total counts. */
function persistKeys(incoming: KeyMap): { added: number; total: number } {
  const before = loadKeyMap()
  const merged = { ...before, ...incoming }
  mkdirSync(APP_DIR, { recursive: true })
  writeFileSync(KEY_STORE, JSON.stringify(merged, null, 2), { mode: 0o600 })
  const added = Object.keys(incoming).filter((salt) => before[salt] !== incoming[salt]).length
  return { added, total: Object.keys(merged).length }
}

/** Merges pasted key pairs into the stored key map. */
export function saveKeys(text: string): { added: number; total: number } {
  return persistKeys(parseKeyDump(text))
}

export function hasKeys() {
  return Object.keys(loadKeyMap()).length > 0
}

/* ----------------------- automatic key extraction ------------------------ */

const SCAN_ERRORS: Record<string, string> = {
  weixin_not_running: '没有检测到正在运行的微信，请先打开并登录微信后再试。',
  db_storage_not_found: '找不到微信的 db_storage 目录。',
  no_databases: 'db_storage 目录里没有数据库文件。',
}

function resolveScanScript(): string | null {
  const candidates = [
    join(process.cwd(), 'server', 'wechatKeyScan.ps1'),
    (() => { try { return fileURLToPath(new URL('./wechatKeyScan.ps1', import.meta.url)) } catch { return '' } })(),
  ]
  return candidates.find((p) => p && existsSync(p)) ?? null
}

/**
 * Extracts database keys directly from the running Weixin process memory (no paste,
 * no JunHaiChatExport), using each file's salt as known plaintext, and merges them
 * into the local key store. Windows only; everything stays on this machine.
 */
export function autoScanKeys(dbStorage: string): Promise<{ added: number; total: number; scanned: number }> {
  return new Promise((resolvePromise, reject) => {
    if (process.platform !== 'win32') return reject(new Error('自动获取密钥目前仅支持 Windows。'))
    const script = resolveScanScript()
    if (!script) return reject(new Error('找不到密钥扫描脚本 wechatKeyScan.ps1。'))
    execFile(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-DbStorage', dbStorage],
      { maxBuffer: 16 * 1024 * 1024, windowsHide: true, timeout: 6 * 60 * 1000 },
      (error, stdout) => {
        if (error) return reject(new Error('读取微信内存失败：' + error.message))
        let parsed: Record<string, string> & { error?: string }
        try {
          parsed = JSON.parse(String(stdout).trim())
        } catch {
          return reject(new Error('扫描结果解析失败。'))
        }
        if (parsed.error) return reject(new Error(SCAN_ERRORS[parsed.error] ?? `扫描失败（${parsed.error}）`))
        const incoming: KeyMap = {}
        for (const [salt, key] of Object.entries(parsed)) {
          if (/^[0-9a-f]{32}$/i.test(salt) && typeof key === 'string' && /^[0-9a-f]{64}$/i.test(key)) {
            incoming[salt.toLowerCase()] = key.toLowerCase()
          }
        }
        if (!Object.keys(incoming).length) return reject(new Error('没有从微信内存中提取到任何密钥（请确认微信已登录）。'))
        resolvePromise({ ...persistKeys(incoming), scanned: Object.keys(incoming).length })
      },
    )
  })
}

/* ----------------------------- locate db_storage ------------------------- */

function readJsonSafe(path: string): unknown {
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return null
  }
}

function fromJunHaiMarker(): string | null {
  // JunHaiChatExport records the live db_storage path it decrypted from.
  for (const root of ['D:/Program Files/JunHaiChatExport', 'C:/Program Files/JunHaiChatExport']) {
    const marker = readJsonSafe(join(root, 'dist', 'decrypted', '.cache', 'decrypt.json')) as { db_root?: string } | null
    if (marker?.db_root && existsSync(marker.db_root)) return marker.db_root
  }
  return null
}

function searchForDbStorage(): string | null {
  // WeChat 4.x stores chats under <some root>/xwechat_files/<wxid>/db_storage.
  const roots = [
    process.env.USERPROFILE && join(process.env.USERPROFILE, 'Documents', 'xwechat_files'),
    'D:/Program Files/wx_files/xwechat_files',
    'C:/wx_files/xwechat_files',
  ].filter((value): value is string => Boolean(value) && existsSync(value as string))
  for (const root of roots) {
    for (const entry of readdirSync(root)) {
      const candidate = join(root, entry, 'db_storage')
      if (existsSync(join(candidate, 'message'))) return candidate
    }
  }
  return null
}

function isDbStorage(dir: string) {
  return existsSync(join(dir, 'message')) && (existsSync(join(dir, 'contact')) || existsSync(join(dir, 'session')))
}

/** Finds the live WeChat db_storage directory, or null. */
export function resolveDbStorage(input?: string): string | null {
  const explicit = input?.trim() || process.env.WECHAT_DB_STORAGE
  if (explicit) {
    const dir = resolve(explicit)
    return isDbStorage(dir) ? dir : null
  }
  return fromJunHaiMarker() ?? searchForDbStorage()
}

/* -------------------------------- decrypt -------------------------------- */

/** Decrypts one SQLCipher-style database file to a standalone SQLite buffer, or null if no key matches its salt. */
export function decryptDatabase(encrypted: Buffer, keyMap: KeyMap): Buffer | null {
  if (encrypted.length < PAGE_SIZE) return null
  const saltHex = encrypted.subarray(0, 16).toString('hex')
  const keyHex = keyMap[saltHex]
  if (!keyHex) return null
  const key = Buffer.from(keyHex, 'hex')

  const pages = Math.floor(encrypted.length / PAGE_SIZE)
  const out = Buffer.alloc(pages * PAGE_SIZE)
  for (let p = 0; p < pages; p++) {
    const base = p * PAGE_SIZE
    const page = encrypted.subarray(base, base + PAGE_SIZE)
    const ctStart = p === 0 ? 16 : 0
    const ct = page.subarray(ctStart, IV_OFFSET)
    const iv = page.subarray(IV_OFFSET, IV_OFFSET + 16)
    let plain: Buffer
    try {
      const decipher = createDecipheriv('aes-256-cbc', key, iv)
      decipher.setAutoPadding(false)
      plain = Buffer.concat([decipher.update(ct), decipher.final()])
    } catch {
      return p === 0 ? null : out.subarray(0, base) // stop at a torn/invalid trailing page
    }
    if (p === 0) {
      SQLITE_HEADER.copy(out, 0)
      plain.copy(out, 16)
      // Verify the key: a correct page-1 plaintext starts with the SQLite header fields.
      if (out[16] !== 0x10 || out[17] !== 0x00) return null
    } else {
      plain.copy(out, base)
    }
    // keep the page's reserve bytes (IV + HMAC) so page size and layout stay valid
    page.subarray(IV_OFFSET, PAGE_SIZE).copy(out, base + IV_OFFSET)
  }
  // Normalize the header the way standalone-export tools do: rollback journal + 80-byte reserve.
  out[18] = 0x01
  out[19] = 0x01
  out[20] = RESERVE
  return out
}

/* ------------------------------ decrypt cache ---------------------------- */

type Manifest = Record<string, { mtimeMs: number; size: number }>

function dbFilesToDecrypt(dbStorage: string): string[] {
  const files: string[] = []
  for (const rel of ['contact/contact.db', 'session/session.db']) {
    if (existsSync(join(dbStorage, rel))) files.push(rel)
  }
  const messageDir = join(dbStorage, 'message')
  if (existsSync(messageDir)) {
    for (const name of readdirSync(messageDir).filter((n) => /^message_\d+\.db$/.test(n))) {
      files.push(`message/${name}`)
    }
  }
  return files
}

export interface DecryptStatus {
  dir: string
  decrypted: number
  reused: number
  missingKey: string[]
  failed: string[]
  decryptedAt: string
}

/** The voice-message databases (message/media_N.db): large, so only decrypted when a voice is played. */
export function mediaDbFiles(dbStorage: string): string[] {
  const messageDir = join(dbStorage, 'message')
  if (!existsSync(messageDir)) return []
  return readdirSync(messageDir).filter((name) => /^media_\d+\.db$/.test(name)).map((name) => `message/${name}`)
}

/**
 * Swaps a finished file into place. The share server, the dev server and a manual sync share
 * this cache, and one may be reading a database while another refreshes it: writing over it
 * directly hands the reader half a file ("disk I/O error"). Windows refuses the swap while the
 * old file is open, so wait for the reader to finish; false when it never does.
 */
function replaceFile(file: string, data: Buffer | string) {
  const temp = `${file}.${process.pid}.tmp`
  writeFileSync(temp, data)
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      renameSync(temp, file)
      return true
    } catch {
      pause(200)
    }
  }
  unlinkSync(temp)
  return false
}

const pauseCell = new Int32Array(new SharedArrayBuffer(4))
/** Decrypting is synchronous, so waiting for another process is too. */
function pause(ms: number) {
  Atomics.wait(pauseCell, 0, 0, ms)
}

function isRunning(pid: number) {
  try {
    process.kill(pid, 0) // signal 0 only asks whether the process exists
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM'
  }
}

/**
 * One process decrypts at a time. The databases are over a gigabyte together: two refreshing
 * them at once can run out of memory, for the same result. Whoever waited then finds the files
 * up to date and just uses them.
 */
function withDecryptLock<T>(work: () => T): T {
  const lock = join(CACHE_DIR, '.lock')
  for (let attempt = 0; ; attempt += 1) {
    try {
      writeFileSync(lock, String(process.pid), { flag: 'wx' })
      break
    } catch {
      try {
        const owner = Number(readFileSync(lock, 'utf8'))
        // left behind by a process that crashed or was stopped
        if (owner ? !isRunning(owner) : Date.now() - statSync(lock).mtimeMs > 5000) unlinkSync(lock)
      } catch {
        // released in the meantime
      }
      if (attempt > 600) throw new Error('另一个程序正在解密微信数据库，请稍后再试')
      pause(300)
    }
  }
  try {
    return work()
  } finally {
    try {
      unlinkSync(lock)
    } catch {
      // already gone
    }
  }
}

/**
 * Decrypts the chat databases from `dbStorage` into the local cache, skipping files
 * whose source is unchanged since last run. Returns the cache dir (a decrypted layout).
 * `only` limits it to some files (relative paths), e.g. the voice databases.
 */
export function ensureDecryptedDir(dbStorage: string, keyMap: KeyMap, only?: string[]): DecryptStatus {
  mkdirSync(CACHE_DIR, { recursive: true })
  return withDecryptLock(() => refreshCache(dbStorage, keyMap, only))
}

function refreshCache(dbStorage: string, keyMap: KeyMap, only?: string[]): DecryptStatus {
  const manifestPath = join(CACHE_DIR, '.manifest.json')
  const manifest = (readJsonSafe(manifestPath) as Manifest | null) ?? {}
  const updated: Manifest = {}
  const status: DecryptStatus = { dir: CACHE_DIR, decrypted: 0, reused: 0, missingKey: [], failed: [], decryptedAt: new Date().toISOString() }

  for (const rel of only ?? dbFilesToDecrypt(dbStorage)) {
    const src = join(dbStorage, rel)
    const dst = join(CACHE_DIR, rel)
    let stat: ReturnType<typeof statSync>
    try {
      stat = statSync(src)
    } catch {
      continue
    }
    const prev = manifest[rel]
    if (prev && existsSync(dst) && prev.mtimeMs === stat.mtimeMs && prev.size === stat.size) {
      status.reused += 1
      continue
    }
    let plain: Buffer | null
    try {
      plain = decryptDatabase(readFileSync(src), keyMap)
    } catch {
      status.failed.push(rel)
      continue
    }
    if (!plain) {
      status.missingKey.push(rel)
      continue
    }
    mkdirSync(dirname(dst), { recursive: true })
    if (!replaceFile(dst, plain)) {
      // still in use: the previous copy is complete, just older; the next run tries again
      status.failed.push(rel)
      continue
    }
    updated[rel] = { mtimeMs: stat.mtimeMs, size: stat.size }
    status.decrypted += 1
  }

  if (status.decrypted) replaceFile(manifestPath, JSON.stringify({ ...manifest, ...updated }))
  return status
}
