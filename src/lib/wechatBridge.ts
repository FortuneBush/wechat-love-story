/** Client for the local WeChat extractor served by `server/wechatExtractor.ts`. */

export interface WeChatSession {
  username: string
  name: string
  remark: string
  nickname: string
  approxCount: number
  lastTime: number
}

export interface SessionListing {
  dir: string
  decryptedAt: string | null
  sessions: WeChatSession[]
  /** 'live' = decrypted from the running WeChat's db_storage; 'export' = read from JunHaiChatExport's output. */
  mode?: 'live' | 'export'
  decrypt?: { decrypted: number; reused: number; missingKey: string[]; failed: string[] }
}

export interface BridgeStatus {
  dbStorage: string | null
  keyCount: number
  exportDir: string | null
  canLive: boolean
}

export class BridgeUnavailableError extends Error {}

const DIR_KEY = 'vca.wechatDecryptedDir'

export function loadSavedDir() {
  try {
    return localStorage.getItem(DIR_KEY) ?? ''
  } catch {
    return ''
  }
}

export function saveDir(dir: string) {
  try {
    if (dir.trim()) localStorage.setItem(DIR_KEY, dir.trim())
    else localStorage.removeItem(DIR_KEY)
  } catch {
    // storage may be disabled; the folder just won't be remembered
  }
}

async function request(path: string, params: Record<string, string>) {
  const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value))
  let response: Response
  try {
    response = await fetch(`/api/wechat${path}?${query}`)
  } catch {
    throw new BridgeUnavailableError('连接不到本机提取服务')
  }
  // A static host answers with index.html (or a plain 404) instead of JSON.
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new BridgeUnavailableError('本机提取服务未运行')
  }
  const body = await response.json() as { error?: string }
  if (!response.ok) throw new Error(body.error ?? `请求失败（${response.status}）`)
  return body
}

export async function fetchStatus() {
  return await request('/status', {}) as BridgeStatus
}

export async function fetchSessions(dir: string) {
  return await request('/sessions', { dir }) as SessionListing
}

/** Returns the raw JSON text so it can go through the regular importer. */
export async function fetchChat(dir: string, username: string) {
  const body = await request('/extract', { dir, username })
  return JSON.stringify(body)
}

/** Sends the pasted "salt → key" dump to the local server, which stores it for live decryption. */
export async function importKeys(text: string) {
  let response: Response
  try {
    response = await fetch('/api/wechat/keys', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: text })
  } catch {
    throw new BridgeUnavailableError('连接不到本机提取服务')
  }
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new BridgeUnavailableError('本机提取服务未运行')
  }
  const body = await response.json() as { error?: string; added?: number; total?: number }
  if (!response.ok) throw new Error(body.error ?? `导入失败（${response.status}）`)
  return body as { added: number; total: number }
}

/** Asks the local server to extract keys from the running WeChat's memory (no paste, no JunHaiChatExport). */
export async function autoImportKeys() {
  let response: Response
  try {
    response = await fetch('/api/wechat/keys/auto', { method: 'POST' })
  } catch {
    throw new BridgeUnavailableError('连接不到本机提取服务')
  }
  if (!response.headers.get('content-type')?.includes('application/json')) {
    throw new BridgeUnavailableError('本机提取服务未运行')
  }
  const body = await response.json() as { error?: string; added?: number; total?: number; scanned?: number }
  if (!response.ok) throw new Error(body.error ?? `自动取密钥失败（${response.status}）`)
  return body as { added: number; total: number; scanned: number }
}

/* --------------------------------- photos -------------------------------- */

export interface PhotoMonth {
  month: string
  photos: Array<{ id: string; time: number }>
}

/** 'ready' once the image keys are known; the first time they take a couple of minutes to work out. */
export async function fetchPhotoKeyStatus() {
  const body = await request('/photo-key', {}) as { status: 'ready' | 'working' }
  return body.status
}

export async function fetchPhotos(username: string) {
  const body = await request('/photos', { username }) as { months: PhotoMonth[] }
  return body.months
}

export function photoUrl(username: string, id: string, size: 'thumb' | 'full') {
  return `/api/wechat/photo?${new URLSearchParams({ username, id, size })}`
}

/** A voice message as a WAV, looked up by its chat and send time. */
export function voiceUrl(username: string, ts: number) {
  return `/api/wechat/voice?${new URLSearchParams({ username, t: String(Math.round(ts / 1000)) })}`
}
