export const DAY_MS = 86_400_000

export function pad(value: number) {
  return String(value).padStart(2, '0')
}

export function toDateString(date: Date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

export function toTimeString(date: Date) {
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`
}

/** Parses YYYY-MM-DD as a local date at noon (DST safe for day arithmetic). */
export function dateAtNoon(date: string) {
  return new Date(`${date}T12:00:00`)
}

export function addDays(date: string, days: number) {
  const value = dateAtNoon(date)
  value.setDate(value.getDate() + days)
  return toDateString(value)
}

/** The same calendar date `years` later; 02-29 falls back to 02-28 in common years. */
export function addYears(date: string, years: number) {
  const year = Number(date.slice(0, 4)) + years
  const month = Number(date.slice(5, 7))
  const lastDay = new Date(year, month, 0).getDate()
  return `${year}-${date.slice(5, 7)}-${pad(Math.min(Number(date.slice(8, 10)), lastDay))}`
}

export function daysBetween(start: string, end: string) {
  return Math.round((dateAtNoon(end).valueOf() - dateAtNoon(start).valueOf()) / DAY_MS)
}

export function weekdayIndex(date: string) {
  return dateAtNoon(date).getDay()
}

const weekdayNames = ['日', '一', '二', '三', '四', '五', '六']

export function weekdayLabel(date: string) {
  return `周${weekdayNames[weekdayIndex(date)]}`
}

/** Monday-based week start for a given date. */
export function weekStart(date: string) {
  const offset = (weekdayIndex(date) + 6) % 7
  return addDays(date, -offset)
}

/**
 * Parses many timestamp shapes into a local Date:
 * - "2024-03-01 08:12:33", "2024/3/1 8:12", "2024-03-01T08:12:33"
 * - ISO strings with zone ("...Z", "+08:00")
 * - unix seconds (10 digits) or milliseconds (13 digits)
 */
export function parseDateTime(value: unknown): Date | null {
  if (value instanceof Date) return Number.isNaN(value.valueOf()) ? null : value
  if (typeof value === 'number' && Number.isFinite(value)) return fromEpoch(value)
  const raw = String(value ?? '').trim()
  if (!raw) return null
  if (/^\d{10}(\.\d+)?$/.test(raw) || /^\d{13}$/.test(raw)) return fromEpoch(Number(raw))

  const local = raw.match(
    /^(\d{4})[./-](\d{1,2})[./-](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/,
  )
  if (local) {
    const [, y, m, d, hh = '0', mm = '0', ss = '0'] = local
    const date = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), Number(ss))
    return Number.isNaN(date.valueOf()) ? null : date
  }

  if (/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(raw)) {
    const date = new Date(raw)
    return Number.isNaN(date.valueOf()) ? null : date
  }
  return null
}

function fromEpoch(value: number) {
  const ms = value < 1e11 ? value * 1000 : value
  const date = new Date(ms)
  return Number.isNaN(date.valueOf()) ? null : date
}

export function combineDateTime(date: string, time: string) {
  return parseDateTime(`${date} ${time}`)
}
