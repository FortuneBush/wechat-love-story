import type {
  ChatAnalytics,
  ChatMessage,
  DailyStat,
  Dictionary,
  HourlyStat,
  KeywordStat,
  LanguageAnalytics,
  MessageType,
  MetricSettings,
  Milestone,
  PerSpeaker,
  PhraseStat,
  Profile,
  ReplyBucket,
  SessionInfo,
  Speaker,
  TrendPoint,
} from '../types'
import { formatDuration, parseCall } from './media'
import { monthlyTopics, type MonthWords } from './topics'
import { addDays, addYears, daysBetween, pad, weekdayIndex, weekStart } from './time'

/* -------------------------------- metrics -------------------------------- */

export const DEFAULT_METRICS: MetricSettings = { dayStartHour: 4, sessionGapMinutes: 180, lateNightEndHour: 5 }

// How a few numbers are counted. Set by the app from the user's settings before computing;
// kept here rather than threaded through every function and page.
let metrics: MetricSettings = DEFAULT_METRICS

export function setMetricSettings(next: MetricSettings) {
  metrics = next
}

export function getMetricSettings() {
  return metrics
}

/** "3 小时" / "90 分钟": the silence that opens a new conversation, for labels. */
export function gapLabel(minutes = metrics.sessionGapMinutes) {
  return minutes % 60 ? `${minutes} 分钟` : `${minutes / 60} 小时`
}

/** "0–5 点": the late-night window, for labels. */
export function lateNightLabel() {
  return `0–${metrics.lateNightEndHour} 点`
}

/**
 * Moves messages sent before `hour` to the previous day, so a chat that runs past midnight
 * stays on the evening it began. Time of day is untouched.
 */
export function applyDayStart(messages: ChatMessage[], hour: number): ChatMessage[] {
  if (!hour) return messages
  const shifted = new Map<string, string>()
  return messages.map((message) => {
    if (Number(message.time.slice(0, 2)) >= hour) return message
    let date = shifted.get(message.date)
    if (!date) {
      date = addDays(message.date, -1)
      shifted.set(message.date, date)
    }
    return { ...message, date }
  })
}

type FixedRange = '7' | '30' | '90' | '365' | 'all' | 'custom'
/** A fixed choice, or a calendar year written as `y2025`. */
export type RangeOption = FixedRange | `y${number}`
export type Granularity = 'day' | 'week' | 'month'

export const rangeLabels: Record<FixedRange, string> = {
  '7': '最近 7 天',
  '30': '最近 30 天',
  '90': '最近 90 天',
  '365': '最近一年',
  all: '完整档案',
  custom: '自定义',
}

const MESSAGE_TYPES: MessageType[] = ['text', 'sticker', 'image', 'voice', 'video', 'call', 'link', 'system']

const zero = (): PerSpeaker<number> => ({ me: 0, partner: 0 })

export function sortMessages(messages: ChatMessage[]) {
  return [...messages].sort((a, b) => a.ts - b.ts)
}

/* --------------------------------- ranges -------------------------------- */

/** The calendar year a range option stands for, or null for the other choices. */
export function rangeYear(range: RangeOption): number | null {
  return /^y\d{4}$/.test(range) ? Number(range.slice(1)) : null
}

/** Every calendar year the archive has messages in, newest first. */
export function archiveYears(messages: ChatMessage[]): number[] {
  if (!messages.length) return []
  const first = Number(messages[0].date.slice(0, 4))
  const last = Number(messages[messages.length - 1].date.slice(0, 4))
  return Array.from({ length: last - first + 1 }, (_, index) => last - index)
}

export interface RangeWindow {
  start: string
  end: string
}

export function resolveRange(
  messages: ChatMessage[],
  range: RangeOption,
  custom: RangeWindow,
): RangeWindow | null {
  if (!messages.length) return null
  const first = messages[0].date
  const last = messages[messages.length - 1].date
  if (range === 'all') return { start: first, end: last }
  const year = rangeYear(range)
  if (year) {
    // only the part of the year the archive covers, so per-day averages aren't diluted
    const start = `${year}-01-01` < first ? first : `${year}-01-01`
    const end = `${year}-12-31` > last ? last : `${year}-12-31`
    return start <= end ? { start, end } : { start: first, end: last }
  }
  if (range === 'custom') {
    const start = custom.start || first
    const end = custom.end || last
    return start <= end ? { start, end } : { start: end, end: start }
  }
  return { start: addDays(last, -Number(range) + 1), end: last }
}

export function filterByWindow(messages: ChatMessage[], window: RangeWindow | null) {
  if (!window) return []
  return messages.filter((message) => message.date >= window.start && message.date <= window.end)
}

/**
 * The window to compare against: for a calendar year the same dates a year earlier
 * (so a year still in progress is compared with the same stretch of last year),
 * otherwise the equally long window right before.
 */
export function previousWindow(window: RangeWindow | null, range?: RangeOption): RangeWindow | null {
  if (!window) return null
  if (range && rangeYear(range)) return { start: addYears(window.start, -1), end: addYears(window.end, -1) }
  const length = daysBetween(window.start, window.end) + 1
  return { start: addDays(window.start, -length), end: addDays(window.start, -1) }
}

/* -------------------------------- overview ------------------------------- */

function buildDaily(messages: ChatMessage[], start: string, end: string) {
  const byDate = new Map<string, DailyStat>()
  for (let date = start; date <= end; date = addDays(date, 1)) {
    byDate.set(date, { key: date, date, label: `${date.slice(5, 7)}/${date.slice(8)}`, mine: 0, partner: 0, total: 0 })
    if (byDate.size > 4000) break
  }
  messages.forEach((message) => {
    const stat = byDate.get(message.date)
    if (!stat) return
    stat[message.speaker === 'me' ? 'mine' : 'partner'] += 1
    stat.total += 1
  })
  return [...byDate.values()]
}

export function aggregateTrend(daily: DailyStat[], granularity: Granularity): TrendPoint[] {
  if (granularity === 'day') return daily
  const buckets = new Map<string, TrendPoint>()
  daily.forEach((day) => {
    const key = granularity === 'week' ? weekStart(day.date) : day.date.slice(0, 7)
    const label = granularity === 'week'
      ? `${key.slice(5, 7)}/${key.slice(8)}`
      : `${key.slice(2, 4)}年${Number(key.slice(5, 7))}月`
    const bucket = buckets.get(key) ?? { key, label, mine: 0, partner: 0, total: 0 }
    bucket.mine += day.mine
    bucket.partner += day.partner
    bucket.total += day.total
    buckets.set(key, bucket)
  })
  return [...buckets.values()]
}

export function suggestGranularity(days: number): Granularity {
  if (days <= 92) return 'day'
  if (days <= 400) return 'week'
  return 'month'
}

function median(values: number[]) {
  if (!values.length) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

const replyBucketDefs: Array<{ label: string; max: number }> = [
  { label: '1 分钟内', max: 1 },
  { label: '1–5 分钟', max: 5 },
  { label: '5–30 分钟', max: 30 },
  { label: '30 分钟以上', max: Infinity },
]

export function buildAnalytics(messages: ChatMessage[], window: RangeWindow | null): ChatAnalytics {
  const sorted = messages
  const totalMessages = sorted.length
  const start = window?.start ?? sorted[0]?.date ?? ''
  const end = window?.end ?? sorted[sorted.length - 1]?.date ?? ''
  const daily = start ? buildDaily(sorted, start, end) : []
  const activeDaily = daily.filter((day) => day.total > 0)

  const hourlyAll: HourlyStat[] = Array.from({ length: 24 }, (_, hour) => ({
    hour,
    label: `${pad(hour)}:00`,
    total: 0,
    mine: 0,
    partner: 0,
  }))
  const weekHour = Array.from({ length: 7 }, () => Array<number>(24).fill(0))
  const weekdayNames = ['周一', '周二', '周三', '周四', '周五', '周六', '周日']
  const weekday = weekdayNames.map((label) => ({ label, mine: 0, partner: 0, total: 0 }))
  const types = Object.fromEntries(MESSAGE_TYPES.map((type) => [type, zero()])) as Record<MessageType, PerSpeaker<number>>
  const chars = zero()
  const textCount = zero()
  const lateNight = zero()
  const counts = zero()
  const replies: PerSpeaker<number[]> = { me: [], partner: [] }
  const replyBuckets: ReplyBucket[] = replyBucketDefs.map(({ label }) => ({ label, mine: 0, partner: 0 }))
  const sessionStarters = zero()
  const sessionEnders = zero()
  let sessions = 0
  let longestSession: SessionInfo | null = null
  let currentSession: SessionInfo | null = null

  const closeSession = (session: SessionInfo | null) => {
    if (!session) return
    sessionEnders[session.ender] += 1
    if (!longestSession || session.count > longestSession.count) longestSession = session
  }

  sorted.forEach((message, index) => {
    const speaker = message.speaker
    counts[speaker] += 1
    const hour = Number(message.time.slice(0, 2))
    const hourStat = hourlyAll[hour]
    if (hourStat) {
      hourStat.total += 1
      hourStat[speaker === 'me' ? 'mine' : 'partner'] += 1
    }
    const weekdayRow = (weekdayIndex(message.date) + 6) % 7
    weekHour[weekdayRow][hour] += 1
    weekday[weekdayRow].total += 1
    weekday[weekdayRow][speaker === 'me' ? 'mine' : 'partner'] += 1
    types[message.type][speaker] += 1
    if (message.type === 'text') {
      chars[speaker] += [...message.content].length
      textCount[speaker] += 1
    }
    if (hour < metrics.lateNightEndHour) lateNight[speaker] += 1

    const previous = sorted[index - 1]
    const gapMinutes = previous ? (message.ts - previous.ts) / 60_000 : Infinity
    if (gapMinutes >= metrics.sessionGapMinutes) {
      closeSession(currentSession)
      sessions += 1
      sessionStarters[speaker] += 1
      currentSession = { startId: message.id, startTs: message.ts, endTs: message.ts, count: 1, starter: speaker, ender: speaker }
    } else if (currentSession) {
      currentSession.count += 1
      currentSession.endTs = message.ts
      currentSession.ender = speaker
      if (previous && previous.speaker !== speaker) {
        replies[speaker].push(gapMinutes)
        const bucketIndex = replyBucketDefs.findIndex((bucket) => gapMinutes < bucket.max)
        replyBuckets[bucketIndex][speaker === 'me' ? 'mine' : 'partner'] += 1
      }
    }
  })
  closeSession(currentSession)

  const peakDay = activeDaily.reduce<DailyStat | null>((peak, day) => (!peak || day.total > peak.total ? day : peak), null)
  const activeHour = hourlyAll.reduce<HourlyStat | null>((peak, hour) => (hour.total && (!peak || hour.total > peak.total) ? hour : peak), null)

  const longestStreak = { days: 0, start: '', end: '' }
  const longestSilence = { days: 0, start: '', end: '' }
  let streakStart = ''
  let streakLength = 0
  activeDaily.forEach((day, index) => {
    const previous = activeDaily[index - 1]
    const gap = previous ? daysBetween(previous.date, day.date) : 0
    if (previous && gap === 1) {
      streakLength += 1
    } else {
      streakStart = day.date
      streakLength = 1
    }
    if (streakLength > longestStreak.days) Object.assign(longestStreak, { days: streakLength, start: streakStart, end: day.date })
    if (previous && gap - 1 > longestSilence.days) {
      Object.assign(longestSilence, { days: gap - 1, start: addDays(previous.date, 1), end: addDays(day.date, -1) })
    }
  })

  return {
    totalMessages,
    mine: counts.me,
    partner: counts.partner,
    mineRatio: totalMessages ? Math.round((counts.me / totalMessages) * 100) : 0,
    partnerRatio: totalMessages ? 100 - Math.round((counts.me / totalMessages) * 100) : 0,
    activeDays: activeDaily.length,
    spanDays: daily.length,
    averagePerDay: activeDaily.length ? Math.round(totalMessages / activeDaily.length) : 0,
    rangeStart: start,
    rangeEnd: end,
    daily,
    hourly: hourlyAll,
    weekHour,
    weekday,
    peakDay,
    activeHour,
    activeHourLabel: activeHour ? `${activeHour.label}–${pad((activeHour.hour + 1) % 24)}:00` : '暂无数据',
    longestStreak,
    longestSilence,
    lateNight,
    replyMedian: { me: median(replies.me), partner: median(replies.partner) },
    replyBuckets,
    sessions,
    sessionStarters,
    sessionEnders,
    longestSession,
    avgLength: {
      me: textCount.me ? Math.round((chars.me / textCount.me) * 10) / 10 : 0,
      partner: textCount.partner ? Math.round((chars.partner / textCount.partner) * 10) / 10 : 0,
    },
    chars,
    types,
    recentMessages: sorted.slice(-6).reverse(),
  }
}

/* -------------------------------- language ------------------------------- */

const STOPWORDS = new Set(
  (
    '我们 你们 他们 她们 它们 这个 那个 一个 什么 怎么 为什么 就是 还是 然后 可以 没有 不是 知道 觉得 现在 已经 因为 所以 但是 如果 这样 那样 ' +
    '自己 一下 一样 这么 那么 这里 那里 时候 的话 还有 而且 或者 不过 只是 真的 有点 一点 一些 有些 起来 出来 过来 回来 这些 那些 什么样 ' +
    '应该 可能 不会 不能 不要 没事 还在 就好 好像 感觉 其实 反正 估计 确实 只有 是不是 有没有 要不 要是 东西 事情 问题 怎么样 那边 这边 ' +
    '那就 我在 你在 我也 你也 也是 还没 我们俩 一下子 不了 了吧 的吧 好了 是的 对的 有的 我的 你的 他的 她的 ' +
    '我要 你要 都是 这种 那种 直接 看看 就是说 不是说 一个人 这样子 然后呢 所以说 还是说 而已 之类 啥的'
  ).split(/\s+/),
)

const EMOJI_EXCLUDE = new Set(['[图片]', '[语音]', '[视频]', '[通话]', '[动画表情]', '[表情]', '[链接]', '[文件]', '[位置]', '[系统消息]', '[红包]', '[转账]'])
const emojiPattern = /\[[一-龥a-zA-Z]{1,12}\]|\p{Extended_Pictographic}/gu

export const PHRASES: Array<{ label: string; pattern: RegExp }> = [
  { label: '晚安', pattern: /晚安/ },
  { label: '早安', pattern: /早安|早上好|早呀/ },
  { label: '想你', pattern: /想你/ },
  { label: '爱你', pattern: /爱你|love you/i },
  { label: '喜欢你', pattern: /喜欢你/ },
  { label: '抱抱', pattern: /抱抱/ },
  { label: '宝宝 / 宝贝', pattern: /宝宝|宝贝/ },
  { label: '老公 / 老婆', pattern: /老公|老婆/ },
  { label: '哈哈', pattern: /哈哈/ },
  { label: '辛苦了', pattern: /辛苦/ },
  { label: '对不起', pattern: /对不起|抱歉|sorry/i },
  { label: '谢谢', pattern: /谢谢|感谢/ },
]

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** `label` or `label = word1 / word2`; words are also split on / | 、 , */
export function parseDictionaryLine(line: string): { label: string; pattern: RegExp } | null {
  const trimmed = line.trim()
  if (!trimmed) return null
  const [rawLabel, rawWords] = trimmed.includes('=') ? trimmed.split('=', 2) : [trimmed, trimmed]
  const words = rawWords.split(/[/|、,，]/).map((word) => word.trim()).filter(Boolean)
  if (!words.length) return null
  return { label: rawLabel.trim() || words.join(' / '), pattern: new RegExp(words.map(escapeRegExp).join('|'), 'i') }
}

function phrasesFor(dictionary?: Dictionary) {
  const custom = (dictionary?.phrases ?? []).map(parseDictionaryLine).filter((item): item is { label: string; pattern: RegExp } => Boolean(item))
  const known = new Set(PHRASES.map((phrase) => phrase.label))
  return [...PHRASES, ...custom.filter((phrase) => !known.has(phrase.label))]
}

type Segmenter = { segment: (input: string) => Iterable<{ segment: string; isWordLike?: boolean }> }

function createSegmenter(): Segmenter | null {
  const intl = Intl as unknown as { Segmenter?: new (locale: string, options: { granularity: 'word' }) => Segmenter }
  return intl.Segmenter ? new intl.Segmenter('zh-CN', { granularity: 'word' }) : null
}

/**
 * Characters that make up most of everyday chat. A run of single characters made only of
 * these ("我也是", "你去吗") is ordinary grammar, not a new word.
 */
const COMMON_CHARS = new Set([...'我你他她它们的了吗呢吧啊呀哦嗯好去在是不也都就要想说看来有没和跟把被给让这那个还又很太真么啦嘛诶唉哎噢喔哇呃嘿呗咯一二三四五六七八九十上下大小多少点些儿到得地着过对会能可以吃睡走做'])

/** One CJK character (all in the BMP, so plain string indexes work on runs of them). */
const isCjk = (text: string) => text.length === 1 && text >= '\u3400' && text <= '\u9fff'

/** "噜捏捏噜捏捏" → "噜捏捏": a run that is one piece said over and over. */
function collapseRepeats(run: string) {
  for (let size = 1; size <= run.length / 2; size += 1) {
    if (run.length % size) continue
    const piece = run.substring(0, size)
    if (piece.repeat(run.length / size) === run) return size === 1 ? piece.repeat(2) : piece
  }
  return run
}

function tokenize(text: string, segmenter: Segmenter | null, extraStopwords?: Set<string>, runs?: string[]) {
  const clean = text.replace(emojiPattern, ' ').replace(/https?:\/\/\S+/g, ' ')
  const tokens: string[] = []
  if (segmenter) {
    // The segmenter only knows dictionary words: a pet name or a coined word ("噜捏捏") comes
    // out as single characters. Collect those runs so buildLanguage can find such words.
    let run = ''
    const endRun = () => {
      // "我也是" is grammar; only runs with an unusual character can hold a new word
      if (run.length >= 2 && [...run].some((char) => !COMMON_CHARS.has(char))) runs?.push(collapseRepeats(run))
      run = ''
    }
    for (const part of segmenter.segment(clean)) {
      if (part.isWordLike === false) {
        endRun()
        continue
      }
      if (runs && isCjk(part.segment)) run += part.segment
      else endRun()
      tokens.push(part.segment)
    }
    endRun()
  } else {
    // Fallback: CJK bigrams + latin words
    const runs = clean.match(/[一-龥]+|[a-zA-Z]{2,}/g) ?? []
    runs.forEach((run) => {
      if (/^[a-zA-Z]+$/.test(run)) tokens.push(run)
      else for (let index = 0; index < run.length - 1; index += 1) tokens.push(run.slice(index, index + 2))
    })
  }
  return tokens
    .map((token) => token.trim().toLowerCase())
    .map((token) => (/^(.)\1+$/u.test(token) ? token.slice(0, 1).repeat(2) : token))
    .filter((token) => [...token].length >= 2 && !STOPWORDS.has(token) && !extraStopwords?.has(token) && !/^[\d.:%]+$/.test(token))
}

/** Every word written in the dictionary (情话与昵称 and 「第一次说」), lowercased. */
function dictionaryWords(dictionary?: Dictionary) {
  const words = new Set<string>()
  ;[...(dictionary?.phrases ?? []), ...(dictionary?.firsts ?? [])].forEach((line) => {
    const trimmed = line.trim()
    const list = trimmed.includes('=') ? trimmed.split('=', 2)[1] : trimmed
    list.split(/[/|、,，]/).map((word) => word.trim().toLowerCase()).filter((word) => [...word].length >= 2).forEach((word) => words.add(word))
  })
  return [...words]
}

/** A new word has to turn up in at least this many messages. */
const NEW_WORD_MIN = 5

/**
 * Finds coined words among the runs of single characters the segmenter left behind: every
 * 2–4 character piece is counted (once per message), then
 * - a piece that is just part of a longer frequent one ("噜捏" inside "噜捏捏") is dropped, and
 * - a piece that is a common character stuck onto a much more frequent one ("好噜捏捏") is dropped.
 */
/** The 2–4 character pieces of a message's runs that hold at least one unusual character. */
function piecesOf(runs: string[]) {
  const pieces = new Set<string>()
  runs.forEach((run) => {
    for (let size = 2; size <= 4; size += 1) {
      for (let start = 0; start + size <= run.length; start += 1) {
        for (let index = start; index < start + size; index += 1) {
          if (!COMMON_CHARS.has(run[index])) {
            pieces.add(run.substring(start, start + size))
            break
          }
        }
      }
    }
  })
  return pieces
}

export function discoverWords(entries: Array<{ runs: string[] }>, stopwords: Set<string>) {
  const counts = new Map<string, number>()
  entries.forEach(({ runs }) => {
    piecesOf(runs).forEach((piece) => counts.set(piece, (counts.get(piece) ?? 0) + 1))
  })
  const frequent = [...counts.entries()].filter(([piece, count]) => count >= NEW_WORD_MIN && !STOPWORDS.has(piece) && !stopwords.has(piece))
  const countOf = (piece: string) => counts.get(piece) ?? 0
  const extension = ([piece, count]: [string, number]) => {
    const chars = [...piece]
    const head = chars.slice(1).join('')
    const tail = chars.slice(0, -1).join('')
    return (COMMON_CHARS.has(chars[0]) && countOf(head) >= count * 2) || (COMMON_CHARS.has(chars[chars.length - 1]) && countOf(tail) >= count * 2)
  }
  const kept = new Map(frequent.filter((entry) => !extension(entry)))
  // a piece that mostly appears inside a longer kept one is only part of that word
  const covered = new Set<string>()
  kept.forEach((count, piece) => {
    const chars = [...piece]
    for (let size = 2; size < chars.length; size += 1) {
      for (let start = 0; start + size <= chars.length; start += 1) {
        const part = chars.slice(start, start + size).join('')
        const partCount = kept.get(part)
        if (partCount && count >= partCount * 0.75) covered.add(part)
      }
    }
  })
  return [...kept.keys()].filter((piece) => !covered.has(piece))
}

function rankDistinct(stats: KeywordStat[], speaker: Speaker) {
  return stats
    .filter((stat) => (speaker === 'me' ? stat.mine : stat.partner) >= 3)
    .map((stat) => {
      const own = speaker === 'me' ? stat.mine : stat.partner
      const share = own / stat.count
      return { stat, score: own * share * share }
    })
    .filter(({ stat }) => (speaker === 'me' ? stat.mine : stat.partner) / stat.count >= 0.55)
    .sort((a, b) => b.score - a.score)
    .slice(0, 10)
    .map(({ stat }) => stat)
}

export function buildLanguage(messages: ChatMessage[], dictionary?: Dictionary): LanguageAnalytics {
  const segmenter = createSegmenter()
  const PHRASE_LIST = phrasesFor(dictionary)
  const stopwords = new Set((dictionary?.stopwords ?? []).map((word) => word.trim().toLowerCase()).filter(Boolean))
  const customWords = dictionaryWords(dictionary).filter((word) => !stopwords.has(word))
  const runsByMessage: Array<{ message: ChatMessage; speaker: Speaker; runs: string[] }> = []
  const months = new Map<string, MonthWords>()
  const inMonth = (word: string, message: ChatMessage) => {
    const month = months.get(message.date.slice(0, 7))
    if (!month) return
    const stat = month.words.get(word) ?? { count: 0, mine: 0, days: new Set<string>(), firstMessageId: message.id }
    stat.count += 1
    if (message.speaker === 'me') stat.mine += 1
    stat.days.add(message.date)
    month.words.set(word, stat)
  }
  const words = new Map<string, KeywordStat>()
  const emojis = new Map<string, KeywordStat>()
  const phrases: PhraseStat[] = PHRASE_LIST.map(({ label }) => ({ label, mine: 0, partner: 0, firstDate: '', firstMessageId: '' }))
  const longest: PerSpeaker<ChatMessage | null> = { me: null, partner: null }

  const bump = (map: Map<string, KeywordStat>, word: string, speaker: Speaker) => {
    const stat = map.get(word) ?? { word, count: 0, mine: 0, partner: 0 }
    stat.count += 1
    stat[speaker === 'me' ? 'mine' : 'partner'] += 1
    map.set(word, stat)
  }

  messages.forEach((message) => {
    const { content, speaker } = message
    if (message.type !== 'text') return
    const monthKey = message.date.slice(0, 7)
    const month = months.get(monthKey) ?? { messages: 0, words: new Map() }
    month.messages += 1
    months.set(monthKey, month)
    for (const match of content.matchAll(emojiPattern)) {
      if (!EMOJI_EXCLUDE.has(match[0])) bump(emojis, match[0], speaker)
    }

    PHRASE_LIST.forEach(({ pattern }, index) => {
      if (!pattern.test(content)) return
      const phrase = phrases[index]
      phrase[speaker === 'me' ? 'mine' : 'partner'] += 1
      if (!phrase.firstDate) {
        phrase.firstDate = message.date
        phrase.firstMessageId = message.id
      }
    })

    const length = [...content].length
    const current = longest[speaker]
    if (!current || length > [...current.content].length) longest[speaker] = message

    const runs: string[] = []
    const tokens = new Set(tokenize(content, segmenter, stopwords, runs))
    // the pair's own words from the dictionary count even where the segmenter splits them up
    customWords.forEach((word) => {
      if (content.toLowerCase().includes(word)) tokens.add(word)
    })
    tokens.forEach((token) => {
      bump(words, token, speaker)
      inMonth(token, message)
    })
    if (runs.length) runsByMessage.push({ message, speaker, runs })
  })

  // New words: pieces that keep turning up in the runs of single characters
  const newWords = new Set(discoverWords(runsByMessage, stopwords).filter((word) => !customWords.includes(word)))
  if (newWords.size) {
    runsByMessage.forEach(({ message, speaker, runs }) => {
      piecesOf(runs).forEach((piece) => {
        if (!newWords.has(piece)) return
        bump(words, piece, speaker)
        inMonth(piece, message)
      })
    })
  }

  const allWords = [...words.values()].sort((a, b) => b.count - a.count)
  return {
    topWords: allWords.slice(0, 48),
    myWords: rankDistinct(allWords, 'me'),
    partnerWords: rankDistinct(allWords, 'partner'),
    phrases: phrases.sort((a, b) => b.mine + b.partner - (a.mine + a.partner)),
    emojis: [...emojis.values()].sort((a, b) => b.count - a.count).slice(0, 12),
    longest,
    months: monthlyTopics(months),
  }
}

/* ------------------------------- milestones ------------------------------ */

const COUNT_MARKS = [520, 1314, 10000, 52000, 100000, 131400]

function lateNightScore(message: ChatMessage) {
  const minutes = Number(message.time.slice(0, 2)) * 60 + Number(message.time.slice(3, 5))
  return minutes < metrics.lateNightEndHour * 60 ? minutes : -1
}

/** 在一起 for a couple, 认识 for everyone else. */
export function togetherWord(profile: Profile) {
  return !profile.relation || profile.relation === 'lover' ? '在一起' : '认识'
}

export function buildMilestones(messages: ChatMessage[], analytics: ChatAnalytics, profile: Profile, dictionary?: Dictionary): Milestone[] {
  if (!messages.length) return []
  const milestones: Milestone[] = []
  const name = (speaker: Speaker) => (speaker === 'me' ? profile.myName : profile.partnerName)
  const first = messages[0]
  const last = messages[messages.length - 1]

  milestones.push({
    id: 'first',
    kind: 'first',
    date: first.date,
    title: '故事从这一句开始',
    detail: `${name(first.speaker)} 在 ${first.time} 发出了档案里的第一条消息`,
    quote: first.content,
    speaker: first.speaker,
    messageId: first.id,
  })

  if (profile.anniversary) {
    // the anniversary itself is day 1, so day N is N - 1 days later; years follow the calendar
    const marks: Array<[string, string, string]> = [
      ['0', profile.anniversary, `${togetherWord(profile)}的那一天`],
      ...[100, 520, 1000, 1314, 2000].map((day): [string, string, string] => [`d${day}`, addDays(profile.anniversary, day - 1), `${togetherWord(profile)}第 ${day} 天`]),
    ]
    const yearLabels = ['', '一', '两', '三', '四', '五', '六', '七', '八', '九', '十']
    for (let year = 1; addYears(profile.anniversary, year) <= last.date; year += 1) {
      marks.push([`y${year}`, addYears(profile.anniversary, year), `${togetherWord(profile)}${yearLabels[year] ?? ` ${year} `}周年`])
    }
    marks.forEach(([key, date, title]) => {
      if (date < first.date || date > last.date) return
      const message = messages.find((item) => item.date >= date)
      milestones.push({
        id: `anniversary-${key}`,
        kind: 'anniversary',
        date,
        title,
        detail: message && message.date === date ? `这一天你们聊了 ${messages.filter((item) => item.date === date).length} 条` : '这一天档案里很安静，也许你们正在一起',
        messageId: message?.date === date ? message.id : undefined,
      })
    })
  }

  COUNT_MARKS.forEach((mark) => {
    const message = messages[mark - 1]
    if (!message) return
    milestones.push({
      id: `count-${mark}`,
      kind: 'count',
      date: message.date,
      title: `第 ${mark.toLocaleString('zh-CN')} 条消息`,
      detail: `由 ${name(message.speaker)} 发出`,
      quote: message.content,
      speaker: message.speaker,
      messageId: message.id,
    })
  })

  if (analytics.peakDay) {
    const firstOfDay = messages.find((message) => message.date === analytics.peakDay?.date)
    milestones.push({
      id: 'peak',
      kind: 'peak',
      date: analytics.peakDay.date,
      title: '话最多的一天',
      detail: `一天里来回了 ${analytics.peakDay.total.toLocaleString('zh-CN')} 条消息`,
      messageId: firstOfDay?.id,
    })
  }

  if (analytics.longestStreak.days > 1) {
    const message = messages.find((item) => item.date === analytics.longestStreak.start)
    milestones.push({
      id: 'streak',
      kind: 'streak',
      date: analytics.longestStreak.start,
      title: `连续 ${analytics.longestStreak.days} 天没有断过`,
      detail: `从 ${analytics.longestStreak.start} 到 ${analytics.longestStreak.end}，每天都有对话`,
      messageId: message?.id,
    })
  }

  if (analytics.longestSilence.days >= 2) {
    const message = messages.find((item) => item.date > analytics.longestSilence.end)
    milestones.push({
      id: 'silence',
      kind: 'silence',
      date: analytics.longestSilence.start,
      title: `安静了 ${analytics.longestSilence.days} 天`,
      detail: '档案里最长的一段空白，之后由这条消息打破',
      quote: message?.content,
      speaker: message?.speaker,
      messageId: message?.id,
    })
  }

  const session = analytics.longestSession
  if (session) {
    const start = messages.find((message) => message.id === session.startId)
    const minutes = Math.round((session.endTs - session.startTs) / 60_000)
    milestones.push({
      id: 'session',
      kind: 'session',
      date: start?.date ?? '',
      title: '聊得最久的一次',
      detail: `${session.count.toLocaleString('zh-CN')} 条消息，持续 ${minutes >= 60 ? `${Math.floor(minutes / 60)} 小时 ${minutes % 60} 分` : `${minutes} 分钟`}，由 ${name(session.starter)} 开启`,
      quote: start?.content,
      speaker: start?.speaker,
      messageId: session.startId,
    })
  }

  const latest = messages.reduce<ChatMessage | null>((best, message) => {
    const score = lateNightScore(message)
    if (score < 0) return best
    return !best || score > lateNightScore(best) ? message : best
  }, null)
  if (latest) {
    milestones.push({
      id: 'latenight',
      kind: 'latenight',
      date: latest.date,
      title: `最晚的一次聊天 · ${latest.time}`,
      detail: `${name(latest.speaker)} 还没睡`,
      quote: latest.content,
      speaker: latest.speaker,
      messageId: latest.id,
    })
  }

  // calls: the first one, the first video call and the longest
  let firstCall: ChatMessage | null = null
  let firstVideoCall: ChatMessage | null = null
  let longestCall: { message: ChatMessage; seconds: number; video: boolean } | null = null
  let callSeconds = 0
  for (const message of messages) {
    if (message.type !== 'call') continue
    const info = parseCall(message.content)
    if (info.status !== 'connected') continue
    firstCall ??= message
    if (info.kind === 'video') firstVideoCall ??= message
    callSeconds += info.seconds
    if (info.seconds > (longestCall?.seconds ?? 0)) longestCall = { message, seconds: info.seconds, video: info.kind === 'video' }
  }
  const callMilestone = (id: string, message: ChatMessage, title: string, detail: string) => {
    milestones.push({ id, kind: 'call', date: message.date, title, detail, speaker: message.speaker, messageId: message.id })
  }
  if (firstCall) callMilestone('call-first', firstCall, '第一通电话', `${name(firstCall.speaker)} 在 ${firstCall.time} 拨出`)
  if (firstVideoCall && firstVideoCall.id !== firstCall?.id) {
    callMilestone('call-first-video', firstVideoCall, '第一次视频通话', `${name(firstVideoCall.speaker)} 在 ${firstVideoCall.time} 拨出`)
  }
  if (longestCall && longestCall.seconds >= 60) {
    callMilestone(
      'call-longest',
      longestCall.message,
      `最长的一通电话 · ${formatDuration(longestCall.seconds)}`,
      `${name(longestCall.message.speaker)} 拨出的${longestCall.video ? '视频' : '语音'}通话；到这时为止，你们一共打了 ${formatDuration(callSeconds)} 的电话`,
    )
  }

  const phraseTargets: Array<[string, RegExp]> = [['第一次说「晚安」', /晚安/], ['第一次说「想你」', /想你/], ['第一次说「喜欢你」或「爱你」', /喜欢你|爱你/]]
  if (!profile.relation || profile.relation === 'lover') phraseTargets.push(['第一次叫「老公」或「老婆」', /老公|老婆/])
  ;(dictionary?.firsts ?? []).forEach((line) => {
    const parsed = parseDictionaryLine(line)
    if (parsed) phraseTargets.push([`第一次说「${parsed.label}」`, parsed.pattern])
  })
  phraseTargets.forEach(([title, pattern], index) => {
    const message = messages.find((item) => item.type === 'text' && pattern.test(item.content))
    if (!message) return
    milestones.push({
      id: `phrase-${index}`,
      kind: 'phrase',
      date: message.date,
      title,
      detail: `${name(message.speaker)} 先说出口`,
      quote: message.content,
      speaker: message.speaker,
      messageId: message.id,
    })
  })

  return milestones.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
}
