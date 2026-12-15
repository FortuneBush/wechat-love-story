/**
 * Photos from this computer's WeChat 4.x, for the photo wall.
 *
 * WeChat keeps a chat's pictures in  <account>/msg/attach/<md5(partner wxid)>/<YYYY-MM>/Img/
 * as `<name>.dat` (original), `<name>_h.dat` (HD) and `<name>_t.dat` (thumbnail). A "V2" file
 * starts with 07 08 56 32 08 07, then the sizes of an AES-128-ECB section and an XOR section;
 * the bytes between them are stored as they are. ("V1" files use a fixed AES key; very old
 * files are XORed whole.)
 *
 * The keys come from the account itself: the XOR key is the low byte of the account's uin,
 * and the AES key is the first 16 hex characters of md5(uin + wxid). The XOR key can be read
 * off any thumbnail (a JPEG ends in FF D9), which leaves 2^24 uins to try against one AES
 * block — a couple of minutes on all cores, once. A candidate has to turn the first block into
 * an image header *and* leave valid PKCS#7 padding in the last block of the AES section, so a
 * lucky header match can't pass. The result is cached next to the database keys.
 *
 * Read-only: nothing in WeChat's folders is changed, and nothing leaves this computer.
 */
import { createDecipheriv, createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { cpus, homedir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { Worker } from 'node:worker_threads'

const STORE_DIR = join(homedir(), '.visual-chat-analysis')
const KEY_FILE = join(STORE_DIR, 'image-keys.json')
const V1 = '070856310807'
const V2 = '070856320807'
const V1_KEY = 'cfcd208495d565ef'

export interface ImageKey {
  aes: string
  xor: number
}

/** The account folder (…/xwechat_files/<wxid>_xxxx) that holds db_storage and msg/attach. */
export function accountDirOf(dbStorage: string) {
  return dirname(dbStorage)
}

function chatDir(accountDir: string, username: string) {
  return join(accountDir, 'msg', 'attach', createHash('md5').update(username).digest('hex'))
}

/* ---------------------------------- keys --------------------------------- */

function readKeyFile(): Record<string, ImageKey> {
  try {
    return JSON.parse(readFileSync(KEY_FILE, 'utf8')) as Record<string, ImageKey>
  } catch {
    return {}
  }
}

function looksLikeImage(data: Buffer) {
  return (data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff)
    || (data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e)
    || ['GIF8', 'RIFF', 'wxgf'].includes(data.subarray(0, 4).toString('latin1'))
}

/** A V2 thumbnail to derive the keys from: its tail gives the XOR key, its first block checks the AES key. */
function findSample(accountDir: string): Buffer | null {
  const attach = join(accountDir, 'msg', 'attach')
  if (!existsSync(attach)) return null
  for (const chat of readdirSync(attach)) {
    for (const month of readdirSync(join(attach, chat))) {
      const dir = join(attach, chat, month, 'Img')
      if (!existsSync(dir)) continue
      for (const name of readdirSync(dir)) {
        if (!name.endsWith('_t.dat')) continue
        const data = readFileSync(join(dir, name))
        if (data.subarray(0, 6).toString('hex') === V2 && data.readUInt32LE(10) > 0) return data
      }
    }
  }
  return null
}

// Runs in worker threads, each trying every n-th value of the uin's upper 24 bits.
const SEARCH = `
const { parentPort, workerData } = require('node:worker_threads')
const { createHash, createDecipheriv } = require('node:crypto')
const { start, step, xor, block, last, pad, names } = workerData
const cipher = Buffer.from(block)
const lastBlock = Buffer.from(last)
const decrypt = (key, data) => {
  const decipher = createDecipheriv('aes-128-ecb', Buffer.from(key, 'latin1'), null)
  decipher.setAutoPadding(false)
  return decipher.update(data)
}
const padded = (key) => decrypt(key, lastBlock).subarray(16 - pad).every((byte) => byte === pad)
const looks = (d) => (d[0] === 0xff && d[1] === 0xd8 && d[2] === 0xff) || (d[0] === 0x89 && d[1] === 0x50 && d[2] === 0x4e)
  || ['GIF8', 'RIFF', 'wxgf'].includes(d.subarray(0, 4).toString('latin1'))
for (let high = start; high < 16777216; high += step) {
  const uin = ((high << 8) | xor) >>> 0
  for (const name of names) {
    const key = createHash('md5').update(String(uin) + name).digest('hex').slice(0, 16)
    if (looks(decrypt(key, cipher)) && padded(key)) { parentPort.postMessage(key); process.exit(0) }
  }
}
parentPort.postMessage(null)
`

function searchAesKey(xor: number, sample: Buffer, names: string[]): Promise<string | null> {
  const aesSize = sample.readUInt32LE(6)
  const pad = 16 - (aesSize % 16)
  const aesLength = aesSize + pad
  const block = sample.subarray(15, 31)
  const last = sample.subarray(15 + aesLength - 16, 15 + aesLength)
  const count = Math.max(1, Math.min(16, cpus().length))
  return new Promise((resolve) => {
    const workers: Worker[] = []
    let finished = 0
    const stop = (key: string | null) => {
      workers.forEach((worker) => void worker.terminate())
      resolve(key)
    }
    for (let index = 0; index < count; index += 1) {
      const worker = new Worker(SEARCH, { eval: true, workerData: { start: index, step: count, xor, block: [...block], last: [...last], pad, names } })
      workers.push(worker)
      worker.on('message', (key: string | null) => {
        if (key) stop(key)
        else if (++finished === count) stop(null)
      })
      worker.on('error', () => {
        if (++finished === count) stop(null)
      })
    }
  })
}

const pending = new Map<string, Promise<ImageKey | null>>()

/** 'ready' once the keys are cached, 'working' while they're being worked out. */
export function imageKeyStatus(accountDir: string): 'ready' | 'working' | 'missing' {
  if (readKeyFile()[accountDir]?.aes) return 'ready'
  return pending.has(accountDir) ? 'working' : 'missing'
}

/** The image keys of an account, worked out once (a few seconds) and then cached. */
export function imageKeyFor(accountDir: string): Promise<ImageKey | null> {
  const cached = readKeyFile()[accountDir]
  if (cached?.aes) return Promise.resolve(cached)
  const running = pending.get(accountDir)
  if (running) return running
  const job = (async () => {
    const sample = findSample(accountDir)
    if (!sample) return null
    const xor = sample[sample.length - 1] ^ 0xd9
    const folder = basename(accountDir)
    const names = [...new Set([folder.replace(/_[0-9a-f]{4}$/i, ''), folder])]
    const aes = await searchAesKey(xor, sample, names)
    if (!aes) return null
    const key = { aes, xor }
    mkdirSync(STORE_DIR, { recursive: true })
    writeFileSync(KEY_FILE, JSON.stringify({ ...readKeyFile(), [accountDir]: key }), { mode: 0o600 })
    return key
  })().finally(() => pending.delete(accountDir))
  pending.set(accountDir, job)
  return job
}

/* --------------------------------- decode -------------------------------- */

const MIME: Array<[string, (data: Buffer) => boolean]> = [
  ['image/jpeg', (data) => data[0] === 0xff && data[1] === 0xd8],
  ['image/png', (data) => data[0] === 0x89 && data[1] === 0x50],
  ['image/gif', (data) => data.subarray(0, 4).toString('latin1') === 'GIF8'],
  ['image/webp', (data) => data.subarray(0, 4).toString('latin1') === 'RIFF'],
]

/** Decrypts one .dat file; null for formats a browser can't show (WeChat's HEVC "wxgf"). */
export function decodeDat(file: Buffer, key: ImageKey): { data: Buffer; mime: string } | null {
  const signature = file.subarray(0, 6).toString('hex')
  let data: Buffer
  if (signature === V1 || signature === V2) {
    const aesSize = file.readUInt32LE(6)
    const xorSize = file.readUInt32LE(10)
    const aesLength = aesSize + (16 - (aesSize % 16))
    const decipher = createDecipheriv('aes-128-ecb', Buffer.from(signature === V1 ? V1_KEY : key.aes, 'latin1'), null)
    const head = Buffer.concat([decipher.update(file.subarray(15, 15 + aesLength)), decipher.final()])
    const rawEnd = file.length - xorSize
    const middle = file.subarray(15 + aesLength, rawEnd)
    const tail = Buffer.from(file.subarray(rawEnd))
    for (let index = 0; index < tail.length; index += 1) tail[index] ^= key.xor
    data = Buffer.concat([head, middle, tail])
  } else {
    // older clients XOR the whole file with one byte; recover it from the JPEG/PNG/GIF header
    const guesses = [file[0] ^ 0xff, file[0] ^ 0x89, file[0] ^ 0x47]
    const xor = guesses.find((guess) => (file[1] ^ guess) === 0xd8 || (file[1] ^ guess) === 0x50 || (file[1] ^ guess) === 0x49)
    if (xor === undefined) return null
    data = Buffer.from(file)
    for (let index = 0; index < data.length; index += 1) data[index] ^= xor
  }
  const mime = MIME.find(([, test]) => test(data))?.[0]
  return mime ? { data, mime } : null
}

/* --------------------------------- listing -------------------------------- */

export interface PhotoMonth {
  month: string
  photos: Array<{ id: string; time: number }>
}

/** Every picture of a chat, grouped by month (newest last). Only file names and times are read. */
export function listPhotos(accountDir: string, username: string): PhotoMonth[] {
  const dir = chatDir(accountDir, username)
  if (!existsSync(dir)) return []
  const months: PhotoMonth[] = []
  for (const month of readdirSync(dir).filter((name) => /^\d{4}-\d{2}$/.test(name)).sort()) {
    const imageDir = join(dir, month, 'Img')
    if (!existsSync(imageDir)) continue
    const seen = new Map<string, number>()
    for (const name of readdirSync(imageDir)) {
      const match = name.match(/^([0-9a-f]{32})(?:_[th])?\.dat$/)
      if (!match) continue
      const time = statSync(join(imageDir, name)).mtimeMs
      seen.set(match[1], Math.min(seen.get(match[1]) ?? Infinity, time))
    }
    const photos = [...seen.entries()].map(([name, time]) => ({ id: `${month}/${name}`, time: Math.round(time) })).sort((a, b) => a.time - b.time)
    if (photos.length) months.push({ month, photos })
  }
  return months
}

/** One picture: the thumbnail for the wall, the largest version for viewing. */
export async function readPhoto(accountDir: string, username: string, id: string, size: 'thumb' | 'full') {
  const match = id.match(/^(\d{4}-\d{2})\/([0-9a-f]{32})$/)
  if (!match) return null
  const key = await imageKeyFor(accountDir)
  if (!key) return null
  const imageDir = join(chatDir(accountDir, username), match[1], 'Img')
  const order = size === 'thumb' ? ['_t', '', '_h'] : ['_h', '', '_t']
  for (const suffix of order) {
    const file = join(imageDir, `${match[2]}${suffix}.dat`)
    if (!existsSync(file)) continue
    try {
      const decoded = decodeDat(readFileSync(file), key)
      if (decoded) return decoded
    } catch {
      // a damaged or half-downloaded file: try the next version
    }
  }
  return null
}
