import type { ChatMessage, PerSpeaker, Speaker } from '../types'
import { addDays } from './time'

/**
 * Evenings and mornings, as far as a chat can tell. A "night" runs from 18:00 to 05:00 and
 * belongs to the date it began on; a "morning" from 05:00 to noon. Nobody's sleep is recorded
 * here — only when the last message of the night and the first one of the morning were sent.
 */

/** Minutes after 18:00: 0 = 18:00, 360 = midnight, 660 = 05:00. */
export type NightMinute = number

const GOODNIGHT = /晚安|安安|good ?night|好梦|早点睡|快睡|(?:我|俺|先|要|去|该|得|准备).{0,3}睡/i
/** Talk about sleep that isn't a goodbye: questions, the past, somebody else. */
const NOT_GOODNIGHT = /没睡|不睡|睡不着|不想睡|睡了[吗嘛没好一\d将快]|睡着了|睡醒|又睡|睡过|睡得|睡[吧]?[?？]|刚才|昨|早上|中午|下午|上午|估计|可能|他|她|老师|室友|晚安[?？吗]/
/** A goodnight is close to the end of the chat; "我要睡了" three hours earlier didn't count. */
const GOODBYE_MINUTES = 60

export interface Night {
  date: string
  last: ChatMessage
  lastMinute: NightMinute
  /** each one's own last message of that night */
  lastBy: PerSpeaker<NightMinute | null>
  /** the first goodnight of the night */
  goodnight: ChatMessage | null
}

export interface SleepAnalytics {
  nights: Night[]
  /** typical (median) end of the chat, and of each one's side of it */
  typicalEnd: NightMinute | null
  typicalEndBy: PerSpeaker<NightMinute | null>
  /** who wrote the very last message */
  lastWord: PerSpeaker<number>
  /** nights with a goodnight, and who said it first */
  goodnights: number
  goodnightFirst: PerSpeaker<number>
  /** most nights in a row with a goodnight */
  goodnightStreak: { nights: number; start: string; end: string }
  /** how many nights ended in each half hour from 18:00 */
  endings: Array<{ label: string; minute: NightMinute; count: number }>
  months: Array<{ month: string; label: string; end: NightMinute; nights: number }>
  latest: Night[]
  /** typical first message of the morning, and who writes first */
  typicalStart: PerSpeaker<number | null>
  firstWord: PerSpeaker<number>
  mornings: number
}

function median(values: number[]) {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2)
}

/** 390 → "00:30" */
export function nightClock(minute: NightMinute) {
  const total = (18 * 60 + Math.round(minute)) % 1440
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

export function dayClock(minute: number) {
  return `${String(Math.floor(minute / 60)).padStart(2, '0')}:${String(Math.round(minute) % 60).padStart(2, '0')}`
}

export function isGoodnight(text: string) {
  return GOODNIGHT.test(text) && !NOT_GOODNIGHT.test(text)
}

const zero = (): PerSpeaker<number> => ({ me: 0, partner: 0 })

export function buildSleep(messages: ChatMessage[]): SleepAnalytics {
  const byNight = new Map<string, Night>()
  const goodbyes = new Map<string, ChatMessage[]>()
  const byMorning = new Map<string, { first: Speaker; minute: PerSpeaker<number | null> }>()
  messages.forEach((message) => {
    // the clock time and calendar day of the message itself, whatever "day" the page counts by
    const at = new Date(message.ts)
    const minute = at.getHours() * 60 + at.getMinutes()
    const date = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`
    const { speaker } = message
    if (minute >= 18 * 60 || minute < 5 * 60) {
      const key = minute < 5 * 60 ? addDays(date, -1) : date
      const nightMinute = minute < 5 * 60 ? minute + 360 : minute - 1080
      const night = byNight.get(key) ?? { date: key, last: message, lastMinute: nightMinute, lastBy: { me: null, partner: null }, goodnight: null }
      night.last = message
      night.lastMinute = nightMinute
      night.lastBy[speaker] = nightMinute
      byNight.set(key, night)
      // "晚安" before nine is about somebody else's evening
      if (nightMinute >= 180 && message.type === 'text' && isGoodnight(message.content)) goodbyes.set(key, [...(goodbyes.get(key) ?? []), message])
    } else if (minute < 12 * 60) {
      const morning = byMorning.get(date) ?? { first: speaker, minute: { me: null, partner: null } }
      morning.minute[speaker] ??= minute
      byMorning.set(date, morning)
    }
  })

  const nights = [...byNight.values()]
  nights.forEach((night) => {
    night.goodnight = goodbyes.get(night.date)?.find((message) => night.last.ts - message.ts <= GOODBYE_MINUTES * 60_000) ?? null
  })
  const lastWord = zero()
  const goodnightFirst = zero()
  const endings = Array.from({ length: 22 }, (_, index) => ({ label: nightClock(index * 30), minute: index * 30, count: 0 }))
  const months = new Map<string, number[]>()
  const streak = { nights: 0, start: '', end: '' }
  let run = { nights: 0, start: '', end: '' }
  nights.forEach((night) => {
    lastWord[night.last.speaker] += 1
    endings[Math.min(21, Math.floor(night.lastMinute / 30))].count += 1
    const month = night.date.slice(0, 7)
    months.set(month, [...(months.get(month) ?? []), night.lastMinute])
    if (!night.goodnight) return
    goodnightFirst[night.goodnight.speaker] += 1
    run = run.end && addDays(run.end, 1) === night.date ? { ...run, nights: run.nights + 1, end: night.date } : { nights: 1, start: night.date, end: night.date }
    if (run.nights > streak.nights) Object.assign(streak, run)
  })
  const mornings = [...byMorning.values()]
  const firstWord = zero()
  mornings.forEach((morning) => { firstWord[morning.first] += 1 })
  const typical = (speaker: Speaker) => median(nights.map((night) => night.lastBy[speaker]).filter((value): value is number => value !== null))
  const start = (speaker: Speaker) => median(mornings.map((morning) => morning.minute[speaker]).filter((value): value is number => value !== null))

  return {
    nights,
    typicalEnd: median(nights.map((night) => night.lastMinute)),
    typicalEndBy: { me: typical('me'), partner: typical('partner') },
    lastWord,
    goodnights: goodnightFirst.me + goodnightFirst.partner,
    goodnightFirst,
    goodnightStreak: streak,
    endings,
    // a couple of nights say nothing about a month
    months: [...months.entries()].filter(([, ends]) => ends.length >= 4).map(([month, ends]) => ({ month, label: `${month.slice(2, 4)}年${Number(month.slice(5))}月`, end: median(ends) ?? 0, nights: ends.length })),
    latest: [...nights].sort((a, b) => b.lastMinute - a.lastMinute || b.date.localeCompare(a.date)).slice(0, 5),
    typicalStart: { me: start('me'), partner: start('partner') },
    firstWord,
    mornings: mornings.length,
  }
}
