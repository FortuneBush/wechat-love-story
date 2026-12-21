import type { ChatMessage, PerSpeaker, Speaker } from '../types'
import { buildLanguage } from './analytics'

/**
 * What the two of you send each other to watch and read: 视频号 videos, 公众号 articles and
 * links. The WeChat extractor writes them as `[视频号] 说明（@作者）`, `[公众号] 标题（@公众号名）`,
 * `[链接] 标题（@哔哩哔哩）`; archives extracted before the source was kept just lack the `（@…）`.
 */

export type ShareKind = 'channels' | 'article' | 'link'

export const shareKindLabels: Record<ShareKind, string> = {
  channels: '视频号',
  article: '公众号文章',
  link: '其他链接',
}

const KIND_BY_LABEL: Record<string, ShareKind> = { 视频号: 'channels', 公众号: 'article', 链接: 'link' }
const SHARE_PATTERN = /^\[(视频号|公众号|链接)\]\s*([\s\S]*?)(?:（@([^）]*)）)?\s*$/

export interface ShareItem {
  message: ChatMessage
  kind: ShareKind
  title: string
  source: string
}

export function parseShare(message: ChatMessage): ShareItem | null {
  if (message.type !== 'link') return null
  const match = message.content.match(SHARE_PATTERN)
  if (!match) return null
  return { message, kind: KIND_BY_LABEL[match[1]], title: match[2].trim(), source: (match[3] ?? '').trim() }
}

export interface SourceStat {
  source: string
  kind: ShareKind
  count: number
  mine: number
  partner: number
  last: ShareItem
}

export interface ShareMonth {
  month: string
  label: string
  channels: number
  article: number
  link: number
}

export interface SharesAnalytics {
  total: number
  byKind: Record<ShareKind, PerSpeaker<number>>
  /** the most shared sources (authors, accounts, sites), most first */
  sources: SourceStat[]
  months: ShareMonth[]
  /** words that keep coming up in the titles and captions */
  words: Array<{ word: string; count: number; mine: number; partner: number }>
  /** newest first */
  recent: ShareItem[]
  /** sources only one of you shares */
  favourites: PerSpeaker<SourceStat[]>
  /** true when none of the shares carries its source (an archive extracted before sources were kept) */
  missingSources: boolean
}

const zero = (): PerSpeaker<number> => ({ me: 0, partner: 0 })

export function buildShares(messages: ChatMessage[]): SharesAnalytics {
  const items = messages.map(parseShare).filter((item): item is ShareItem => Boolean(item))
  const byKind: Record<ShareKind, PerSpeaker<number>> = { channels: zero(), article: zero(), link: zero() }
  const sources = new Map<string, SourceStat>()
  const months = new Map<string, ShareMonth>()

  items.forEach((item) => {
    const speaker: Speaker = item.message.speaker
    byKind[item.kind][speaker] += 1
    if (item.source) {
      const key = `${item.kind}:${item.source}`
      const stat = sources.get(key) ?? { source: item.source, kind: item.kind, count: 0, mine: 0, partner: 0, last: item }
      stat.count += 1
      stat[speaker === 'me' ? 'mine' : 'partner'] += 1
      stat.last = item
      sources.set(key, stat)
    }
    const month = item.message.date.slice(0, 7)
    const row = months.get(month) ?? { month, label: `${month.slice(2, 4)}年${Number(month.slice(5))}月`, channels: 0, article: 0, link: 0 }
    row[item.kind] += 1
    months.set(month, row)
  })

  // the titles and captions read like short messages: reuse the word counting
  const titled = items
    .filter((item) => item.title)
    .map((item) => ({ ...item.message, type: 'text' as const, content: item.title }))
  const words = buildLanguage(titled).topWords.slice(0, 30)

  const ranked = [...sources.values()].sort((a, b) => b.count - a.count || b.last.message.ts - a.last.message.ts)
  const only = (speaker: Speaker) => ranked
    .filter((stat) => stat.count >= 2 && (speaker === 'me' ? stat.mine / stat.count : stat.partner / stat.count) >= 0.8)
    .slice(0, 6)

  return {
    total: items.length,
    byKind,
    sources: ranked.slice(0, 12),
    months: fillMonths([...months.values()].sort((a, b) => a.month.localeCompare(b.month))),
    words,
    recent: items.slice(-12).reverse(),
    favourites: { me: only('me'), partner: only('partner') },
    missingSources: items.length > 0 && !items.some((item) => item.source),
  }
}

/** Months with nothing shared still get a bar, so the trend reads on an even time axis. */
function fillMonths(rows: ShareMonth[]): ShareMonth[] {
  if (rows.length < 2) return rows
  const filled: ShareMonth[] = []
  const known = new Map(rows.map((row) => [row.month, row]))
  let [year, month] = rows[0].month.split('-').map(Number)
  const end = rows[rows.length - 1].month
  for (;;) {
    const key = `${year}-${String(month).padStart(2, '0')}`
    filled.push(known.get(key) ?? { month: key, label: `${String(year).slice(2)}年${month}月`, channels: 0, article: 0, link: 0 })
    if (key === end) break
    month += 1
    if (month > 12) {
      month = 1
      year += 1
    }
  }
  return filled
}
