/**
 * Reads the decrypted WeChat 4.x databases that JunHaiChatExport leaves behind
 * (`<install>/dist/decrypted/{contact,session,message}/*.db`) and turns one
 * private chat into the JSON shape the browser importer already understands.
 *
 * Runs only inside the local Vite dev / preview server; nothing is sent anywhere.
 */
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, statSync } from 'node:fs'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { zstdDecompressSync } from 'node:zlib'
import type { Plugin } from 'vite'
import { autoScanKeys, ensureDecryptedDir, loadKeyMap, resolveDbStorage, saveKeys, type DecryptStatus } from './wechatDecryptor'
import { accountDirOf, imageKeyFor, imageKeyStatus, listPhotos, readPhoto } from './wechatMedia'
import { readVoice } from './wechatVoice'

/* ------------------------------ locate data ------------------------------ */

const DEFAULT_ROOTS = [
  process.env.WECHAT_DECRYPTED_DIR,
  'D:/Program Files/JunHaiChatExport',
  'C:/Program Files/JunHaiChatExport',
  'C:/Program Files (x86)/JunHaiChatExport',
  process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, 'Programs', 'JunHaiChatExport'),
].filter((value): value is string => Boolean(value))

function isDecryptedDir(dir: string) {
  return existsSync(join(dir, 'contact', 'contact.db')) && existsSync(join(dir, 'message'))
}

/** Accepts the install folder, its `dist` folder or `dist/decrypted` itself. */
export function resolveDecryptedDir(input?: string) {
  const roots = input?.trim() ? [input.trim()] : DEFAULT_ROOTS
  for (const root of roots) {
    for (const candidate of [root, join(root, 'decrypted'), join(root, 'dist', 'decrypted')]) {
      const dir = resolve(candidate)
      if (isDecryptedDir(dir)) return dir
    }
  }
  return null
}

function messageDbFiles(dir: string) {
  return readdirSync(join(dir, 'message'))
    .filter((name) => /^message_\d+\.db$/.test(name))
    .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]))
    .map((name) => join(dir, 'message', name))
}

function openReadOnly(file: string) {
  return new DatabaseSync(file, { readOnly: true })
}

function tableName(username: string) {
  return `Msg_${createHash('md5').update(username).digest('hex')}`
}

/** The last time JunHaiChatExport refreshed its decrypted copy. */
function decryptedAt(dir: string) {
  const marker = join(dir, '.cache', 'decrypt.json')
  const files = existsSync(marker) ? [marker] : messageDbFiles(dir)
  const latest = Math.max(0, ...files.map((file) => statSync(file).mtimeMs))
  return latest ? new Date(latest).toISOString() : null
}

/* -------------------------------- sessions ------------------------------- */

const SPECIAL_USERNAMES = new Set([
  'filehelper', 'weixin', 'fmessage', 'medianote', 'floatbottle', 'qmessage', 'qqmail', 'tmessage',
  'newsapp', 'notifymessage', 'brandsessionholder', 'brandservicesessionholder', 'opencustomerservicemsg',
  'qqsafe', 'mphelper', 'notification_messages', 'exmail_tool', 'blogapp', 'voip', 'voipapp', 'lbsapp',
])

function isPrivateChat(username: string) {
  return Boolean(username)
    && !username.endsWith('@chatroom')
    && !username.startsWith('gh_')
    && !username.startsWith('@')
    && !username.includes('@placeholder')
    && !SPECIAL_USERNAMES.has(username)
}

interface ContactRow {
  username: string
  remark: string | null
  nick_name: string | null
  alias: string | null
}

function loadContacts(dir: string) {
  const db = openReadOnly(join(dir, 'contact', 'contact.db'))
  try {
    const rows = db.prepare('SELECT username, remark, nick_name, alias FROM contact').all() as unknown as ContactRow[]
    return new Map(rows.map((row) => [row.username, row]))
  } finally {
    db.close()
  }
}

function displayName(username: string, contact?: ContactRow) {
  return contact?.remark?.trim() || contact?.nick_name?.trim() || contact?.alias?.trim() || username
}

export interface WeChatSession {
  username: string
  name: string
  remark: string
  nickname: string
  /** Approximate: each database's AUTOINCREMENT counter, summed. Deleted messages are still counted. */
  approxCount: number
  /** Unix seconds of the latest message, if known. */
  lastTime: number
}

export interface SessionListing {
  dir: string
  decryptedAt: string | null
  sessions: WeChatSession[]
}

const sessionCache = new Map<string, { key: string; listing: SessionListing }>()

/** Cheap to compute: reads `sqlite_sequence` instead of counting every table. */
export function listSessions(dir: string): SessionListing {
  const files = messageDbFiles(dir)
  const cacheKey = files.map((file) => `${file}:${statSync(file).mtimeMs}`).join('|')
  const cached = sessionCache.get(dir)
  if (cached?.key === cacheKey) return cached.listing

  const counts = new Map<string, number>()
  for (const file of files) {
    const db = openReadOnly(file)
    try {
      const rows = db.prepare("SELECT name, seq FROM sqlite_sequence WHERE name LIKE 'Msg\\_%' ESCAPE '\\'").all() as Array<{ name: string; seq: number }>
      for (const row of rows) counts.set(row.name, (counts.get(row.name) ?? 0) + Number(row.seq))
    } finally {
      db.close()
    }
  }

  const lastTimes = new Map<string, number>()
  const sessionDb = join(dir, 'session', 'session.db')
  if (existsSync(sessionDb)) {
    const db = openReadOnly(sessionDb)
    try {
      const rows = db.prepare('SELECT username, last_timestamp FROM SessionTable').all() as Array<{ username: string; last_timestamp: number }>
      for (const row of rows) lastTimes.set(row.username, Number(row.last_timestamp) || 0)
    } finally {
      db.close()
    }
  }

  const contacts = loadContacts(dir)
  const candidates = new Set([...contacts.keys(), ...lastTimes.keys()])
  const sessions: WeChatSession[] = []
  for (const username of candidates) {
    if (!isPrivateChat(username)) continue
    const approxCount = counts.get(tableName(username)) ?? 0
    if (!approxCount) continue
    const contact = contacts.get(username)
    sessions.push({
      username,
      name: displayName(username, contact),
      remark: contact?.remark?.trim() ?? '',
      nickname: contact?.nick_name?.trim() ?? '',
      approxCount,
      lastTime: lastTimes.get(username) ?? 0,
    })
  }
  sessions.sort((a, b) => b.lastTime - a.lastTime || b.approxCount - a.approxCount)

  const listing = { dir, decryptedAt: decryptedAt(dir), sessions }
  sessionCache.set(dir, { key: cacheKey, listing })
  return listing
}

/* -------------------------------- messages ------------------------------- */

interface RawMessage {
  local_id: number
  local_type: number | bigint
  sort_seq: number | bigint
  create_time: number
  sender: string | null
  message_content: string | Uint8Array | null
  WCDB_CT_message_content: number | null
}

/** Type codes the browser importer maps: 1 text, 3 image, 34 voice, 43 video, 47 sticker, 49 link, 50 call. */
type TypeCode = '1' | '3' | '34' | '43' | '47' | '49' | '50'

export interface ExtractedMessage {
  timestamp: number
  sender: string
  isMe: boolean
  type: TypeCode
  content: string
}

function decodeContent(row: RawMessage) {
  const value = row.message_content
  if (value === null || value === undefined) return ''
  if (typeof value === 'string') return value
  const bytes = Buffer.from(value)
  if (row.WCDB_CT_message_content === 4) {
    try {
      return zstdDecompressSync(bytes).toString('utf8')
    } catch {
      // fall through: treat as plain bytes
    }
  }
  return bytes.toString('utf8')
}

function decodeEntities(text: string) {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Number(dec)))
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
}

function xmlTag(xml: string, tag: string) {
  const match = xml.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`))
  return match ? decodeEntities(match[1]).trim() : ''
}

function xmlAttr(xml: string, attr: string) {
  const match = xml.match(new RegExp(`\\s${attr}="([^"]*)"`))
  return match ? decodeEntities(match[1]).trim() : ''
}

const APP_LABELS: Record<number, string> = {
  3: '音乐',
  4: '分享',
  5: '链接',
  6: '文件',
  19: '聊天记录',
  24: '收藏',
  33: '小程序',
  36: '小程序',
  40: '聊天记录',
  51: '视频号',
  53: '接龙',
  63: '直播',
  2000: '转账',
  2001: '红包',
}

/** Where a shared link comes from, for the "一起看的内容" page; the host when no app name is given. */
const SITES: Array<[RegExp, string]> = [
  [/(^|\.)bilibili\.com$|(^|\.)b23\.tv$/, '哔哩哔哩'],
  [/(^|\.)xiaohongshu\.com$|(^|\.)xhslink\.com$/, '小红书'],
  [/(^|\.)douyin\.com$|(^|\.)iesdouyin\.com$/, '抖音'],
  [/(^|\.)zhihu\.com$/, '知乎'],
  [/(^|\.)weibo\.(com|cn)$/, '微博'],
  [/(^|\.)kuaishou\.com$/, '快手'],
  [/(^|\.)music\.163\.com$/, '网易云音乐'],
  [/(^|\.)y\.qq\.com$/, 'QQ音乐'],
  [/(^|\.)taobao\.com$|(^|\.)tb\.cn$/, '淘宝'],
  [/(^|\.)jd\.com$/, '京东'],
  [/(^|\.)dianping\.com$/, '大众点评'],
  [/(^|\.)meituan\.com$/, '美团'],
]

function siteOf(url: string) {
  try {
    const host = new URL(url).hostname.toLowerCase()
    return SITES.find(([pattern]) => pattern.test(host))?.[1] ?? host.replace(/^www\./, '')
  } catch {
    return ''
  }
}

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/**
 * Shared videos, articles and links keep where they came from at the end, as `（@来源）`:
 * `[视频号] 说明（@作者）`, `[公众号] 标题（@公众号名）`, `[链接] 标题（@哔哩哔哩）`.
 * src/lib/shares.ts reads it back.
 */
function withSource(label: string, title: string, source: string) {
  const text = oneLine(title)
  const from = oneLine(source)
  return `[${label}]${text ? ` ${text}` : ''}${from ? `（@${from}）` : ''}`
}

/** Turns one raw row into the importer's shape, or null for system notices. */
function describe(localType: bigint, raw: string): { type: TypeCode; content: string } | null {
  const base = Number(localType & 0xffffffffn)
  switch (base) {
    case 1:
      return { type: '1', content: raw }
    case 3:
      return { type: '3', content: '[图片]' }
    case 34: {
      // voicelength is in milliseconds
      const seconds = Math.round(Number(xmlAttr(raw, 'voicelength')) / 1000)
      return { type: '34', content: seconds > 0 ? `[语音] ${seconds}秒` : '[语音]' }
    }
    case 43: {
      const seconds = Number(xmlAttr(raw, 'playlength'))
      return { type: '43', content: seconds > 0 ? `[视频] ${seconds}秒` : '[视频]' }
    }
    case 47:
      return { type: '47', content: '[表情]' }
    case 42: {
      const name = xmlAttr(raw, 'nickname')
      return { type: '49', content: name ? `[名片] ${name}` : '[名片]' }
    }
    case 48: {
      const place = xmlAttr(raw, 'poiname') || xmlAttr(raw, 'label')
      return { type: '49', content: place ? `[位置] ${place}` : '[位置]' }
    }
    case 50: {
      // e.g. "通话时长 01:49", "对方无应答", "已取消"; room_type 0 is a video call, 1 a voice call
      const detail = xmlTag(raw, 'msg')
      const room = xmlTag(raw, 'room_type')
      const kind = room === '0' ? '视频通话' : room === '1' ? '语音通话' : '通话'
      return { type: '50', content: detail ? `[${kind}] ${detail}` : `[${kind}]` }
    }
    case 49: {
      const subType = Number(localType >> 32n) || Number(xmlTag(raw, 'type')) || 0
      const title = xmlTag(raw, 'title')
      if (subType === 57) return title ? { type: '1', content: title } : null // quoted reply: the title is the typed text
      if (subType === 62) return null // 拍一拍 is a system notice
      if (subType === 8) return { type: '47', content: '[表情]' }
      const label = APP_LABELS[subType] ?? '链接'
      const usable = title && !title.includes('当前微信版本不支持') ? title : ''
      if (subType === 51) {
        // a 视频号 video: its own caption and author live in <finderFeed>
        const feed = xmlTag(raw, 'finderFeed')
        return { type: '49', content: withSource('视频号', xmlTag(feed, 'desc') || usable, xmlTag(feed, 'nickname')) }
      }
      if (subType === 5) {
        const url = xmlTag(raw, 'url')
        const account = xmlTag(raw, 'sourcedisplayname')
        if (account || /mp\.weixin\.qq\.com/.test(url)) return { type: '49', content: withSource('公众号', usable, account) }
        return { type: '49', content: withSource('链接', usable, xmlTag(raw, 'appname') || siteOf(url)) }
      }
      return { type: '49', content: usable ? `[${label}] ${usable}` : `[${label}]` }
    }
    case 10000:
    case 10002:
      return null
    default:
      return { type: '49', content: '[其他消息]' }
  }
}

export interface ExtractResult {
  session: { name: string; username: string; source: string; decryptedAt: string | null }
  stats: { databases: number; rows: number; skipped: number }
  messages: ExtractedMessage[]
}

export function extractChat(dir: string, username: string): ExtractResult {
  if (!isPrivateChat(username)) throw new Error('只支持一对一的私聊会话')
  const table = tableName(username)
  const contacts = loadContacts(dir)
  const partnerName = displayName(username, contacts.get(username))
  const collected: Array<ExtractedMessage & { order: bigint }> = []
  let databases = 0
  let rows = 0
  let skipped = 0

  for (const file of messageDbFiles(dir)) {
    const db = openReadOnly(file)
    try {
      const exists = db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)
      if (!exists) continue
      databases += 1
      const statement = db.prepare(`
        SELECT m.local_id, CAST(m.local_type AS TEXT) AS local_type, CAST(m.sort_seq AS TEXT) AS sort_seq,
               m.create_time, n.user_name AS sender, m.message_content, m.WCDB_CT_message_content
        FROM "${table}" AS m
        LEFT JOIN Name2Id AS n ON n.rowid = m.real_sender_id
      `)
      for (const row of statement.iterate() as unknown as Iterable<RawMessage>) {
        rows += 1
        const sender = row.sender ?? ''
        if (!sender) {
          skipped += 1 // rows without a sender are system notices
          continue
        }
        let content = decodeContent(row)
        // Some clients prefix the sender id even in private chats.
        if (content.startsWith(`${sender}:\n`)) content = content.slice(sender.length + 2)
        const described = describe(BigInt(row.local_type), content)
        if (!described || !described.content.trim()) {
          skipped += 1
          continue
        }
        const isMe = sender !== username
        collected.push({
          timestamp: Number(row.create_time),
          sender: isMe ? '我' : partnerName,
          isMe,
          type: described.type,
          content: described.content,
          order: BigInt(row.sort_seq),
        })
      }
    } finally {
      db.close()
    }
  }

  if (!databases) throw new Error('没有在解密数据库中找到这个会话的消息表')
  collected.sort((a, b) => a.timestamp - b.timestamp || (a.order < b.order ? -1 : a.order > b.order ? 1 : 0))
  return {
    session: { name: partnerName, username, source: 'wechat-db', decryptedAt: decryptedAt(dir) },
    stats: { databases, rows, skipped },
    messages: collected.map(({ order: _order, ...message }) => message),
  }
}

/* ------------------------------ vite plugin ------------------------------ */

function sendJson(res: ServerResponse, status: number, body: unknown) {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.setHeader('Cache-Control', 'no-store')
  res.end(JSON.stringify(body))
}

/** Refuses requests sent by other websites open in the same browser. */
function isSameOrigin(req: IncomingMessage) {
  const origin = req.headers.origin
  if (!origin) return true
  try {
    return new URL(origin).host === req.headers.host
  } catch {
    return false
  }
}

function readBody(req: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    let size = 0
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > 2_000_000) {
        reject(new Error('请求体过大'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    req.on('error', reject)
  })
}

type Resolved = { dir: string; mode: 'live' | 'export'; decrypt?: DecryptStatus }

/**
 * Prefers decrypting the live db_storage (always-current data) when both the
 * directory and the per-database keys are available; otherwise falls back to a
 * directory JunHaiChatExport has already decrypted. `source` can force either.
 */
function resolveWorkingDir(params: URLSearchParams): Resolved | { error: string } {
  const source = params.get('source')
  if (source !== 'export') {
    const dbStorage = resolveDbStorage(params.get('dbStorage') ?? undefined)
    const keyMap = loadKeyMap()
    const keyCount = Object.keys(keyMap).length
    if (dbStorage && keyCount) {
      const decrypt = ensureDecryptedDir(dbStorage, keyMap)
      const dir = resolveDecryptedDir(decrypt.dir)
      if (dir) return { dir, mode: 'live', decrypt }
    }
    if (source === 'live') {
      if (!dbStorage) return { error: '没有找到微信的 db_storage 目录，请在设置里填写它的路径。' }
      if (!keyCount) return { error: '还没有导入数据库密钥，无法解密实时数据。' }
      return { error: '解密实时数据失败。' }
    }
  }
  const dir = resolveDecryptedDir(params.get('dir') ?? undefined)
  if (dir) return { dir, mode: 'export' }
  return {
    error: '没有可用的微信数据：既没有导入密钥 + db_storage（实时解密），也没有找到 JunHaiChatExport 解密后的目录。',
  }
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  if (!isSameOrigin(req)) return sendJson(res, 403, { error: '拒绝跨站请求' })
  const url = new URL(req.url ?? '/', 'http://localhost')

  // Extract keys automatically from the running WeChat process memory.
  if (url.pathname === '/keys/auto') {
    if (req.method !== 'POST') return sendJson(res, 405, { error: '请用 POST 触发自动取密钥' })
    const dbStorage = resolveDbStorage(url.searchParams.get('dbStorage') ?? undefined)
    if (!dbStorage) return sendJson(res, 404, { error: '没有找到微信的 db_storage 目录，请在设置里填写它的路径。' })
    try {
      const result = await autoScanKeys(dbStorage)
      return sendJson(res, 200, result)
    } catch (error) {
      return sendJson(res, 500, { error: error instanceof Error ? error.message : '自动取密钥失败' })
    }
  }

  // Save pasted database keys (salt → key) to the local key store.
  if (url.pathname === '/keys') {
    if (req.method !== 'POST') return sendJson(res, 405, { error: '请用 POST 导入密钥' })
    try {
      const body = await readBody(req)
      const result = saveKeys(body)
      if (!result.added) return sendJson(res, 400, { error: '没有从文本中解析出任何「salt + 密钥」对。' })
      return sendJson(res, 200, result)
    } catch (error) {
      return sendJson(res, 500, { error: error instanceof Error ? error.message : '保存密钥失败' })
    }
  }

  if (req.method !== 'GET') return sendJson(res, 405, { error: '只支持 GET 请求' })

  // A voice message, decoded from WeChat's media database into a WAV.
  if (url.pathname === '/voice') {
    const dbStorage = resolveDbStorage(url.searchParams.get('dbStorage') ?? undefined)
    const username = url.searchParams.get('username') ?? ''
    const time = Number(url.searchParams.get('t'))
    if (!dbStorage) return sendJson(res, 404, { error: '没有找到微信的 db_storage 目录' })
    if (!isPrivateChat(username) || !Number.isFinite(time)) return sendJson(res, 400, { error: '缺少会话或时间' })
    try {
      const file = await readVoice(dbStorage, username, Math.round(time))
      if (!file) return sendJson(res, 404, { error: '本机微信里没有这条语音（可能没有下载到这台电脑上）' })
      res.statusCode = 200
      res.setHeader('Content-Type', 'audio/wav')
      res.setHeader('Cache-Control', 'private, max-age=86400')
      res.end(file)
      return
    } catch (error) {
      return sendJson(res, 500, { error: error instanceof Error ? error.message : '读取语音失败' })
    }
  }

  // Photos of one chat, read straight from WeChat's attachment folder.
  if (url.pathname === '/photos' || url.pathname === '/photo' || url.pathname === '/photo-key') {
    const dbStorage = resolveDbStorage(url.searchParams.get('dbStorage') ?? undefined)
    if (!dbStorage) return sendJson(res, 404, { error: '没有找到微信的 db_storage 目录，照片墙需要本机微信的数据。' })
    const account = accountDirOf(dbStorage)
    if (url.pathname === '/photo-key') {
      // the first time the keys are worked out in the background; the page polls this
      const status = imageKeyStatus(account)
      if (status === 'missing') void imageKeyFor(account)
      return sendJson(res, 200, { status: status === 'missing' ? 'working' : status })
    }
    const username = url.searchParams.get('username') ?? ''
    if (!isPrivateChat(username)) return sendJson(res, 400, { error: '只支持一对一的私聊会话' })
    if (url.pathname === '/photos') return sendJson(res, 200, { months: listPhotos(account, username) })
    try {
      const photo = await readPhoto(account, username, url.searchParams.get('id') ?? '', url.searchParams.get('size') === 'full' ? 'full' : 'thumb')
      if (!photo) return sendJson(res, 404, { error: '这张照片无法读取' })
      res.statusCode = 200
      res.setHeader('Content-Type', photo.mime)
      res.setHeader('Cache-Control', 'private, max-age=86400')
      res.end(photo.data)
      return
    } catch (error) {
      return sendJson(res, 500, { error: error instanceof Error ? error.message : '读取照片失败' })
    }
  }

  // Report what data sources are available without decrypting anything.
  if (url.pathname === '/status') {
    const dbStorage = resolveDbStorage(url.searchParams.get('dbStorage') ?? undefined)
    const keyCount = Object.keys(loadKeyMap()).length
    const exportDir = resolveDecryptedDir()
    return sendJson(res, 200, {
      dbStorage,
      keyCount,
      exportDir,
      canLive: Boolean(dbStorage && keyCount),
    })
  }

  try {
    const resolved = resolveWorkingDir(url.searchParams)
    if ('error' in resolved) return sendJson(res, 404, { error: resolved.error })
    if (url.pathname === '/sessions') {
      const listing = listSessions(resolved.dir)
      return sendJson(res, 200, { ...listing, mode: resolved.mode, decrypt: resolved.decrypt })
    }
    if (url.pathname === '/extract') {
      const username = url.searchParams.get('username') ?? ''
      if (!username) return sendJson(res, 400, { error: '缺少会话 username' })
      const result = extractChat(resolved.dir, username)
      return sendJson(res, 200, { ...result, mode: resolved.mode })
    }
    return sendJson(res, 404, { error: '未知接口' })
  } catch (error) {
    return sendJson(res, 500, { error: error instanceof Error ? error.message : '读取微信数据库失败' })
  }
}

export function wechatExtractorPlugin(): Plugin {
  return {
    name: 'local-wechat-extractor',
    configureServer(server) {
      server.middlewares.use('/api/wechat', handle)
    },
    configurePreviewServer(server) {
      server.middlewares.use('/api/wechat', handle)
    },
  }
}

