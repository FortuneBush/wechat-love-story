/**
 * `npm run share` — share the default archive with someone over the internet.
 *
 * Unlike `npm run dev`, this server has NO /api/wechat endpoints: it only serves the built
 * page (dist/) and local/default-archive.json, so a visitor cannot list other chats or
 * trigger key extraction. Every request needs a secret key, kept in local/share-key.txt so
 * the link stays the same across restarts (`--new-key` replaces it and logs everyone out).
 * The share link carries it once and it is then kept in a cookie.
 *
 * The public address comes from SHARE_TUNNEL: a Cloudflare named tunnel (stable address on
 * your own domain), or a free SSH tunnel (pinggy / localhost.run, no install needed).
 * Stop with Ctrl+C: the link stops working at once.
 *
 * The person you share with can add to the archive — wishes, bookmarks, day notes — but not
 * change names, words or messages, and can only delete wishes they added themselves. Every
 * change is checked field by field and logged with what it replaced in local/changes.log.
 *
 * While it runs it also brings the archive up to date with this computer's WeChat every 30
 * minutes (scripts/sync.mjs in a child process; WECHAT_AUTOSYNC_MINUTES, 0 turns it off), so
 * the person you share with always sees the latest chat without you doing anything.
 */
import { execFile, spawn } from 'node:child_process'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, normalize, resolve, sep } from 'node:path'
import { gzipSync } from 'node:zlib'
import { loadServerModule } from './load-server.mjs'

const root = process.cwd()
const distDir = resolve(root, 'dist')
const archivePath = resolve(root, 'local', 'default-archive.json')
const port = Number(process.env.SHARE_PORT || 4173)
const keyPath = resolve(root, 'local', 'share-key.txt')
const key = process.env.SHARE_KEY || loadKey()
const cookieDays = 180

function loadKey() {
  if (!process.argv.includes('--new-key') && existsSync(keyPath)) {
    const saved = readFileSync(keyPath, 'utf8').trim()
    if (saved.length >= 16) return saved
  }
  const fresh = randomBytes(18).toString('base64url')
  writeFileSync(keyPath, fresh + '\n')
  return fresh
}
const cookieName = 'share_key'

if (!existsSync(join(distDir, 'index.html'))) {
  console.error('没有找到 dist/index.html，请先运行 npm run build')
  process.exit(1)
}
if (!existsSync(archivePath)) {
  console.error('没有找到 local/default-archive.json，请先运行 npm run set-default')
  process.exit(1)
}

// only the file handling: this process never loads the code that can read WeChat
const { archivePaths, ChangeError, changeExtras } = await loadServerModule(root, 'archiveFile')
const paths = archivePaths(root)

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
}

function sameKey(value) {
  if (!value) return false
  const a = Buffer.from(value)
  const b = Buffer.from(key)
  return a.length === b.length && timingSafeEqual(a, b)
}

function cookieKey(req) {
  const match = (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${cookieName}=([^;]+)`))
  return match ? decodeURIComponent(match[1]) : ''
}

// keep files gzipped in memory (the tunnel is the slow part); a file that changed on disk,
// e.g. after `npm run set-default` or a rebuild, is read again on the next request
const cache = new Map()
function load(file) {
  const mtime = statSync(file).mtimeMs
  let entry = cache.get(file)
  if (!entry || entry.mtime !== mtime) {
    const raw = readFileSync(file)
    entry = { raw, gzip: gzipSync(raw, { level: 9 }), mtime }
    cache.set(file, entry)
  }
  return entry
}

function sendFile(req, res, file) {
  const { raw, gzip } = load(file)
  const useGzip = /\bgzip\b/.test(req.headers['accept-encoding'] || '')
  const body = useGzip ? gzip : raw
  res.writeHead(200, {
    'Content-Type': types[extname(file)] || 'application/octet-stream',
    'Content-Length': body.length,
    ...(useGzip ? { 'Content-Encoding': 'gzip' } : {}),
    Vary: 'Accept-Encoding',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'Referrer-Policy': 'no-referrer',
  })
  res.end(req.method === 'HEAD' ? undefined : body)
}

function sendJson(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
  res.end(JSON.stringify(body))
}

const MAX_CHANGE_BYTES = 64 * 1024
function readBody(req) {
  return new Promise((done, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > MAX_CHANGE_BYTES) {
        reject(new ChangeError('一次改得太多了'))
        req.destroy()
      } else chunks.push(chunk)
    })
    req.on('end', () => done(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

// each change rewrites the whole archive, so nobody gets to do it in a tight loop
const MAX_CHANGES_PER_MINUTE = 60
let recentChanges = []
function tooManyChanges() {
  const now = Date.now()
  recentChanges = recentChanges.filter((at) => now - at < 60_000)
  if (recentChanges.length >= MAX_CHANGES_PER_MINUTE) return true
  recentChanges.push(now)
  return false
}

/** Wishes, bookmarks and notes from the person the archive is shared with. */
async function handleChange(req, res) {
  // other sites can't send this: the cookie is SameSite, and JSON needs a preflight we never answer
  const site = req.headers['sec-fetch-site']
  if (site && site !== 'same-origin') return sendJson(res, 403, { error: '不能从别的网站修改' })
  if (!String(req.headers['content-type']).includes('application/json')) return sendJson(res, 400, { error: '只接受 JSON' })
  if (tooManyChanges()) return sendJson(res, 429, { error: '改得太快了，稍等一下' })
  try {
    const { ops } = JSON.parse(await readBody(req)) ?? {}
    sendJson(res, 200, await changeExtras(paths, ops, 'partner'))
  } catch (error) {
    const refused = error instanceof ChangeError || error instanceof SyntaxError
    if (!refused) console.error(`保存失败：${error instanceof Error ? error.message : error}`)
    if (!res.headersSent) sendJson(res, refused ? 400 : 500, { error: error instanceof ChangeError ? error.message : '保存失败' })
  }
}

const server = createServer((req, res) => {
  const url = new URL(req.url || '/', 'http://share.local')

  // the share link: ?key=... → remember it in a cookie, then drop it from the address bar
  const linkKey = url.searchParams.get('key')
  if (linkKey !== null) {
    if (!sameKey(linkKey)) {
      res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' })
      return res.end('链接已失效')
    }
    res.writeHead(302, {
      'Set-Cookie': `${cookieName}=${encodeURIComponent(key)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${cookieDays * 86400}`,
      Location: '/',
    })
    return res.end()
  }

  if (!sameKey(cookieKey(req))) {
    res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' })
    return res.end('请使用完整的分享链接打开')
  }

  if (url.pathname === '/api/default-archive') {
    if (req.method !== 'GET') {
      res.writeHead(405)
      return res.end()
    }
    return sendFile(req, res, archivePath)
  }
  // lets an open page notice that the archive was updated and reload it
  if (url.pathname === '/api/default-archive/status' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' })
    return res.end(JSON.stringify({ ...readSyncStatus(), archiveMtime: statSync(archivePath).mtimeMs, autoMinutes: autoSyncMinutes, running: syncing, visitor: true }))
  }
  if (url.pathname === '/api/default-archive/changes' && req.method === 'POST') {
    void handleChange(req, res)
    return
  }
  // the WeChat extractor is never available here
  if (url.pathname.startsWith('/api/')) {
    res.writeHead(404, { 'Content-Type': 'application/json; charset=utf-8' })
    return res.end(JSON.stringify({ error: '分享模式下不可用' }))
  }

  let file = normalize(join(distDir, decodeURIComponent(url.pathname)))
  if (file !== distDir && !file.startsWith(distDir + sep)) {
    res.writeHead(400)
    return res.end()
  }
  if (!existsSync(file) || statSync(file).isDirectory()) file = join(distDir, 'index.html')
  sendFile(req, res, file)
})

server.listen(port, '127.0.0.1', () => {
  console.log(`分享服务已启动：http://127.0.0.1:${port}/?key=${key}`)
  if (process.argv.includes('--no-tunnel')) return
  openTunnel()
})

// Free SSH tunnels; pick one with SHARE_TUNNEL. pinggy is much faster (localhost.run measured
// ~3 KB/s, too slow for the archive) but a free pinggy tunnel ends after 60 minutes and is
// then reopened under a new address.
const tunnels = {
  pinggy: {
    args: ['-p', '443', '-R', `0:127.0.0.1:${port}`, 'a.pinggy.io'],
    url: /https:\/\/[a-z0-9-]+\.(?:run\.pinggy-free\.link|free\.pinggy\.net|[a-z0-9.-]*pinggy\.link)/,
  },
  'localhost.run': {
    args: ['-R', `80:127.0.0.1:${port}`, 'nokey@localhost.run'],
    url: /https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)*\.lhr\.life/,
  },
}
const tunnelName = process.env.SHARE_TUNNEL || 'pinggy'
if (!tunnels[tunnelName]) {
  console.error(`未知的 SHARE_TUNNEL：${tunnelName}（可选：${Object.keys(tunnels).join('、')}）`)
  process.exit(1)
}

let tunnel
function openTunnel() {
  const { args, url } = tunnels[tunnelName]
  console.log(`正在建立公网隧道（${tunnelName}）…`)
  tunnel = spawn('ssh', [
    '-T',
    '-o', 'StrictHostKeyChecking=accept-new',
    '-o', 'ServerAliveInterval=30',
    '-o', 'ExitOnForwardFailure=yes',
    ...args,
  ], { stdio: ['ignore', 'pipe', 'pipe'] })

  let printed = ''
  const onData = (chunk) => {
    const match = chunk.toString().match(url)
    if (match && match[0] !== printed) {
      printed = match[0]
      console.log(`\n分享链接：${printed}/?key=${key}\n（按 Ctrl+C 停止分享，链接随即失效）`)
    }
  }
  tunnel.stdout.on('data', onData)
  tunnel.stderr.on('data', onData)
  tunnel.on('exit', (code) => {
    console.log(`隧道已断开（${code}），5 秒后重连；重连后地址会变，请重新发送新链接`)
    setTimeout(openTunnel, 5000)
  })
}

function stop() {
  if (tunnel) {
    tunnel.removeAllListeners('exit')
    tunnel.kill()
  }
  server.close()
  process.exit(0)
}
/* ------------------------------- auto sync ------------------------------ */

const autoSyncMinutes = Math.max(0, Number(process.env.WECHAT_AUTOSYNC_MINUTES ?? 30) || 0)
const statusPath = resolve(root, 'local', 'sync-status.json')
let syncing = false

function readSyncStatus() {
  try {
    return JSON.parse(readFileSync(statusPath, 'utf8'))
  } catch {
    return {}
  }
}

function autoSync() {
  if (syncing) return
  // the dev server or a scheduled task may have synced a moment ago
  const last = Date.parse(readSyncStatus().checkedAt ?? '')
  if (last && Date.now() - last < autoSyncMinutes * 60_000 * 0.8) return
  syncing = true
  execFile(process.execPath, [join(root, 'scripts', 'sync.mjs'), '--json'], { cwd: root, windowsHide: true, timeout: 10 * 60 * 1000 }, (error, stdout) => {
    syncing = false
    try {
      const result = JSON.parse(String(stdout).trim().split('\n').pop())
      if (result.status === 'updated' || result.status === 'error') console.log(`[${new Date().toLocaleString('zh-CN')}] 自动同步：${result.message}`)
    } catch {
      console.log(`[${new Date().toLocaleString('zh-CN')}] 自动同步失败：${error?.message ?? '没有返回结果'}`)
    }
  })
}

if (autoSyncMinutes) {
  setTimeout(autoSync, 20_000)
  setInterval(autoSync, autoSyncMinutes * 60_000)
  console.log(`每 ${autoSyncMinutes} 分钟自动从本机微信同步一次（WECHAT_AUTOSYNC_MINUTES=0 可关闭）`)
}

process.on('SIGINT', stop)
process.on('SIGTERM', stop)
