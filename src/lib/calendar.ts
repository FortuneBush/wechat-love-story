import type { ChatMessage, Profile } from '../types'
import { addDays, dateAtNoon } from './time'

/**
 * Festivals, birthdays and "on this day". Lunar dates come from the browser's built-in
 * Chinese calendar (Intl), so there is no table to keep up to date.
 */

let lunarFormat: Intl.DateTimeFormat | null | undefined

function lunarOf(date: string): { month: number; leap: boolean; day: number } | null {
  if (lunarFormat === undefined) {
    try {
      lunarFormat = new Intl.DateTimeFormat('zh-CN-u-ca-chinese', { month: 'numeric', day: 'numeric' })
    } catch {
      lunarFormat = null
    }
  }
  if (!lunarFormat) return null
  const parts = lunarFormat.formatToParts(dateAtNoon(date))
  const month = parts.find((part) => part.type === 'month')?.value ?? ''
  const day = parts.find((part) => part.type === 'day')?.value ?? ''
  const monthNumber = Number(month.replace(/\D/g, ''))
  if (!monthNumber || !Number(day)) return null
  return { month: monthNumber, leap: month.includes('闰'), day: Number(day) }
}

/** The first date between `from` and `to` that is the given lunar month and day. */
function findLunar(from: string, to: string, month: number, day: number) {
  for (let date = from; date <= to; date = addDays(date, 1)) {
    const lunar = lunarOf(date)
    if (lunar && !lunar.leap && lunar.month === month && lunar.day === day) return date
  }
  return ''
}

export interface Festival {
  key: string
  label: string
  date: string
}

const festivalCache = new Map<number, Festival[]>()

/** The festivals of one calendar year, in date order. */
export function festivalsOf(year: number): Festival[] {
  const cached = festivalCache.get(year)
  if (cached) return cached
  const springFestival = findLunar(`${year}-01-15`, `${year}-02-25`, 1, 1)
  const list: Festival[] = [
    { key: 'newyear', label: '元旦', date: `${year}-01-01` },
    springFestival ? { key: 'eve', label: '除夕', date: addDays(springFestival, -1) } : null,
    springFestival ? { key: 'spring', label: '春节', date: springFestival } : null,
    { key: 'valentine', label: '情人节', date: `${year}-02-14` },
    { key: '520', label: '520', date: `${year}-05-20` },
    { key: 'qixi', label: '七夕', date: findLunar(`${year}-07-25`, `${year}-08-31`, 7, 7) },
    { key: 'midautumn', label: '中秋', date: findLunar(`${year}-09-05`, `${year}-10-10`, 8, 15) },
    { key: 'xmaseve', label: '平安夜', date: `${year}-12-24` },
    { key: 'nye', label: '跨年夜', date: `${year}-12-31` },
  ].filter((item): item is Festival => Boolean(item?.date))
  list.sort((a, b) => a.date.localeCompare(b.date))
  festivalCache.set(year, list)
  return list
}

export interface DayCount {
  date: string
  count: number
  /** the first message of the day, to jump to */
  messageId?: string
}

function countsByDate(messages: ChatMessage[]) {
  const counts = new Map<string, DayCount>()
  messages.forEach((message) => {
    const entry = counts.get(message.date)
    if (entry) entry.count += 1
    else counts.set(message.date, { date: message.date, count: 1, messageId: message.id })
  })
  return counts
}

export interface FestivalRow {
  key: string
  label: string
  /** one cell per year of the archive, oldest first */
  cells: Array<DayCount & { year: number }>
}

/** How much you talked on each festival and birthday, year by year. */
export function buildFestivalTable(messages: ChatMessage[], profile: Profile): { years: number[]; rows: FestivalRow[] } {
  if (!messages.length) return { years: [], rows: [] }
  const first = messages[0].date
  const last = messages[messages.length - 1].date
  const years: number[] = []
  for (let year = Number(first.slice(0, 4)); year <= Number(last.slice(0, 4)); year += 1) years.push(year)
  const counts = countsByDate(messages)
  const rows = new Map<string, FestivalRow>()
  const add = (key: string, label: string, year: number, date: string) => {
    const row = rows.get(key) ?? { key, label, cells: [] }
    const count = counts.get(date)
    row.cells.push({ year, date, count: count?.count ?? 0, messageId: count?.messageId })
    rows.set(key, row)
  }
  const birthdays: Array<[string, string, string | undefined]> = [
    ['birthday-me', `${profile.myName}的生日`, profile.myBirthday],
    ['birthday-partner', `${profile.partnerName}的生日`, profile.partnerBirthday],
  ]
  years.forEach((year) => {
    festivalsOf(year).forEach((festival) => add(festival.key, festival.label, year, festival.date))
    birthdays.forEach(([key, label, monthDay]) => {
      if (monthDay) add(key, label, year, birthdayIn(year, monthDay))
    })
  })
  // only dates inside the archive count; drop rows that never happened in it
  const inside = (date: string) => date >= first && date <= last
  return {
    years,
    rows: [...rows.values()]
      .map((row) => ({ ...row, cells: row.cells.map((cell) => (inside(cell.date) ? cell : { ...cell, count: -1 })) }))
      .filter((row) => row.cells.some((cell) => cell.count >= 0)),
  }
}

/** A MM-DD birthday in a given year; 02-29 falls on 02-28 in common years. */
export function birthdayIn(year: number, monthDay: string) {
  const [month, day] = monthDay.split('-').map(Number)
  const lastDay = new Date(year, month, 0).getDate()
  return `${year}-${String(month).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`
}

export interface OnThisDay {
  year: number
  date: string
  count: number
  /** a few things said that day, to remember it by */
  quotes: ChatMessage[]
}

/** The same day in earlier years, newest first. */
export function buildOnThisDay(messages: ChatMessage[], today: string): OnThisDay[] {
  const monthDay = today.slice(5)
  const thisYear = Number(today.slice(0, 4))
  const byDate = new Map<string, ChatMessage[]>()
  messages.forEach((message) => {
    if (message.date.slice(5) !== monthDay || Number(message.date.slice(0, 4)) >= thisYear) return
    byDate.set(message.date, [...(byDate.get(message.date) ?? []), message])
  })
  return [...byDate.entries()]
    .sort((a, b) => b[0].localeCompare(a[0]))
    .map(([date, items]) => {
      // prefer real sentences over "嗯" and stickers
      const texts = items.filter((message) => message.type === 'text' && [...message.content].length >= 4)
      const step = Math.max(1, Math.floor(texts.length / 3))
      const quotes = texts.filter((_, index) => index % step === 0).slice(0, 3)
      return { year: Number(date.slice(0, 4)), date, count: items.length, quotes: quotes.length ? quotes : items.slice(0, 2) }
    })
}

/** The next birthdays after today, for the countdown. */
export function nextBirthdays(profile: Profile, today: string) {
  const year = Number(today.slice(0, 4))
  const list: Array<{ title: string; date: string }> = []
  const entries: Array<[string, string | undefined]> = [[`${profile.myName}的生日`, profile.myBirthday], [`${profile.partnerName}的生日`, profile.partnerBirthday]]
  entries.forEach(([title, monthDay]) => {
    if (!monthDay) return
    const thisYear = birthdayIn(year, monthDay)
    list.push({ title, date: thisYear >= today ? thisYear : birthdayIn(year + 1, monthDay) })
  })
  return list
}
