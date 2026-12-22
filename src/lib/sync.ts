import type { ArchiveExtras, ChatMessage, Profile, Speaker } from '../types'
import { sortMessages } from './analytics'
import { applyParticipantRoles, parseChatFile } from './importer'
import { normalizeExtras, type ExtrasOp } from './extrasOps'
import type { ArchiveOrigin } from './snapshot'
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

export { mergeLatest } from './archive'

/** Refused by the server (rather than unreachable): sending it again won't help. */
export class RefusedError extends Error {}

/** Sends changes to bookmarks, notes, wishes or words; the reply is the merged result. */
export async function sendExtrasOps(ops: ExtrasOp[]) {
  const response = await fetch('/api/default-archive/changes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ops }),
  })
  const body = await response.json().catch(() => null) as { extras?: ArchiveExtras; previousMtime?: number; archiveMtime?: number; error?: string } | null
  if (response.status >= 400 && response.status < 500 && response.status !== 429) throw new RefusedError(body?.error ?? '这项修改没有被接受')
  if (!response.ok || !body?.extras) throw new Error(body?.error ?? `保存失败（${response.status}）`)
  return { extras: normalizeExtras(body.extras), previousMtime: body.previousMtime ?? 0, archiveMtime: body.archiveMtime ?? 0 }
}

/** Saves the names and days of the default archive. */
export async function patchDefaultArchive(change: { profile: Profile }) {
  const response = await fetch('/api/default-archive', {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(change),
  })
  if (!response.ok) throw new Error(`默认档案保存失败（${response.status}）`)
}

export interface DefaultSyncStatus {
  checkedAt?: string
  updatedAt?: string
  result?: { status: 'updated' | 'unchanged' | 'skipped' | 'error'; added: number; total: number; message: string }
  /** changes whenever the archive file is rewritten */
  archiveMtime: number
  /** the share server: this page is open on the other person's side */
  visitor?: boolean
  /** minutes between background syncs, 0 = off */
  autoMinutes: number
  running: boolean
}

/** When the default archive was last checked against WeChat; null where no local server answers. */
export async function fetchDefaultStatus(): Promise<DefaultSyncStatus | null> {
  try {
    const response = await fetch('/api/default-archive/status', { cache: 'no-store' })
    if (!response.ok || !response.headers.get('content-type')?.includes('json')) return null
    return (await response.json()) as DefaultSyncStatus
  } catch {
    return null
  }
}

/** Asks the local server to check WeChat for new messages now (it runs scripts/sync.mjs). */
export async function syncDefaultOnServer() {
  const response = await fetch('/api/default-archive/sync', { method: 'POST' })
  const body = (await response.json()) as { result?: DefaultSyncStatus['result']; status?: DefaultSyncStatus; error?: string }
  if (!body.result) throw new Error(body.error ?? `同步失败（${response.status}）`)
  return { result: body.result, status: body.status ?? null }
}
