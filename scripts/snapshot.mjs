#!/usr/bin/env node
/**
 * Builds a shareable, fully offline copy of the analysis:
 *
 *   npm run snapshot -- --input "D:/.../chat_某某.json" [--pdf]
 *
 * Output (in ./exports by default, which git ignores):
 *   - <我>与<TA>的聊天档案.html  one self-contained file: app + data, opens from file://, all interactions work
 *   - <我>与<TA>的聊天档案.pdf   (with --pdf) every analysis page laid out like the web page, printed by local Edge/Chrome
 *
 * Options:
 *   --input, -i      chat export (.json / .csv / .txt)
 *   --wechat         instead of a file: read this contact (remark, nickname or wxid) straight from the
 *                    local WeChat databases, which also carries call and voice-message lengths
 *   --wechat-dir     a decrypted database folder to read from (default: live decrypt, else JunHaiChatExport)
 *   --out-dir        output folder (default: exports)
 *   --me             sender name in the file that is "me" (only needed when it can't be detected)
 *   --my-name        display name for me      (default: the sender name)
 *   --partner-name   display name for partner (default: the sender name)
 *   --anniversary    YYYY-MM-DD, enables anniversaries and countdown
 *   --from / --to    YYYY-MM-DD, initial analysis range (default: whole archive); the PDF uses it too
 *   --pdf            also print a PDF
 *   --yearbook       YYYY: also print that year's yearbook as a PDF (a cover and a page per month)
 *   --as-default     instead of exporting, make this chat the one the local site opens with
 *                    (writes local/default-archive.json, which git ignores; `npm run set-default`)
 *   --browser        path to msedge.exe / chrome.exe (auto-detected on Windows)
 *   --password       encrypt the snapshot: the chat is stored as AES-256-GCM ciphertext and the page
 *                    asks for this password before showing anything (or set SNAPSHOT_PASSWORD).
 *                    Safe to put on any web host: without the password the file is unreadable
 *   --hint           a reminder shown on the password screen (visible to anyone — don't put the password in it)
 *   --file-name      output file name without extension, e.g. `index` for static web hosts
 *
 * Nothing is uploaded: parsing, building and printing all run on this machine.
 */
import { spawn } from 'node:child_process'
import { createCipheriv, pbkdf2Sync, randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { gzipSync } from 'node:zlib'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const { values: args } = parseArgs({
  options: {
    input: { type: 'string', short: 'i' },
    wechat: { type: 'string' },
    'wechat-dir': { type: 'string' },
    'out-dir': { type: 'string' },
    me: { type: 'string' },
    'my-name': { type: 'string' },
    'partner-name': { type: 'string' },
    anniversary: { type: 'string' },
    from: { type: 'string' },
    to: { type: 'string' },
    pdf: { type: 'boolean', default: false },
    yearbook: { type: 'string' },
    'as-default': { type: 'boolean', default: false },
    password: { type: 'string' },
    hint: { type: 'string' },
    'file-name': { type: 'string' },
    browser: { type: 'string' },
  },
})

function fail(message) {
  console.error(`\n✖ ${message}\n`)
  process.exit(1)
}

function step(message) {
  console.log(`• ${message}`)
}

const datePattern = /^\d{4}-\d{2}-\d{2}$/
for (const key of ['anniversary', 'from', 'to']) {
  if (args[key] && !datePattern.test(args[key])) fail(`--${key} 需要 YYYY-MM-DD 格式，收到「${args[key]}」`)
}
if (!args.input && !args.wechat) {
  fail('请用 --input 指定聊天导出文件，或用 --wechat 指定微信联系人，例如：npm run snapshot -- --wechat 某某 --pdf')
}
const inputPath = args.input ? resolve(args.input) : ''
if (inputPath && !existsSync(inputPath)) fail(`找不到文件：${inputPath}`)

/* ------------------------------------------------------------------ parse */

async function loadLibrary(exports) {
  const { build } = await import('esbuild')
  const result = await build({
    stdin: {
      contents: exports.join('\n'),
      resolveDir: root,
      loader: 'ts',
    },
    bundle: true,
    format: 'esm',
    platform: 'node',
    write: false,
    logLevel: 'error',
  })
  const dir = await mkdtemp(join(tmpdir(), 'vca-lib-'))
  const file = join(dir, 'lib.mjs')
  await writeFile(file, result.outputFiles[0].text)
  try {
    return await import(pathToFileURL(file).href)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

/** Reads one private chat straight from the local WeChat databases (the same code the import page uses). */
async function readFromWeChat(query) {
  const wechat = await loadLibrary([
    "export { listSessions, extractChat, resolveDecryptedDir } from './server/wechatExtractor.ts'",
    "export { loadKeyMap, resolveDbStorage, ensureDecryptedDir } from './server/wechatDecryptor.ts'",
  ])
  let dir = args['wechat-dir'] ? wechat.resolveDecryptedDir(args['wechat-dir']) : null
  if (args['wechat-dir'] && !dir) fail(`在 ${args['wechat-dir']} 里没有找到解密后的微信数据库`)
  if (!dir) {
    const keyMap = wechat.loadKeyMap()
    const dbStorage = wechat.resolveDbStorage()
    if (dbStorage && Object.keys(keyMap).length) {
      const status = wechat.ensureDecryptedDir(dbStorage, keyMap)
      dir = wechat.resolveDecryptedDir(status.dir)
      if (dir) step(`已解密本机微信数据库（更新 ${status.decrypted} 个，沿用 ${status.reused} 个）`)
    }
  }
  dir ??= wechat.resolveDecryptedDir()
  if (!dir) fail('没有可用的微信数据。先在网站的「导入聊天」页完成一次微信提取，或用 --wechat-dir 指定解密目录。')

  const needle = query.trim().toLowerCase()
  const sessions = wechat.listSessions(dir).sessions
  const exact = sessions.filter((session) => [session.username, session.remark, session.nickname, session.name].some((value) => value?.toLowerCase() === needle))
  const matches = exact.length ? exact : sessions.filter((session) => [session.remark, session.nickname, session.name].some((value) => value?.toLowerCase().includes(needle)))
  if (!matches.length) fail(`没有找到名字包含「${query}」的私聊联系人`)
  if (matches.length > 1) {
    fail(`「${query}」匹配到多个联系人，请写得更完整或直接用 wxid：\n${matches.slice(0, 8).map((session) => `  ${session.name}（${session.username}）`).join('\n')}`)
  }
  const result = wechat.extractChat(dir, matches[0].username)
  return {
    text: JSON.stringify(result),
    name: `chat_${result.session.name}.json`,
    origin: { kind: 'wechat', username: result.session.username, name: result.session.name },
  }
}

const lib = await loadLibrary([
  "export { parseChatFile, applyParticipantRoles } from './src/lib/importer.ts'",
  "export { encodeSnapshotRows } from './src/lib/snapshot.ts'",
])
const source = args.wechat
  ? await readFromWeChat(args.wechat)
  : { text: await readFile(inputPath, 'utf8'), name: basename(inputPath) }
step(`读取 ${source.name}${args.wechat ? '（来自本机微信数据库）' : ''}`)
const parsed = lib.parseChatFile(source.text, source.name)
if (parsed.status === 'error') fail(parsed.diagnostics.find((item) => item.severity === 'error')?.message ?? '解析失败')

const roleMap = {}
if (args.me) {
  if (!parsed.participants.some((participant) => participant.name === args.me)) {
    fail(`文件里没有名为「${args.me}」的发送者。可选：${parsed.participants.map((participant) => participant.name).join('、')}`)
  }
  parsed.participants.forEach((participant) => { roleMap[participant.name] = participant.name === args.me ? 'me' : 'partner' })
} else {
  parsed.participants.forEach((participant) => {
    if (participant.suggestedRole !== 'unknown') roleMap[participant.name] = participant.suggestedRole
  })
}
const roles = Object.values(roleMap)
if (!roles.includes('me') || !roles.includes('partner')) {
  fail(`无法自动判断谁是「我」。请加上 --me <你的发送者名>，可选：${parsed.participants.map((participant) => participant.name).join('、')}`)
}

const messages = lib.applyParticipantRoles(parsed.messages, roleMap).sort((a, b) => a.ts - b.ts)
const leading = (role) => parsed.participants.filter((participant) => roleMap[participant.name] === role)[0]?.name ?? ''
// The default archive of the same chat holds what was set in the page — names, birthdays,
// bookmarks, notes, words — so a refresh keeps them and a snapshot carries them along.
async function readPreviousDefault() {
  try {
    const previous = JSON.parse(await readFile(join(root, 'local', 'default-archive.json'), 'utf8'))
    const same = (source.origin && previous.origin?.username === source.origin.username) || previous.sourceName === source.name
    return same ? previous : null
  } catch {
    return null
  }
}
const previous = await readPreviousDefault()
const profile = {
  ...(previous?.profile ?? {}),
  myName: (args['my-name'] ?? previous?.profile?.myName ?? leading('me')).slice(0, 12) || '我',
  partnerName: (args['partner-name'] ?? previous?.profile?.partnerName ?? leading('partner')).slice(0, 12) || 'TA',
  anniversary: args.anniversary ?? previous?.profile?.anniversary ?? '',
}
if (previous) step('沿用本机默认档案里的称呼、收藏、备注和词典')
const firstDate = messages[0].date
const lastDate = messages[messages.length - 1].date
const defaultRange = args.from || args.to ? { start: args.from ?? firstDate, end: args.to ?? lastDate } : undefined
step(`${messages.length.toLocaleString('zh-CN')} 条消息 · ${profile.myName} & ${profile.partnerName} · ${firstDate} — ${lastDate}`)

/* ------------------------------------------------------------------ build */

const payload = {
  version: 1,
  sourceName: source.name,
  generatedAt: new Date().toISOString(),
  profile,
  defaultRange,
  ...(previous?.extras ? { extras: previous.extras } : {}),
  rows: lib.encodeSnapshotRows(messages),
}

if (args['as-default']) {
  const localDir = join(root, 'local')
  await mkdir(localDir, { recursive: true })
  const defaultPath = join(localDir, 'default-archive.json')
  // the contact's wxid lets the page pull in new messages later; shareable snapshots never carry it
  const origin = source.origin ?? previous?.origin
  await writeFile(defaultPath, JSON.stringify(origin ? { ...payload, origin } : payload))
  step(`默认档案：${defaultPath}`)
  console.log('\n✔ 完成。重新打开 npm run dev 的页面，没有手动导入过别的档案时就会直接显示这份数据。\n')
  process.exit(0)
}

step('构建单文件应用')
const { build: viteBuild } = await import('vite')
const { default: react } = await import('@vitejs/plugin-react')
const buildDir = await mkdtemp(join(tmpdir(), 'vca-build-'))
await viteBuild({
  root,
  configFile: false,
  base: './',
  logLevel: 'error',
  plugins: [react()],
  build: {
    outDir: buildDir,
    emptyOutDir: true,
    cssCodeSplit: false,
    modulePreload: false,
    assetsInlineLimit: 100_000_000,
    chunkSizeWarningLimit: 5000,
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
})

const assetsDir = join(buildDir, 'assets')
const assets = await readdir(assetsDir)
let html = await readFile(join(buildDir, 'index.html'), 'utf8')
const escapeHtml = (value) => value.replace(/[&<>"]/g, (character) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[character])

html = html.replace(/<link rel="stylesheet"[^>]*href="\.\/assets\/([^"]+)"[^>]*>/g, (_tag, file) => '\u0000CSS:' + file + '\u0000')
html = html.replace(/<script type="module"[^>]*src="\.\/assets\/([^"]+)"[^>]*><\/script>/g, (_tag, file) => '\u0000JS:' + file + '\u0000')
const parts = []
for (const piece of html.split('\u0000')) {
  if (piece.startsWith('CSS:')) {
    parts.push(`<style>${await readFile(join(assetsDir, piece.slice(4)), 'utf8')}</style>`)
  } else if (piece.startsWith('JS:')) {
    const code = (await readFile(join(assetsDir, piece.slice(3)), 'utf8')).replace(/<\/(script)/gi, '<\\/$1')
    parts.push(`<script type="module">${code}</script>`)
  } else {
    parts.push(piece)
  }
}
html = parts.join('')
if (assets.some((file) => !html.includes(file) && !/\.(js|css)$/.test(file))) step('提示：有未内联的资源文件，快照可能缺少图片')

await rm(buildDir, { recursive: true, force: true })
const shell = html

/** The readable snapshot: the archive sits in the page as plain JSON. */
function plainHtml() {
  const data = JSON.stringify(payload).replace(/</g, '\\u003c')
  return shell
    .replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(`${profile.myName} & ${profile.partnerName} · 聊天档案`)}</title>`)
    .replace('</body>', () => `<script id="snapshot-data" type="application/json">${data}</script>\n</body>`)
}

/**
 * The encrypted snapshot: gzip, then AES-256-GCM with a key derived from the password
 * (PBKDF2-SHA256). Nothing readable is left in the file — not even the names — and the
 * browser decrypts it locally with WebCrypto after the password is typed.
 */
const PBKDF2_ITERATIONS = 600_000
function lockedHtml(secret) {
  const salt = randomBytes(16)
  const iv = randomBytes(12)
  const key = pbkdf2Sync(secret.normalize('NFKC'), salt, PBKDF2_ITERATIONS, 32, 'sha256')
  const cipher = createCipheriv('aes-256-gcm', key, iv)
  const sealed = Buffer.concat([cipher.update(gzipSync(JSON.stringify(payload), { level: 9 })), cipher.final(), cipher.getAuthTag()])
  const locked = {
    v: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    data: sealed.toString('base64'),
    hint: args.hint ?? '',
  }
  return shell
    .replace(/<title>[^<]*<\/title>/, '<title>聊天档案 · 已加密</title>')
    .replace(/<meta name="description"[^>]*>/, '<meta name="robots" content="noindex, nofollow" />')
    .replace('</body>', () => `<script id="snapshot-locked" type="application/json">${JSON.stringify(locked).replace(/</g, '\\u003c')}</script>\n</body>`)
}

const password = args.password ?? process.env.SNAPSHOT_PASSWORD ?? ''
if (password && [...password].length < 8) fail('口令至少 8 位。它是这份档案唯一的保护，建议用 12 位以上、不容易被猜到的一句话。')
html = password ? lockedHtml(password) : plainHtml()

const outDir = resolve(root, args['out-dir'] ?? 'exports')
await mkdir(outDir, { recursive: true })
// A range report gets its own file name so it never overwrites the full-archive one.
const rangeSuffix = defaultRange ? `_${defaultRange.start}至${defaultRange.end}` : ''
const baseName = (args['file-name'] ?? `${profile.myName}与${profile.partnerName}的聊天档案${rangeSuffix}${password ? '_加密' : ''}`).replace(/[\\/:*?"<>|]/g, '_')
const htmlPath = join(outDir, `${baseName}.html`)
await writeFile(htmlPath, html)
step(`${password ? '加密网页快照' : '网页快照'}：${htmlPath}（${(Buffer.byteLength(html) / 1024 / 1024).toFixed(1)} MB）`)

/* -------------------------------------------------------------------- pdf */

function findBrowser() {
  const candidates = [
    args.browser,
    process.env.CHROME_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Google/Chrome/Application/chrome.exe'),
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/chromium',
  ]
  return candidates.find((candidate) => candidate && existsSync(candidate))
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms))

async function printPdf(sourcePath, pdfPath, route = '#/print') {
  const browserPath = findBrowser()
  if (!browserPath) fail('没有找到 Edge 或 Chrome，用 --browser 指定浏览器路径，或直接在浏览器里打开网页快照后「打印 → 另存为 PDF」')
  const profileDir = await mkdtemp(join(tmpdir(), 'vca-browser-'))
  const browser = spawn(browserPath, [
    '--headless=new',
    '--disable-gpu',
    '--no-first-run',
    '--no-default-browser-check',
    '--disable-extensions',
    '--hide-scrollbars',
    '--remote-debugging-port=0',
    `--user-data-dir=${profileDir}`,
    'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] })

  try {
    const endpoint = await new Promise((done, reject) => {
      let buffer = ''
      const timer = setTimeout(() => reject(new Error('浏览器启动超时')), 30_000)
      browser.stderr.on('data', (chunk) => {
        buffer += chunk
        const match = buffer.match(/DevTools listening on (ws:\/\/\S+)/)
        if (match) {
          clearTimeout(timer)
          done(match[1])
        }
      })
      browser.on('exit', () => reject(new Error('浏览器意外退出')))
    })

    const socket = new WebSocket(endpoint)
    await new Promise((done, reject) => {
      socket.addEventListener('open', done, { once: true })
      socket.addEventListener('error', () => reject(new Error('无法连接浏览器调试端口')), { once: true })
    })
    let nextId = 0
    const pending = new Map()
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      const waiter = message.id !== undefined ? pending.get(message.id) : undefined
      if (!waiter) return
      pending.delete(message.id)
      if (message.error) waiter.reject(new Error(message.error.message))
      else waiter.resolve(message.result)
    })
    const send = (method, params = {}, sessionId) => new Promise((resolveCall, rejectCall) => {
      const id = ++nextId
      pending.set(id, { resolve: resolveCall, reject: rejectCall })
      socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
    })

    const url = `${pathToFileURL(sourcePath).href}${route}`
    const { targetId } = await send('Target.createTarget', { url })
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 1800, deviceScaleFactor: 1, mobile: false }, sessionId)

    const deadline = Date.now() + 180_000
    for (;;) {
      const { result } = await send('Runtime.evaluate', { expression: 'window.__PRINT_READY__ === true', returnByValue: true }, sessionId)
      if (result.value === true) break
      if (Date.now() > deadline) throw new Error('等待页面渲染超时')
      await sleep(500)
    }
    await sleep(400)

    const { data: pdf } = await send('Page.printToPDF', {
      printBackground: true,
      // the yearbook sets its own A4 pages; the report is one long 1280 px wide sheet per page
      preferCSSPageSize: route.startsWith('#/yearbook'),
      paperWidth: 1280 / 96,
      paperHeight: 1800 / 96,
      marginTop: 0,
      marginBottom: 0,
      marginLeft: 0,
      marginRight: 0,
    }, sessionId)
    await writeFile(pdfPath, Buffer.from(pdf, 'base64'))
    await send('Browser.close').catch(() => {})
    socket.close()
  } finally {
    browser.kill()
    await sleep(500)
    await rm(profileDir, { recursive: true, force: true }).catch(() => {})
  }
}

if (args.pdf) {
  step('用本机浏览器生成 PDF（需要一点时间）')
  const pdfPath = join(outDir, `${baseName}.pdf`)
  try {
    if (password) {
      // the printer can't type a password, so it prints from a readable copy that is deleted right after
      const plainDir = await mkdtemp(join(tmpdir(), 'vca-plain-'))
      const plainPath = join(plainDir, 'report.html')
      try {
        await writeFile(plainPath, plainHtml())
        await printPdf(plainPath, pdfPath)
      } finally {
        await rm(plainDir, { recursive: true, force: true })
      }
    } else {
      await printPdf(htmlPath, pdfPath)
    }
  } catch (error) {
    fail(`PDF 生成失败：${error instanceof Error ? error.message : error}`)
  }
  step(`PDF：${pdfPath}`)
}

if (args.yearbook) {
  const year = Number(args.yearbook)
  if (!/^\d{4}$/.test(args.yearbook) || year < Number(firstDate.slice(0, 4)) || year > Number(lastDate.slice(0, 4))) {
    fail(`--yearbook 需要档案里有的年份（${firstDate.slice(0, 4)}–${lastDate.slice(0, 4)}）`)
  }
  step(`生成 ${year} 年鉴 PDF`)
  const yearbookPath = join(outDir, `${profile.myName}与${profile.partnerName}的${year}年鉴.pdf`.replace(/[\\/:*?"<>|]/g, '_'))
  try {
    if (password) {
      const plainDir = await mkdtemp(join(tmpdir(), 'vca-plain-'))
      const plainPath = join(plainDir, 'report.html')
      try {
        await writeFile(plainPath, plainHtml())
        await printPdf(plainPath, yearbookPath, `#/yearbook?year=${year}`)
      } finally {
        await rm(plainDir, { recursive: true, force: true })
      }
    } else {
      await printPdf(htmlPath, yearbookPath, `#/yearbook?year=${year}`)
    }
  } catch (error) {
    fail(`年鉴 PDF 生成失败：${error instanceof Error ? error.message : error}`)
  }
  step(`年鉴：${yearbookPath}`)
}

console.log(password
  ? '\n✔ 完成。加密快照打开时会先要求输入口令；没有口令无法读取其中任何内容。PDF（如有）没有加密。\n'
  : '\n✔ 完成。网页快照可直接双击用浏览器打开，不需要联网。\n')
