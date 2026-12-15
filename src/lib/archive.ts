import type { ChatMessage, Profile } from '../types'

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
