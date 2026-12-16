/**
 * `npm run sync` — bring this machine's default archive (local/default-archive.json) up to
 * date with the local WeChat, once.
 *
 * You rarely need to run it yourself: `npm run dev`, `npm run preview` and `npm run share`
 * run it every 30 minutes in the background (WECHAT_AUTOSYNC_MINUTES, 0 turns it off), and
 * scripts/sync-task.ps1 can schedule it with Windows Task Scheduler for when neither is up.
 *
 *   --json    print the result as one JSON line (used by those servers)
 *
 * Writes local/sync-status.json (shown in the page) and appends a line to local/sync.log.
 * Only reads WeChat's files; nothing leaves this computer.
 */
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const json = process.argv.includes('--json')

async function loadSync() {
  const { build } = await import('esbuild')
  const result = await build({
    entryPoints: [join(root, 'server', 'archiveSync.ts')],
    bundle: true,
    format: 'esm',
    platform: 'node',
    packages: 'external',
    write: false,
    logLevel: 'error',
  })
  // inside the project, so the bundle's imports (silk-wasm, …) resolve from node_modules
  const dir = join(root, 'node_modules', '.cache')
  await mkdir(dir, { recursive: true })
  const file = join(dir, `vca-sync-${process.pid}.mjs`)
  await writeFile(file, result.outputFiles[0].text)
  try {
    return await import(pathToFileURL(file).href)
  } finally {
    await rm(file, { force: true })
  }
}

function log(line) {
  const file = join(root, 'local', 'sync.log')
  if (!existsSync(dirname(file))) return
  appendFileSync(file, `${line}\n`)
  // keep the last 500 lines
  const lines = readFileSync(file, 'utf8').split('\n')
  if (lines.length > 600) writeFileSync(file, lines.slice(-500).join('\n'))
}

let result
try {
  // node_modules has to resolve from the project, so run from its folder
  process.chdir(root)
  const sync = await loadSync()
  result = await sync.syncDefaultArchive(root)
  if (existsSync(join(root, 'local'))) sync.writeStatus(result, root)
} catch (error) {
  result = { status: 'error', added: 0, total: 0, message: error instanceof Error ? error.message : String(error), checkedAt: new Date().toISOString() }
}

log(`${result.checkedAt} ${result.status} ${result.message}`)
if (json) {
  console.log(JSON.stringify(result))
} else {
  const mark = { updated: '✔', unchanged: '✔', skipped: '·', error: '✘' }[result.status] ?? '·'
  console.log(`${mark} ${result.message}${result.total ? `（共 ${result.total.toLocaleString('zh-CN')} 条）` : ''}`)
}
process.exit(result.status === 'error' ? 1 : 0)
