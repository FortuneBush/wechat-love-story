import type { ChatMessage } from '../types'
import { getMetricSettings } from './analytics'
import { parseCall, parseClipSeconds } from './media'
import { weekStart } from './time'

/**
 * How the relationship changes over time, and how much time two people actually spend
 * on each other ("companion time"): typing, voice messages and calls together.
 */

/**
 * Time spent typing to each other is counted in whole minutes: every clock minute in which
 * at least one message was sent counts as one minute. It needs no arbitrary "still chatting"
 * threshold, and a gap-based estimate swings from 150 to 400 hours depending on that threshold.
 */
const CHAT_MINUTE_SECONDS = 60

/** Counted as "sweet words" in the trend charts (same set as the language page's metric). */
export const SWEET_PATTERN = /想你|爱你|喜欢你|抱抱/

export interface TrendPeriod {
  key: string
  label: string
  /** first and last date that had messages */
  start: string
  end: string
  messages: number
  mine: number
  partner: number
  activeDays: number
  perActiveDay: number
  sweetMine: number
  sweetPartner: number
  /** median reply time in seconds, 0 when there were too few replies */
  replyMine: number
  replyPartner: number
  startsMine: number
  startsPartner: number
  /** share of conversations I opened, 0–100; null without conversations */
  myStartShare: number | null
  lateNight: number
  images: number
  calls: number
  chatSeconds: number
  voiceCallSeconds: number
  videoCallSeconds: number
  voiceMessageSeconds: number
  companionSeconds: number
  /** the same, in hours, for charts */
  chatHours: number
  voiceCallHours: number
  videoCallHours: number
  voiceMessageHours: number
}

export interface Companion {
  chatSeconds: number
  voiceCallSeconds: number
  videoCallSeconds: number
  voiceMessageSeconds: number
  callSeconds: number
  totalSeconds: number
  /** per day that had any chat */
  perActiveDaySeconds: number
  /** call time per week, counted from the first call to the end of the range */
  callSecondsPerWeek: number
  connectedCalls: number
  /** whether calls / voice messages carry lengths at all */
  hasDurations: boolean
}

export interface Trends {
  unit: 'week' | 'month'
  periods: TrendPeriod[]
  companion: Companion
}

function median(values: number[]) {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

const hours = (seconds: number) => Math.round((seconds / 3600) * 10) / 10

export function buildTrends(messages: ChatMessage[], spanDays: number): Trends {
  const unit: 'week' | 'month' = spanDays <= 92 ? 'week' : 'month'
  type Draft = TrendPeriod & { days: Set<string>; repliesMine: number[]; repliesPartner: number[] }
  const drafts = new Map<string, Draft>()
  const draftFor = (date: string) => {
    const key = unit === 'week' ? weekStart(date) : date.slice(0, 7)
    let draft = drafts.get(key)
    if (!draft) {
      draft = {
        key,
        label: unit === 'week' ? `${key.slice(5, 7)}/${key.slice(8)} 周` : `${key.slice(2, 4)}年${Number(key.slice(5, 7))}月`,
        start: date,
        end: date,
        messages: 0, mine: 0, partner: 0, activeDays: 0, perActiveDay: 0,
        sweetMine: 0, sweetPartner: 0, replyMine: 0, replyPartner: 0,
        startsMine: 0, startsPartner: 0, myStartShare: null,
        lateNight: 0, images: 0, calls: 0,
        chatSeconds: 0, voiceCallSeconds: 0, videoCallSeconds: 0, voiceMessageSeconds: 0, companionSeconds: 0,
        chatHours: 0, voiceCallHours: 0, videoCallHours: 0, voiceMessageHours: 0,
        days: new Set(), repliesMine: [], repliesPartner: [],
      }
      drafts.set(key, draft)
    }
    return draft
  }

  const allDays = new Set<string>()
  let connectedCalls = 0
  let timedClips = 0
  let lastMinute = ''
  let firstCallTs = 0

  messages.forEach((message, index) => {
    const draft = draftFor(message.date)
    const mine = message.speaker === 'me'
    draft.messages += 1
    draft[mine ? 'mine' : 'partner'] += 1
    draft.days.add(message.date)
    draft.end = message.date
    allDays.add(message.date)
    if (Number(message.time.slice(0, 2)) < getMetricSettings().lateNightEndHour) draft.lateNight += 1

    const previous = messages[index - 1]
    const gapSeconds = previous ? (message.ts - previous.ts) / 1000 : Infinity
    if (gapSeconds >= getMetricSettings().sessionGapMinutes * 60) {
      draft[mine ? 'startsMine' : 'startsPartner'] += 1
    } else if (previous && previous.speaker !== message.speaker) {
      ;(mine ? draft.repliesMine : draft.repliesPartner).push(gapSeconds)
    }
    // messages are in time order, so a new (date, minute) pair is a minute not counted yet
    const minute = `${message.date} ${message.time}`
    if (minute !== lastMinute) {
      lastMinute = minute
      draft.chatSeconds += CHAT_MINUTE_SECONDS
    }

    if (message.type === 'text') {
      if (SWEET_PATTERN.test(message.content)) draft[mine ? 'sweetMine' : 'sweetPartner'] += 1
    } else if (message.type === 'call') {
      const call = parseCall(message.content)
      draft.calls += 1
      if (call.status === 'connected') {
        firstCallTs ||= message.ts
        connectedCalls += 1
        if (call.seconds > 0) timedClips += 1
        draft[call.kind === 'video' ? 'videoCallSeconds' : 'voiceCallSeconds'] += call.seconds
      }
    } else if (message.type === 'voice') {
      const seconds = parseClipSeconds(message.content)
      if (seconds > 0) timedClips += 1
      draft.voiceMessageSeconds += seconds
    } else if (message.type === 'image') {
      draft.images += 1
    }
  })

  const periods: TrendPeriod[] = [...drafts.values()]
    .sort((a, b) => a.key.localeCompare(b.key))
    .map(({ days, repliesMine, repliesPartner, ...period }) => {
      const starts = period.startsMine + period.startsPartner
      return {
        ...period,
        activeDays: days.size,
        perActiveDay: days.size ? Math.round(period.messages / days.size) : 0,
        replyMine: repliesMine.length >= 5 ? Math.round(median(repliesMine)) : 0,
        replyPartner: repliesPartner.length >= 5 ? Math.round(median(repliesPartner)) : 0,
        myStartShare: starts >= 3 ? Math.round((period.startsMine / starts) * 100) : null,
        companionSeconds: period.chatSeconds + period.voiceCallSeconds + period.videoCallSeconds + period.voiceMessageSeconds,
        chatHours: hours(period.chatSeconds),
        voiceCallHours: hours(period.voiceCallSeconds),
        videoCallHours: hours(period.videoCallSeconds),
        voiceMessageHours: hours(period.voiceMessageSeconds),
      }
    })

  const sum = (pick: (period: TrendPeriod) => number) => periods.reduce((total, period) => total + pick(period), 0)
  const chatSeconds = sum((period) => period.chatSeconds)
  const voiceCallSeconds = sum((period) => period.voiceCallSeconds)
  const videoCallSeconds = sum((period) => period.videoCallSeconds)
  const voiceMessageSeconds = sum((period) => period.voiceMessageSeconds)
  const callSeconds = voiceCallSeconds + videoCallSeconds
  const totalSeconds = chatSeconds + callSeconds + voiceMessageSeconds
  const lastTs = messages[messages.length - 1]?.ts ?? 0
  const callWeeks = firstCallTs ? Math.max(1, (lastTs - firstCallTs) / (7 * 86_400_000)) : 0

  return {
    unit,
    periods,
    companion: {
      chatSeconds,
      voiceCallSeconds,
      videoCallSeconds,
      voiceMessageSeconds,
      callSeconds,
      totalSeconds,
      perActiveDaySeconds: allDays.size ? totalSeconds / allDays.size : 0,
      callSecondsPerWeek: callWeeks ? callSeconds / callWeeks : 0,
      connectedCalls,
      hasDurations: timedClips > 0,
    },
  }
}
