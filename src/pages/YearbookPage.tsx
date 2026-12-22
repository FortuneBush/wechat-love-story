import { ArrowLeft, BookHeart, Heart, Printer } from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { messageKey } from '../lib/archive'
import { buildLanguage, PHRASES, togetherWord } from '../lib/analytics'
import { formatLongDate, formatNumber } from '../lib/format'
import { formatDuration, parseCall } from '../lib/media'
import { addDays, toDateString, weekdayIndex } from '../lib/time'
import { fetchPhotos, photoUrl, type PhotoMonth } from '../lib/wechatBridge'
import type { ArchiveOrigin } from '../lib/snapshot'
import type { ArchiveExtras, ChatMessage, Milestone, Profile } from '../types'

interface MonthPage {
  month: string
  messages: number
  mine: number
  partner: number
  activeDays: number
  callSeconds: number
  days: Map<string, number>
  words: string[]
  /** what this month was about, unlike the rest of the year */
  topics: string[]
  sweet: string
  quotes: ChatMessage[]
  notes: Array<[string, string]>
}

const sweetPatterns = PHRASES.filter((phrase) => !['哈哈', '谢谢', '对不起'].includes(phrase.label))

/** A few lines to remember a month by: bookmarks first, then short sweet things each side said. */
function pickQuotes(messages: ChatMessage[], bookmarks: Set<string>) {
  const marked = messages.filter((message) => bookmarks.has(messageKey(message))).slice(0, 3)
  if (marked.length >= 3) return marked
  const picked = [...marked]
  for (const speaker of ['me', 'partner'] as const) {
    const candidates = messages.filter((message) => message.speaker === speaker && message.type === 'text'
      && message.content.length >= 5 && message.content.length <= 40 && sweetPatterns.some((phrase) => phrase.pattern.test(message.content)))
    const choice = candidates[Math.floor(candidates.length / 2)]
    if (choice && !picked.includes(choice)) picked.push(choice)
  }
  return picked.slice(0, 3).sort((a, b) => a.ts - b.ts)
}

function buildMonths(messages: ChatMessage[], extras: ArchiveExtras): MonthPage[] {
  const bookmarks = new Set(extras.bookmarks)
  const byMonth = new Map<string, ChatMessage[]>()
  messages.forEach((message) => {
    const month = message.date.slice(0, 7)
    byMonth.set(month, [...(byMonth.get(month) ?? []), message])
  })
  const topics = new Map(buildLanguage(messages, extras.dictionary).months.map((month) => [month.month, month.topics.map((topic) => topic.word)]))
  return [...byMonth.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([month, items]) => {
    const days = new Map<string, number>()
    let mine = 0
    let callSeconds = 0
    items.forEach((message) => {
      days.set(message.date, (days.get(message.date) ?? 0) + 1)
      if (message.speaker === 'me') mine += 1
      if (message.type === 'call') {
        const call = parseCall(message.content)
        if (call.status === 'connected') callSeconds += call.seconds
      }
    })
    const language = buildLanguage(items, extras.dictionary)
    const sweet = language.phrases.find((phrase) => phrase.mine + phrase.partner > 0 && !['哈哈', '谢谢'].includes(phrase.label))
    return {
      month,
      messages: items.length,
      mine,
      partner: items.length - mine,
      activeDays: days.size,
      callSeconds,
      days,
      words: language.topWords.slice(0, 8).map((word) => word.word),
      topics: topics.get(month)?.slice(0, 6) ?? [],
      sweet: sweet ? `「${sweet.label}」说了 ${formatNumber(sweet.mine + sweet.partner)} 次` : '',
      quotes: pickQuotes(items, bookmarks),
      notes: Object.entries(extras.notes).filter(([date, note]) => date.startsWith(month) && note.trim()).sort(([a], [b]) => a.localeCompare(b)),
    }
  })
}

/** The days of a month as a little calendar, shaded by how much you talked. */
function MonthCalendar({ month, days }: { month: string; days: Map<string, number> }) {
  const first = `${month}-01`
  const [year, monthNumber] = month.split('-').map(Number)
  const length = new Date(year, monthNumber, 0).getDate()
  const lead = (weekdayIndex(first) + 6) % 7
  const max = Math.max(1, ...days.values())
  return (
    <div className="yb-calendar" aria-hidden="true">
      {['一', '二', '三', '四', '五', '六', '日'].map((day) => <span key={day} className="yb-weekday">{day}</span>)}
      {Array.from({ length: lead }, (_, index) => <span key={`lead-${index}`} />)}
      {Array.from({ length }, (_, index) => {
        const date = addDays(first, index)
        const count = days.get(date) ?? 0
        return <span key={date} className={`yb-day ${count ? 'on' : ''}`} style={count ? { ['--heat' as string]: String(0.15 + (count / max) * 0.85) } : undefined}>{index + 1}</span>
      })}
    </div>
  )
}

/**
 * A printable yearbook (`#/yearbook?year=2025`): a cover, one page per month and the year's
 * moments. Print it or save it as a PDF from the browser; `npm run snapshot -- --yearbook 2025`
 * does the same from the command line.
 */
export default function YearbookPage({
  year,
  years,
  messages,
  previousTotal,
  profile,
  extras,
  milestones,
  photosOrigin,
  onChangeYear,
  onBack,
}: {
  onBack: () => void
  year: number
  years: number[]
  /** this year's messages, already on logical days and from the chosen perspective */
  messages: ChatMessage[]
  /** messages in the year before, for the cover; null when the archive doesn't reach back */
  previousTotal: number | null
  profile: Profile
  extras: ArchiveExtras
  milestones: Milestone[]
  /** the WeChat contact, when photos can be read on this computer */
  photosOrigin: ArchiveOrigin | null
  onChangeYear: (year: number) => void
}) {
  const [months, setMonths] = useState<MonthPage[] | null>(null)
  const [photos, setPhotos] = useState<Map<string, PhotoMonth['photos']>>(new Map())

  // per-month word counts take a moment on a big year; let the "putting it together" line paint first
  useEffect(() => {
    setMonths(null)
    window.__PRINT_READY__ = false
    const timer = window.setTimeout(() => setMonths(buildMonths(messages, extras)), 30)
    return () => window.clearTimeout(timer)
  }, [messages, extras])

  useEffect(() => {
    if (!photosOrigin) return
    let cancelled = false
    void fetchPhotos(photosOrigin.username)
      .then((list) => {
        if (!cancelled) setPhotos(new Map(list.filter((item) => item.month.startsWith(String(year))).map((item) => [item.month, item.photos])))
      })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [photosOrigin, year])

  useEffect(() => {
    if (!months) return
    const timer = window.setTimeout(() => { window.__PRINT_READY__ = true }, 1500)
    return () => window.clearTimeout(timer)
  }, [months])

  const yearMoments = useMemo(() => milestones.filter((milestone) => milestone.date.startsWith(String(year))), [milestones, year])
  const total = messages.length
  const activeDays = useMemo(() => new Set(messages.map((message) => message.date)).size, [messages])
  const change = previousTotal ? Math.round(((total - previousTotal) / previousTotal) * 100) : null
  const names = { me: profile.myName, partner: profile.partnerName }

  return (
    <div className="yearbook">
      <div className="yb-toolbar">
        <button type="button" className="ghost-button" onClick={onBack}><ArrowLeft size={14} /> 返回</button>
        <BookHeart size={18} aria-hidden="true" />
        <strong>年鉴</strong>
        <select value={year} onChange={(event) => onChangeYear(Number(event.target.value))} aria-label="选择年份">
          {years.map((item) => <option key={item} value={item}>{item} 年</option>)}
        </select>
        <span>打印时请勾选「背景图形」，纸张选 A4。</span>
        <button type="button" className="primary-button" onClick={() => window.print()} disabled={!months}><Printer size={15} /> 打印 / 存为 PDF</button>
      </div>

      <section className="yb-cover">
        <div className="yb-cover-mark"><Heart size={28} fill="currentColor" aria-hidden="true" /></div>
        <div className="yb-eyebrow">关系档案 · 年鉴</div>
        <h1>{year}</h1>
        <p className="yb-names">{profile.myName} & {profile.partnerName}</p>
        <dl className="yb-facts">
          <div><dt>这一年说了</dt><dd>{formatNumber(total)} 句</dd></div>
          <div><dt>有聊天的日子</dt><dd>{formatNumber(activeDays)} 天</dd></div>
          {change !== null ? <div><dt>和前一年比</dt><dd>{total >= (previousTotal ?? 0) * 3 ? `${Math.round(total / (previousTotal ?? 1))} 倍` : `${change >= 0 ? '+' : ''}${change}%`}</dd></div> : null}
          {profile.anniversary ? <div><dt>{togetherWord(profile)}</dt><dd>从 {formatLongDate(profile.anniversary)}</dd></div> : null}
        </dl>
      </section>

      {!months ? <p className="yb-loading">正在编排年鉴…</p> : months.map((page) => {
        const monthPhotos = photos.get(page.month) ?? []
        const step = Math.max(1, Math.floor(monthPhotos.length / 6))
        const shown = monthPhotos.filter((_, index) => index % step === 0).slice(0, 6)
        return (
          <section key={page.month} className="yb-month">
            <header>
              <span className="yb-month-number">{Number(page.month.slice(5))}</span>
              <div>
                <h2>{Number(page.month.slice(5))} 月</h2>
                <p>{formatNumber(page.messages)} 句 · {page.activeDays} 天有聊天{page.callSeconds ? ` · 通话 ${formatDuration(page.callSeconds)}` : ''}</p>
              </div>
            </header>
            <div className="yb-month-body">
              <div className="yb-left">
                <MonthCalendar month={page.month} days={page.days} />
                <div className="yb-balance">
                  <span style={{ flexGrow: Math.max(1, page.mine) }}>{names.me} {formatNumber(page.mine)}</span>
                  <span style={{ flexGrow: Math.max(1, page.partner) }}>{names.partner} {formatNumber(page.partner)}</span>
                </div>
                {page.topics.length ? <p className="yb-words"><b>这个月在聊</b>{page.topics.join(' · ')}</p> : null}
                {page.words.length ? <p className="yb-words"><b>这个月常说</b>{page.words.join(' · ')}</p> : null}
                {page.sweet ? <p className="yb-sweet">{page.sweet}</p> : null}
              </div>
              <div className="yb-right">
                {page.quotes.map((message) => (
                  <blockquote key={message.id} className={message.speaker === 'me' ? 'mine' : 'partner'}>
                    <p>{message.content}</p>
                    <cite>— {names[message.speaker]}，{Number(message.date.slice(5, 7))} 月 {Number(message.date.slice(8))} 日</cite>
                  </blockquote>
                ))}
                {page.notes.map(([date, note]) => (
                  <div key={date} className="yb-note"><b>{Number(date.slice(5, 7))} 月 {Number(date.slice(8))} 日</b>{note}</div>
                ))}
              </div>
            </div>
            {shown.length && photosOrigin ? (
              <div className="yb-photos">
                {shown.map((photo) => <img key={photo.id} src={photoUrl(photosOrigin.username, photo.id, 'thumb')} alt="" />)}
              </div>
            ) : null}
          </section>
        )
      })}

      {months && yearMoments.length ? (
        <section className="yb-month yb-moments">
          <header><div><h2>这一年的关键时刻</h2><p>{yearMoments.length} 个值得记住的日子</p></div></header>
          <ol>
            {yearMoments.map((moment) => (
              <li key={moment.id}>
                <time>{Number(moment.date.slice(5, 7))} 月 {Number(moment.date.slice(8))} 日</time>
                <div><strong>{moment.title}</strong><span>{moment.quote ? `「${moment.quote.slice(0, 40)}」` : moment.detail}</span></div>
              </li>
            ))}
          </ol>
          <p className="yb-footer">{year} 年鉴 · 生成于 {formatLongDate(toDateString(new Date()))} · 在本机生成，聊天内容没有经过任何服务器</p>
        </section>
      ) : null}
    </div>
  )
}
