/**
 * Runs `scripts/sync.mjs` in a child process — now (when the page asks) and on a timer while
 * the dev / preview server is up. A child process keeps the server responsive while WeChat's
 * databases are decrypted, and is the same code a scheduled task runs.
 */
import { execFile } from 'node:child_process'
import { join } from 'node:path'
import { readStatus, type SyncResult } from './archiveSync'

/** Minutes between background syncs; WECHAT_AUTOSYNC_MINUTES=0 turns them off. */
export function autoSyncMinutes() {
  const value = Number(process.env.WECHAT_AUTOSYNC_MINUTES ?? 30)
  return Number.isFinite(value) && value >= 0 ? value : 30
}

let running: Promise<SyncResult> | null = null

/** One sync at a time: a second caller waits for the run already going. */
export function runSyncProcess(root = process.cwd()): Promise<SyncResult> {
  running ??= new Promise<SyncResult>((resolveResult) => {
    execFile(
      process.execPath,
      [join(root, 'scripts', 'sync.mjs'), '--json'],
      { cwd: root, windowsHide: true, timeout: 10 * 60 * 1000, maxBuffer: 1024 * 1024 },
      (error, stdout) => {
        const line = String(stdout).trim().split('\n').pop() ?? ''
        try {
          resolveResult(JSON.parse(line) as SyncResult)
        } catch {
          resolveResult({ status: 'error', added: 0, total: 0, message: error?.message ?? '同步进程没有返回结果', checkedAt: new Date().toISOString() })
        }
      },
    )
  }).finally(() => {
    running = null
  })
  return running
}

export const syncRunning = () => running !== null

let started = false

/** Syncs shortly after start and then every few minutes, unless another process just did. */
export function startAutoSync(root = process.cwd(), log: (line: string) => void = () => {}) {
  const minutes = autoSyncMinutes()
  if (started || !minutes) return
  started = true
  const tick = async () => {
    // the share server or a scheduled task may have synced a moment ago
    const last = readStatus(root)?.checkedAt
    if (last && Date.now() - Date.parse(last) < minutes * 60_000 * 0.8) return
    const result = await runSyncProcess(root)
    if (result.status === 'updated') log(`微信聊天自动同步：${result.message}`)
  }
  setTimeout(() => void tick(), 20_000).unref()
  setInterval(() => void tick(), minutes * 60_000).unref()
}
