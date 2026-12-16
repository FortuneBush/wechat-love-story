import type { ArchiveExtras, ChatMessage, MessageType, MetricSettings, Profile } from '../types'
import type { RangeWindow } from './analytics'

/**
 * The archive file format shared by offline snapshots, the local default archive and the
 * background sync (server/archiveSync.ts). No browser APIs here: the server imports it too.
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

export function decodeSnapshotRows(rows: SnapshotRow[]): ChatMessage[] {
  return rows.map(([ts, date, time, speaker, type, content], index) => ({
    id: `s-${index}`,
    ts,
    date,
    time,
    speaker: speaker === 0 ? 'me' : 'partner',
    type: SNAPSHOT_TYPES[type] ?? 'text',
    content,
  }))
}
