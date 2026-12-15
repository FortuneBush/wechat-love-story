import type { ChatMessage, Speaker } from '../types'
import { sortMessages } from './analytics'
import { applyParticipantRoles, parseChatFile } from './importer'
import { encodeSnapshotRows, type ArchiveOrigin, type Snapshot, type SnapshotPayload } from './snapshot'
import { fetchChat, fetchSessions, fetchStatus, loadSavedDir } from './wechatBridge'

/**
 * Keeping an archive that came from this computer's WeChat up to date.
 *
 * The WeChat databases always hold the whole history, so a sync simply extracts the chat
 * again and lets the fresh copy replace the stretch of time it covers. Messages outside
 * that stretch (say, older ones WeChat has since cleaned up) are kept.
 */

/** True when the local extractor can read WeChat right now (dev / preview server on this machine). */
export async function canSyncWeChat() {
  try {
    const status = await fetchStatus()
    return status.canLive || Boolean(status.exportDir)
  } catch {
    return false
  }
}

/** Archives saved before origins were recorded are named `chat_<name>.json` (CLI) or `微信_<name>.json` (import page). */
function contactFromSourceName(sourceName: string) {
  return sourceName.match(/^(?:chat_|微信_)(.+)\.json$/)?.[1]?.trim() ?? ''
}

/** The WeChat contact an archive was extracted from, recovered from its file name when it wasn't recorded. */
export async function resolveOrigin(origin: ArchiveOrigin | undefined, sourceName: string): Promise<ArchiveOrigin | null> {
  if (origin?.kind === 'wechat' && origin.username) return origin
  const name = contactFromSourceName(sourceName)
  if (!name) return null
  const { sessions } = await fetchSessions(loadSavedDir())
  const matches = sessions.filter((session) => [session.name, session.remark, session.nickname].includes(name))
  return matches.length === 1 ? { kind: 'wechat', username: matches[0].username, name: matches[0].name } : null
}

/** Extracts the chat again and returns its messages with both sides identified. */
export async function fetchLatest(origin: ArchiveOrigin): Promise<ChatMessage[]> {
  const parsed = parseChatFile(await fetchChat(loadSavedDir(), origin.username), `微信_${origin.name}.json`)
  if (parsed.status === 'error') {
    throw new Error(parsed.diagnostics.find((diagnostic) => diagnostic.severity === 'error')?.message ?? '解析最新消息失败')
  }
  const roles: Record<string, Speaker> = {}
  parsed.participants.forEach((participant) => {
    if (participant.suggestedRole !== 'unknown') roles[participant.name] = participant.suggestedRole
  })
  return sortMessages(applyParticipantRoles(parsed.messages, roles))
}

/**
 * The fresh extraction wins for the time it covers; whatever the current archive has outside
 * it stays. `added` counts messages newer than anything the archive had before.
 */
export function mergeLatest(current: ChatMessage[], fresh: ChatMessage[]) {
  if (!fresh.length) return { messages: current, added: 0 }
  const firstFresh = fresh[0].ts
  const lastFresh = fresh[fresh.length - 1].ts
  const before = current.filter((message) => message.ts < firstFresh)
  const after = current.filter((message) => message.ts > lastFresh)
  const lastKnown = current.length ? current[current.length - 1].ts : Number.NEGATIVE_INFINITY
  const messages = [...before, ...fresh, ...after].map((message, index) => ({
    ...message,
    id: `import-${String(index).padStart(6, '0')}`,
  }))
  return { messages, added: fresh.filter((message) => message.ts > lastKnown).length }
}

/**
 * Writes the default archive back to local/default-archive.json (dev / preview server only):
 * after a sync, and when its names, bookmarks, notes or words change.
 */
export async function saveDefaultArchive(archive: Snapshot, messages: ChatMessage[]) {
  const payload: SnapshotPayload = {
    version: 1,
    sourceName: archive.sourceName,
    generatedAt: archive.generatedAt,
    syncedAt: archive.syncedAt,
    profile: archive.profile,
    defaultRange: archive.defaultRange,
    origin: archive.origin,
    extras: archive.extras,
    rows: encodeSnapshotRows(messages),
  }
  const response = await fetch('/api/default-archive', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  })
  if (!response.ok) throw new Error(`默认档案写回失败（${response.status}）`)
}
