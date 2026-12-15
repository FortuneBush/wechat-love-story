/**
 * Voice messages from this computer's WeChat 4.x, played back in the replay.
 *
 * WeChat keeps them in message/media_N.db, table VoiceInfo(chat_name_id, create_time,
 * local_id, svr_id, voice_data): one SILK clip per row, matched to a chat through that
 * database's own Name2Id table and to a message by its send time. The databases are
 * decrypted on first use (they can be large, so a normal sync leaves them alone), and the
 * clip is decoded with silk-wasm into a WAV the browser can play.
 *
 * Read-only, and nothing leaves this computer.
 */
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { decode } from 'silk-wasm'
import { ensureDecryptedDir, loadKeyMap, mediaDbFiles } from './wechatDecryptor'

const SAMPLE_RATE = 24_000
const cache = new Map<string, Buffer>()
const CACHE_SIZE = 40

function wav(pcm: Uint8Array, sampleRate: number) {
  const header = Buffer.alloc(44)
  header.write('RIFF', 0)
  header.writeUInt32LE(36 + pcm.length, 4)
  header.write('WAVE', 8)
  header.write('fmt ', 12)
  header.writeUInt32LE(16, 16)
  header.writeUInt16LE(1, 20) // PCM
  header.writeUInt16LE(1, 22) // mono
  header.writeUInt32LE(sampleRate, 24)
  header.writeUInt32LE(sampleRate * 2, 28)
  header.writeUInt16LE(2, 32)
  header.writeUInt16LE(16, 34)
  header.write('data', 36)
  header.writeUInt32LE(pcm.length, 40)
  return Buffer.concat([header, Buffer.from(pcm.buffer, pcm.byteOffset, pcm.length)])
}

function findClip(dir: string, files: string[], username: string, createTime: number): Uint8Array | null {
  for (const rel of files) {
    let db: DatabaseSync | null = null
    try {
      db = new DatabaseSync(join(dir, rel), { readOnly: true })
      const name = db.prepare('SELECT rowid AS id FROM Name2Id WHERE user_name = ?').get(username) as { id: number } | undefined
      if (!name) continue
      // a second either way: the message and the clip are stamped separately
      const row = db.prepare(`
        SELECT voice_data AS data FROM VoiceInfo
        WHERE chat_name_id = ? AND create_time BETWEEN ? AND ?
        ORDER BY ABS(create_time - ?), local_id LIMIT 1
      `).get(name.id, createTime - 1, createTime + 1, createTime) as { data: Uint8Array } | undefined
      if (row?.data?.length) return row.data
    } catch {
      // a database without these tables, or one still being written: try the next
    } finally {
      db?.close()
    }
  }
  return null
}

/** The voice message sent in this chat at this time (epoch seconds), as a WAV file. */
export async function readVoice(dbStorage: string, username: string, createTime: number): Promise<Buffer | null> {
  const key = `${username}:${createTime}`
  const hit = cache.get(key)
  if (hit) return hit
  const files = mediaDbFiles(dbStorage)
  if (!files.length) return null
  const status = ensureDecryptedDir(dbStorage, loadKeyMap(), files)
  const clip = findClip(status.dir, files, username, createTime)
  if (!clip) return null
  // WeChat's clips have one extra byte before "#!SILK_V3"; silk-wasm expects and skips it
  const decoded = await decode(clip, SAMPLE_RATE)
  const file = wav(decoded.data, SAMPLE_RATE)
  cache.set(key, file)
  if (cache.size > CACHE_SIZE) cache.delete(cache.keys().next().value as string)
  return file
}
