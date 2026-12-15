import type { ArchiveExtras, ChatMessage, MessageType, MetricSettings, Profile } from '../types'
import type { RangeWindow } from './analytics'

/**
 * Offline snapshot support.
 *
 * `npm run snapshot` produces a single self-contained HTML file: the built app plus the
 * chat archive embedded as `<script id="snapshot-data" type="application/json">`.
 * Opening that file (even from file://) runs the app read-only on the embedded data.
 */

export const SNAPSHOT_TYPES: MessageType[] = ['text', 'sticker', 'image', 'voice', 'video', 'call', 'link', 'system']

/** Compact row: [ts, date, time, speaker (0 = me, 1 = partner), type index, content] */
export type SnapshotRow = [number, string, string, 0 | 1, number, string]

/** Where an archive came from, so it can be brought up to date later. */
export interface ArchiveOrigin {
  kind: 'wechat'
  /** the partner's wxid */
  username: string
  name: string
}

export interface SnapshotPayload {
  version: 1
  sourceName: string
  generatedAt: string
  /** last time new messages were pulled in from WeChat */
  syncedAt?: string
  profile: Profile
  defaultRange?: RangeWindow
  /** only in the local default archive; never written into shareable snapshots */
  origin?: ArchiveOrigin
  /** bookmarks, day notes and the pair's own words */
  extras?: ArchiveExtras
  /** how the numbers were counted when the snapshot was made */
  metrics?: MetricSettings
  rows: SnapshotRow[]
}

export interface Snapshot {
  sourceName: string
  generatedAt: string
  syncedAt?: string
  profile: Profile
  defaultRange?: RangeWindow
  origin?: ArchiveOrigin
  extras?: ArchiveExtras
  metrics?: MetricSettings
  messages: ChatMessage[]
}

export function encodeSnapshotRows(messages: ChatMessage[]): SnapshotRow[] {
  return messages.map((message) => [
    message.ts,
    message.date,
    message.time,
    message.speaker === 'me' ? 0 : 1,
    Math.max(0, SNAPSHOT_TYPES.indexOf(message.type)),
    message.content,
  ])
}

function decode(payload: SnapshotPayload): Snapshot {
  return {
    sourceName: payload.sourceName,
    generatedAt: payload.generatedAt,
    syncedAt: payload.syncedAt,
    profile: payload.profile,
    defaultRange: payload.defaultRange,
    origin: payload.origin,
    extras: payload.extras,
    metrics: payload.metrics,
    messages: payload.rows.map(([ts, date, time, speaker, type, content], index) => ({
      id: `s-${index}`,
      ts,
      date,
      time,
      speaker: speaker === 0 ? 'me' : 'partner',
      type: SNAPSHOT_TYPES[type] ?? 'text',
      content,
    })),
  }
}

function readSnapshot(): Snapshot | null {
  if (typeof document === 'undefined') return null
  const element = document.getElementById('snapshot-data')
  if (!element?.textContent) return null
  try {
    const payload = JSON.parse(element.textContent) as SnapshotPayload
    return payload.version === 1 && Array.isArray(payload.rows) ? decode(payload) : null
  } catch {
    return null
  }
}

/**
 * The embedded archive when running as an offline snapshot, otherwise null.
 * For an encrypted snapshot it stays null until `unlockSnapshot` succeeds, so read it at
 * render time rather than caching it at module load.
 */
export let snapshot = readSnapshot()

/* --------------------------- encrypted snapshots -------------------------- */

/** Written by `npm run snapshot -- --password …`; see scripts/snapshot.mjs. */
interface LockedSnapshot {
  v: 1
  iterations: number
  salt: string
  iv: string
  data: string
  hint?: string
}

function readLocked(): LockedSnapshot | null {
  if (typeof document === 'undefined') return null
  const element = document.getElementById('snapshot-locked')
  if (!element?.textContent) return null
  try {
    const locked = JSON.parse(element.textContent) as LockedSnapshot
    return locked.v === 1 && locked.data ? locked : null
  } catch {
    return null
  }
}

const locked = readLocked()

/** True while the page holds an encrypted archive that hasn't been opened yet. */
export const isLocked = () => Boolean(locked) && !snapshot

export const lockHint = locked?.hint ?? ''

/** WebCrypto only exists on https, localhost and local files. */
export const canUnlock = typeof crypto !== 'undefined' && Boolean(crypto.subtle) && typeof DecompressionStream !== 'undefined'

function fromBase64(value: string) {
  const binary = atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}

/**
 * Decrypts the embedded archive in this browser. Resolves to false for a wrong password
 * (AES-GCM authentication fails); nothing is sent anywhere.
 */
export async function unlockSnapshot(password: string): Promise<boolean> {
  if (!locked) return false
  try {
    const material = await crypto.subtle.importKey('raw', new TextEncoder().encode(password.normalize('NFKC')), 'PBKDF2', false, ['deriveKey'])
    const key = await crypto.subtle.deriveKey(
      { name: 'PBKDF2', salt: fromBase64(locked.salt), iterations: locked.iterations, hash: 'SHA-256' },
      material,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt'],
    )
    const zipped = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: fromBase64(locked.iv) }, key, fromBase64(locked.data))
    const text = await new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip'))).text()
    const payload = JSON.parse(text) as SnapshotPayload
    if (payload.version !== 1 || !Array.isArray(payload.rows)) return false
    snapshot = decode(payload)
    document.title = `${payload.profile.myName} & ${payload.profile.partnerName} · 聊天档案`
    return true
  } catch {
    return false
  }
}

/**
 * The chat this machine opens with, if one was set with `npm run set-default`.
 * Served by the local dev / preview server only; a static deployment simply has none.
 */
export async function loadDefaultArchive(): Promise<Snapshot | null> {
  try {
    const response = await fetch('/api/default-archive', { cache: 'no-store' })
    if (response.status !== 200 || !response.headers.get('content-type')?.includes('json')) return null
    const payload = (await response.json()) as SnapshotPayload
    return payload.version === 1 && Array.isArray(payload.rows) && payload.rows.length ? decode(payload) : null
  } catch {
    return null
  }
}
