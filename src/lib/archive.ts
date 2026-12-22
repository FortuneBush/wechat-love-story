import type { ArchiveExtras, ChatMessage, Milestone, Profile } from '../types'

/** First and last date and the size of an archive, kept in its meta for the archive list. */
export function archiveSpan(messages: ChatMessage[]) {
  return {
    messageCount: messages.length,
    firstDate: messages[0]?.date ?? '',
    lastDate: messages[messages.length - 1]?.date ?? '',
  }
}

/** The archive from the other person's side: their messages become "mine". */
export function swapSpeakers(messages: ChatMessage[]): ChatMessage[] {
  return messages.map((message) => ({ ...message, speaker: message.speaker === 'me' ? 'partner' : 'me' }))
}

export function swapProfile(profile: Profile): Profile {
  return {
    ...profile,
    myName: profile.partnerName,
    partnerName: profile.myName,
    myBirthday: profile.partnerBirthday,
    partnerBirthday: profile.myBirthday,
  }
}

/**
 * A key for a message that survives re-imports and syncs (ids don't): its time and the
 * start of its text. Leaves out the speaker so it is the same from either side.
 */
export function messageKey(message: Pick<ChatMessage, 'ts' | 'content'>) {
  return `${message.ts}|${message.content.slice(0, 24)}`
}

/** Bookmarked messages and day notes, as milestones for the moments timeline. */
export function personalMilestones(messages: ChatMessage[], extras: ArchiveExtras, profile: Profile): Milestone[] {
  const wanted = new Set(extras.bookmarks)
  const milestones: Milestone[] = []
  if (wanted.size) {
    messages.forEach((message) => {
      const key = messageKey(message)
      if (!wanted.has(key)) return
      milestones.push({
        id: `bookmark-${key}`,
        kind: 'bookmark',
        date: message.date,
        title: '收藏的一句话',
        detail: `${message.speaker === 'me' ? profile.myName : profile.partnerName} 在 ${message.time} 说`,
        quote: message.content,
        speaker: message.speaker,
        messageId: message.id,
      })
    })
  }
  extras.wishes?.forEach((wish) => {
    if (!wish.doneOn) return
    const first = messages.find((message) => message.date === wish.doneOn)
    milestones.push({ id: `wish-${wish.id}`, kind: 'wish', date: wish.doneOn, title: `愿望实现了：${wish.text}`, detail: `从愿望清单里划掉的一条`, messageId: first?.id })
  })
  Object.entries(extras.notes).forEach(([date, note]) => {
    if (!note.trim()) return
    const first = messages.find((message) => message.date === date)
    milestones.push({ id: `note-${date}`, kind: 'note', date, title: '那天的备注', detail: note, messageId: first?.id })
  })
  return milestones
}

/**
 * The fresh extraction wins for the time it covers; whatever the current archive has outside
 * it stays. `added` counts messages newer than anything the archive had before.
 */
export function mergeLatest(current: ChatMessage[], fresh: ChatMessage[]) {
  if (!fresh.length) return { messages: current, added: 0, rewritten: false }
  const firstFresh = fresh[0].ts
  const lastFresh = fresh[fresh.length - 1].ts
  const before = current.filter((message) => message.ts < firstFresh)
  const after = current.filter((message) => message.ts > lastFresh)
  const lastKnown = current.length ? current[current.length - 1].ts : Number.NEGATIVE_INFINITY
  const messages = [...before, ...fresh, ...after].map((message, index) => ({
    ...message,
    id: `import-${String(index).padStart(6, '0')}`,
  }))
  // a newer extractor may describe the same messages differently (e.g. the source of a share)
  const rewritten = messages.length === current.length && messages.some((message, index) => message.content !== current[index].content || message.type !== current[index].type)
  return { messages, added: fresh.filter((message) => message.ts > lastKnown).length, rewritten }
}
