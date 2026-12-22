import { useCallback, useEffect, useRef, useState } from 'react'
import type { ArchiveComment, ArchiveExtras, ChatMessage, Speaker, Wish } from '../types'

/**
 * "What happened since you were last here". The page remembers, in this browser, what the
 * archive looked like when the overview was last on screen, and compares.
 */

interface Seen {
  at: string
  /** time of the newest message */
  lastTs: number
  /** wishes, comments, and `done:<wish>` */
  ids: string[]
  notes: Record<string, string>
}

interface Stored {
  /** what this visit is compared against */
  baseline: Seen
  /** what has been on screen */
  latest: Seen
  activeAt: number
}

export interface News {
  since: string
  /** newest messages, and the first of them to read on from */
  messages: { total: number; me: number; partner: number; first: ChatMessage } | null
  wishes: Wish[]
  done: Wish[]
  comments: ArchiveComment[]
  notes: Array<{ date: string; text: string; by: Speaker }>
}

/** Coming back within this time is the same visit: a reload doesn't wipe the news. */
const SAME_VISIT_MS = 30 * 60_000

function capture(messages: ChatMessage[], extras: ArchiveExtras): Seen {
  return {
    at: new Date().toISOString(),
    lastTs: messages[messages.length - 1]?.ts ?? 0,
    ids: [
      ...extras.wishes.map((wish) => wish.id),
      ...extras.wishes.filter((wish) => wish.doneOn).map((wish) => `done:${wish.id}`),
      ...extras.comments.map((comment) => comment.id),
    ],
    notes: extras.notes,
  }
}

/** Everything new, but of what people add only what the *other* one did. */
export function diffNews(baseline: Seen, messages: ChatMessage[], extras: ArchiveExtras, self: Speaker): News | null {
  const known = new Set(baseline.ids)
  const theirs = (by: Speaker | undefined) => (by ?? 'me') !== self
  let start = messages.length
  while (start > 0 && messages[start - 1].ts > baseline.lastTs) start -= 1
  const fresh = messages.slice(start)
  const me = fresh.filter((message) => message.speaker === 'me').length
  const news: News = {
    since: baseline.at,
    messages: fresh.length ? { total: fresh.length, me, partner: fresh.length - me, first: fresh[0] } : null,
    wishes: extras.wishes.filter((wish) => !known.has(wish.id) && theirs(wish.by)),
    done: extras.wishes.filter((wish) => wish.doneOn && known.has(wish.id) && !known.has(`done:${wish.id}`) && theirs(wish.doneBy)),
    comments: extras.comments.filter((comment) => !known.has(comment.id) && theirs(comment.by)),
    notes: Object.entries(extras.notes)
      .filter(([date, text]) => baseline.notes[date] !== text && theirs(extras.noteBy[date]))
      .map(([date, text]) => ({ date, text, by: extras.noteBy[date] ?? 'me' })),
  }
  return news.messages || news.wishes.length || news.done.length || news.comments.length || news.notes.length ? news : null
}

function read(key: string): Stored | null {
  try {
    const stored = JSON.parse(localStorage.getItem(key) ?? 'null') as Stored | null
    return stored?.baseline?.ids && stored.latest?.ids ? stored : null
  } catch {
    return null
  }
}

function write(key: string, stored: Stored) {
  try {
    localStorage.setItem(key, JSON.stringify(stored))
  } catch {
    /* storage may be full or disabled: there just won't be any news next time */
  }
}

/**
 * The news to show for an archive, or null. `showing` is whether the overview is on screen —
 * only then does what's in the archive count as seen.
 */
export function useNews(archiveId: string, messages: ChatMessage[], extras: ArchiveExtras, self: Speaker, showing: boolean) {
  const key = `vca.seen.${archiveId}`
  const [baseline, setBaseline] = useState<{ key: string; seen: Seen } | null>(null)
  const data = useRef({ messages, extras })
  data.current = { messages, extras }

  const look = useCallback(() => {
    const now = Date.now()
    const stored = read(key)
    const latest = capture(data.current.messages, data.current.extras)
    // the first visit has nothing to compare with
    const from = !stored ? latest : now - stored.activeAt > SAME_VISIT_MS ? stored.latest : stored.baseline
    setBaseline((current) => (current?.key === key && current.seen.at === from.at ? current : { key, seen: from }))
    write(key, { baseline: from, latest, activeAt: now })
  }, [key])

  const usable = showing && Boolean(archiveId) && archiveId !== 'demo' && archiveId !== 'snapshot' && messages.length > 0
  useEffect(() => {
    if (!usable) return
    if (document.visibilityState === 'visible') look()
    // leaving stamps the time; coming back after a while starts a new visit
    document.addEventListener('visibilitychange', look)
    return () => document.removeEventListener('visibilitychange', look)
  }, [usable, look, messages, extras])

  const dismiss = useCallback(() => {
    const latest = capture(data.current.messages, data.current.extras)
    setBaseline({ key, seen: latest })
    write(key, { baseline: latest, latest, activeAt: Date.now() })
  }, [key])

  const news = usable && baseline?.key === key ? diffNews(baseline.seen, messages, extras, self) : null
  return { news, dismiss }
}
