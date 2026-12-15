import { ChevronLeft, ChevronRight, Heart, ImageDown, LayoutDashboard, Pause, Play, RotateCcw, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { AnimatedNumber, motionEnabled } from '../components/motion'
import { formatLongDate, formatMinutes, formatNumber, formatShortDate } from '../lib/format'
import { formatDuration, type MediaAnalytics } from '../lib/media'
import type { Companion } from '../lib/trends'
import type { ChatAnalytics, LanguageAnalytics, Milestone, Profile } from '../types'
import { lateNightLabel } from '../lib/analytics'

type Theme = 'teal' | 'coral' | 'gold' | 'lilac' | 'night'

interface Slide {
  id: string
  theme: Theme
  content: ReactNode
}

const SLIDE_MS = 6500
const THEMES: Theme[] = ['teal', 'coral', 'gold', 'lilac', 'night']

function Kicker({ children }: { children: ReactNode }) {
  return <div className="story-kicker">{children}</div>
}

/** `long` is for durations such as "401 小时 53 分", which need a smaller size to stay on one line. */
function Big({ children, unit, long = false }: { children: ReactNode; unit?: string; long?: boolean }) {
  return <div className={`story-big ${long ? 'long' : ''}`}><span>{children}</span>{unit ? <small>{unit}</small> : null}</div>
}

function Lines({ children }: { children: ReactNode }) {
  return <div className="story-lines">{children}</div>
}

/** The same stretch of the previous window, for the comparison slide. */
export interface StoryComparison {
  total: number
  activeDays: number
}

function percentChange(now: number, before: number) {
  return before ? Math.round(((now - before) / before) * 100) : 0
}

function buildSlides({
  analytics,
  language,
  media,
  companion,
  milestones,
  profile,
  togetherDays,
  year,
  previous,
  actions,
}: {
  analytics: ChatAnalytics
  language: LanguageAnalytics
  media: MediaAnalytics
  companion: Companion
  milestones: Milestone[]
  profile: Profile
  togetherDays: number
  /** set when the recap covers one calendar year: it becomes that year's review */
  year: number | null
  previous: StoryComparison | null
  actions: ReactNode
}): Slide[] {
  const { myName, partnerName } = profile
  const name = (speaker: 'me' | 'partner') => (speaker === 'me' ? myName : partnerName)
  const slides: Slide[] = []

  slides.push({
    id: 'cover',
    theme: 'teal',
    content: (
      <>
        <Kicker>{formatLongDate(analytics.rangeStart)} — {formatLongDate(analytics.rangeEnd)}</Kicker>
        <h1 className="story-names">
          <span>{myName}</span>
          <Heart className="story-heart" size={44} fill="currentColor" aria-hidden="true" />
          <span>{partnerName}</span>
        </h1>
        <p className="story-sub">{year ? `我们的 ${year} 年度回顾` : '我们的聊天回顾'}</p>
        {togetherDays ? <div className="story-chip">{profile.anniversary ? '在一起' : '认识'}的第 {formatNumber(togetherDays)} 天</div> : null}
      </>
    ),
  })

  slides.push({
    id: 'messages',
    theme: 'teal',
    content: (
      <>
        <Kicker>{year ? `${year} 年，你们一共说了` : '这段时间，你们一共说了'}</Kicker>
        <Big unit="句话"><AnimatedNumber value={analytics.totalMessages} duration={1800} /></Big>
        <Lines>
          <p>有 <b>{formatNumber(analytics.activeDays)}</b> 天在聊天，平均每天 <b>{formatNumber(analytics.averagePerDay)}</b> 句</p>
          {analytics.peakDay ? <p>{formatLongDate(analytics.peakDay.date)}说得最多，一天 <b>{formatNumber(analytics.peakDay.total)}</b> 句</p> : null}
        </Lines>
      </>
    ),
  })

  if (year && previous && previous.total) {
    const change = percentChange(analytics.totalMessages, previous.total)
    const dayChange = analytics.activeDays - previous.activeDays
    // a year still in progress is compared with the same dates of the year before
    const partial = analytics.rangeEnd < `${year}-12-31` || analytics.rangeStart > `${year}-01-01`
    const before = partial ? `${year - 1} 年同期` : `${year - 1} 年`
    slides.push({
      id: 'compare',
      theme: 'gold',
      content: (
        <>
          {analytics.totalMessages >= previous.total * 3 ? (
            <>
              <Kicker>{year} 年说的话，是 {before}的</Kicker>
              <Big unit="倍">{formatNumber(Math.round(analytics.totalMessages / previous.total))}</Big>
            </>
          ) : (
            <>
              <Kicker>和 {before}相比，你们</Kicker>
              <Big long>{Math.abs(change) < 5 ? '聊得差不多一样多' : `${change > 0 ? '多聊了' : '少聊了'} ${Math.abs(change)}%`}</Big>
            </>
          )}
          <div className="story-compare" aria-hidden="true">
            <span style={{ flexGrow: Math.max(1, previous.total) }}><small>{year - 1}</small>{formatNumber(previous.total)}</span>
            <span className="now" style={{ flexGrow: Math.max(1, analytics.totalMessages) }}><small>{year}</small>{formatNumber(analytics.totalMessages)}</span>
          </div>
          <Lines>
            <p>{before}说了 <b>{formatNumber(previous.total)}</b> 句，{year} 年 <b>{formatNumber(analytics.totalMessages)}</b> 句</p>
            {dayChange
              ? <p>有聊天的日子{dayChange > 0 ? '多了' : '少了'} <b>{formatNumber(Math.abs(dayChange))}</b> 天</p>
              : <p>有聊天的日子一样多，都是 <b>{formatNumber(analytics.activeDays)}</b> 天</p>}
          </Lines>
        </>
      ),
    })
  }

  if (analytics.activeHour) {
    const maxHour = Math.max(1, ...analytics.hourly.map((hour) => hour.total))
    const lateNight = analytics.lateNight.me + analytics.lateNight.partner
    slides.push({
      id: 'hours',
      theme: 'night',
      content: (
        <>
          <Kicker>你们最常在</Kicker>
          <Big unit="聊天" long>{analytics.activeHourLabel}</Big>
          <div className="story-hours" aria-hidden="true">
            {analytics.hourly.map((hour) => (
              <i key={hour.hour} className={hour.hour === analytics.activeHour?.hour ? 'peak' : ''} style={{ height: `${8 + (hour.total / maxHour) * 92}%`, animationDelay: `${hour.hour * 28}ms` }} />
            ))}
          </div>
          <div className="story-hours-axis" aria-hidden="true"><span>0 点</span><span>6 点</span><span>12 点</span><span>18 点</span><span>24 点</span></div>
          {lateNight ? <Lines><p>凌晨 {lateNightLabel()}还有 <b>{formatNumber(lateNight)}</b> 条消息，{name(analytics.lateNight.me >= analytics.lateNight.partner ? 'me' : 'partner')} 更能熬夜</p></Lines> : null}
        </>
      ),
    })
  }

  const starts = analytics.sessionStarters
  const totalStarts = starts.me + starts.partner
  slides.push({
    id: 'balance',
    theme: 'coral',
    content: (
      <>
        <Kicker>这段对话，有来有回</Kicker>
        <Big>{analytics.mineRatio} : {analytics.partnerRatio}</Big>
        <div className="story-split" aria-hidden="true">
          <span style={{ flexGrow: Math.max(1, analytics.mine) }}>{myName}</span>
          <span style={{ flexGrow: Math.max(1, analytics.partner) }}>{partnerName}</span>
        </div>
        <Lines>
          {totalStarts >= 3 ? <p>{name(starts.me >= starts.partner ? 'me' : 'partner')} 更常先开口，占 <b>{Math.round((Math.max(starts.me, starts.partner) / totalStarts) * 100)}%</b></p> : null}
          {analytics.replyMedian.me && analytics.replyMedian.partner ? <p>回一条消息：{myName} <b>{formatMinutes(analytics.replyMedian.me)}</b>，{partnerName} <b>{formatMinutes(analytics.replyMedian.partner)}</b></p> : null}
        </Lines>
      </>
    ),
  })

  if (analytics.longestStreak.days >= 3) {
    slides.push({
      id: 'streak',
      theme: 'gold',
      content: (
        <>
          <Kicker>最长的一次，连续</Kicker>
          <Big unit="天"><AnimatedNumber value={analytics.longestStreak.days} duration={1500} /></Big>
          <Lines>
            <p>每天都有话说，一天都没断过</p>
            <p>{formatLongDate(analytics.longestStreak.start)} — {formatLongDate(analytics.longestStreak.end)}</p>
          </Lines>
        </>
      ),
    })
  }

  const words = language.topWords.slice(0, 7)
  if (words.length >= 4) {
    slides.push({
      id: 'words',
      theme: 'lilac',
      content: (
        <>
          <Kicker>你们最常说的词</Kicker>
          <div className="story-words">
            {words.map((word, index) => (
              <span key={word.word} style={{ fontSize: `${Math.max(26, 76 - index * 9)}px`, animationDelay: `${200 + index * 140}ms` }}>{word.word}</span>
            ))}
          </div>
          <Lines><p>「{words[0].word}」出现在 <b>{formatNumber(words[0].count)}</b> 条消息里</p></Lines>
        </>
      ),
    })
  }

  const sweet = language.phrases.filter((phrase) => phrase.label !== '哈哈' && phrase.mine + phrase.partner > 0).slice(0, 4)
  if (sweet.length) {
    slides.push({
      id: 'sweet',
      theme: 'coral',
      content: (
        <>
          <Kicker>那些说出口的话</Kicker>
          <ul className="story-rows">
            {sweet.map((phrase, index) => (
              <li key={phrase.label} style={{ animationDelay: `${200 + index * 180}ms` }}>
                <strong>{phrase.label.split(' / ').join('、')}</strong>
                <span><b>{formatNumber(phrase.mine + phrase.partner)}</b> 次</span>
                <em>{phrase.mine === phrase.partner ? '一人一半' : `${name(phrase.mine > phrase.partner ? 'me' : 'partner')} 说得更多`}</em>
              </li>
            ))}
          </ul>
        </>
      ),
    })
  }

  if (companion.callSeconds > 0) {
    const longest = media.calls.longest[0]
    const movies = Math.round(companion.callSeconds / 7200)
    slides.push({
      id: 'calls',
      theme: 'lilac',
      content: (
        <>
          <Kicker>除了打字，你们还打了</Kicker>
          <Big unit="电话" long><AnimatedNumber value={companion.callSeconds} format={formatDuration} duration={1800} /></Big>
          <Lines>
            <p>语音通话 <b>{formatDuration(companion.voiceCallSeconds)}</b>，视频通话 <b>{formatDuration(companion.videoCallSeconds)}</b></p>
            {longest ? <p>最长的一通 <b>{formatDuration(longest.seconds)}</b>，在 {formatLongDate(longest.message.date)}</p> : null}
            {movies >= 2 ? <p>差不多是连着看完 <b>{movies}</b> 部电影的时间</p> : null}
          </Lines>
        </>
      ),
    })
  } else if (media.calls.total > 0) {
    slides.push({
      id: 'calls',
      theme: 'lilac',
      content: (
        <>
          <Kicker>除了打字，你们还打了</Kicker>
          <Big unit="次电话"><AnimatedNumber value={media.calls.total} /></Big>
        </>
      ),
    })
  }

  const voiceCount = media.voice.count.me + media.voice.count.partner
  if (voiceCount > 0) {
    const voiceSeconds = media.voice.seconds.me + media.voice.seconds.partner
    slides.push({
      id: 'voice',
      theme: 'teal',
      content: (
        <>
          <Kicker>想听对方的声音时，发了</Kicker>
          <Big unit="条语音"><AnimatedNumber value={voiceCount} duration={1500} /></Big>
          <Lines>
            {voiceSeconds ? <p>加起来 <b>{formatDuration(voiceSeconds)}</b></p> : null}
            <p>{media.voice.count.me === media.voice.count.partner ? '两个人发得一样多' : `${name(media.voice.count.me > media.voice.count.partner ? 'me' : 'partner')} 更爱发语音`}（{myName} {formatNumber(media.voice.count.me)} · {partnerName} {formatNumber(media.voice.count.partner)}）</p>
          </Lines>
        </>
      ),
    })
  }

  const imageCount = media.visual.images.me + media.visual.images.partner
  if (imageCount > 0) {
    slides.push({
      id: 'photos',
      theme: 'gold',
      content: (
        <>
          <Kicker>看到什么都想给对方看，分享了</Kicker>
          <Big unit="张照片"><AnimatedNumber value={imageCount} duration={1500} /></Big>
          <Lines>
            <p>{myName} {formatNumber(media.visual.images.me)} 张，{partnerName} {formatNumber(media.visual.images.partner)} 张</p>
            {media.visual.peakDay ? <p>{formatLongDate(media.visual.peakDay.date)}那天最多，发了 <b>{media.visual.peakDay.count}</b> 张</p> : null}
          </Lines>
        </>
      ),
    })
  }

  if (companion.totalSeconds > 0 && companion.hasDurations) {
    const parts: Array<[string, number]> = [
      ['文字聊天', companion.chatSeconds],
      ['语音通话', companion.voiceCallSeconds],
      ['视频通话', companion.videoCallSeconds],
      ['语音消息', companion.voiceMessageSeconds],
    ]
    slides.push({
      id: 'companion',
      theme: 'night',
      content: (
        <>
          <Kicker>把这些都加在一起</Kicker>
          <Big long><AnimatedNumber value={companion.totalSeconds} format={formatDuration} duration={2000} /></Big>
          <p className="story-sub">你们把这么多时间，给了彼此</p>
          <div className="story-parts">
            {parts.filter(([, seconds]) => seconds > 0).map(([label, seconds], index) => (
              <div key={label} style={{ animationDelay: `${400 + index * 150}ms` }}><span>{label}</span><strong>{formatDuration(seconds)}</strong></div>
            ))}
          </div>
          <Lines><p>平均每个聊天的日子 <b>{formatDuration(companion.perActiveDaySeconds)}</b></p></Lines>
        </>
      ),
    })
  }

  const firsts = milestones.filter((milestone) => ['first', 'phrase', 'call'].includes(milestone.kind)).slice(0, 6)
  if (firsts.length >= 2) {
    slides.push({
      id: 'firsts',
      theme: 'coral',
      content: (
        <>
          <Kicker>那些值得记住的第一次</Kicker>
          <ol className="story-timeline">
            {firsts.map((milestone, index) => (
              <li key={milestone.id} style={{ animationDelay: `${200 + index * 220}ms` }}>
                <time>{formatShortDate(milestone.date)}<small>{milestone.date.slice(0, 4)}</small></time>
                <div>
                  <strong>{milestone.title}</strong>
                  {milestone.quote ? <span>「{milestone.quote.length > 22 ? `${milestone.quote.slice(0, 22)}…` : milestone.quote}」</span> : <span>{milestone.detail}</span>}
                </div>
              </li>
            ))}
          </ol>
        </>
      ),
    })
  }

  slides.push({
    id: 'ending',
    theme: 'teal',
    content: (
      <>
        <Heart className="story-heart ending" size={54} fill="currentColor" aria-hidden="true" />
        <h1 className="story-ending-title">{year ? `${year}，谢谢有你` : '故事还在继续'}</h1>
        <p className="story-sub">{myName} & {partnerName}，下一句话，现在就可以去说。</p>
        {actions}
      </>
    ),
  })

  return slides
}

export default function StoryPage({
  analytics,
  language,
  media,
  companion,
  milestones,
  profile,
  togetherDays,
  year = null,
  previous = null,
  suspended,
  onExit,
  onOpenShare,
}: {
  analytics: ChatAnalytics
  language: LanguageAnalytics | null
  media: MediaAnalytics | null
  companion: Companion
  milestones: Milestone[]
  profile: Profile
  togetherDays: number
  /** The calendar year the recap covers, if it covers exactly one. */
  year?: number | null
  previous?: StoryComparison | null
  /** True while a dialog is open on top of the story. */
  suspended: boolean
  onExit: () => void
  onOpenShare: () => void
}) {
  const [index, setIndex] = useState(0)
  const [paused, setPaused] = useState(() => !motionEnabled())
  const remaining = useRef(SLIDE_MS)
  /** The slide the running timer belongs to, so leaving a slide doesn't shorten the next one. */
  const shown = useRef(0)
  const ready = Boolean(language && media)

  const restart = useCallback(() => {
    remaining.current = SLIDE_MS
    shown.current = 0
    setIndex(0)
    setPaused(!motionEnabled())
  }, [])

  const slides = useMemo(() => {
    if (!language || !media) return []
    const actions = (
      <div className="story-actions">
        <button type="button" className="story-button primary" onClick={onOpenShare}><ImageDown size={16} /> 生成纪念卡片</button>
        <button type="button" className="story-button" onClick={restart}><RotateCcw size={15} /> 再看一遍</button>
        <button type="button" className="story-button" onClick={onExit}><LayoutDashboard size={15} /> 回到总览</button>
      </div>
    )
    return buildSlides({ analytics, language, media, companion, milestones, profile, togetherDays, year, previous, actions })
  }, [analytics, language, media, companion, milestones, profile, togetherDays, year, previous, onOpenShare, onExit, restart])

  const last = slides.length - 1
  const isLast = index >= last
  const halted = paused || suspended || !ready || isLast

  const go = useCallback((next: number) => {
    const target = Math.min(Math.max(0, next), Math.max(0, last))
    remaining.current = SLIDE_MS
    shown.current = target
    setIndex(target)
  }, [last])

  // auto-advance, keeping the time already spent on a slide when pausing
  useEffect(() => {
    if (halted) return
    const started = performance.now()
    const timer = window.setTimeout(() => go(index + 1), remaining.current)
    return () => {
      window.clearTimeout(timer)
      if (shown.current === index) remaining.current = Math.max(400, remaining.current - (performance.now() - started))
    }
  }, [halted, index, go])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (suspended) return
      if (event.key === 'Escape') onExit()
      else if (event.key === 'ArrowRight' || event.key === 'PageDown') go(index + 1)
      else if (event.key === 'ArrowLeft' || event.key === 'PageUp') go(index - 1)
      else if (event.key === ' ') {
        event.preventDefault()
        setPaused((current) => !current)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [go, index, onExit, suspended])

  // the story covers the page; keep the page behind it from scrolling
  useEffect(() => {
    const previous = document.documentElement.style.overflow
    document.documentElement.style.overflow = 'hidden'
    return () => { document.documentElement.style.overflow = previous }
  }, [])

  const slide = slides[Math.min(index, Math.max(0, last))]
  const theme: Theme = slide?.theme ?? 'teal'

  return (
    <div className={`story ${halted ? 'is-paused' : ''}`} role="dialog" aria-modal="true" aria-label="回顾故事">
      {THEMES.map((item) => <div key={item} className={`story-bg theme-${item} ${item === theme ? 'active' : ''}`} aria-hidden="true" />)}
      <div className="story-glow" aria-hidden="true"><span /><span /></div>

      <div className="story-progress" aria-hidden="true">
        {slides.map((item, itemIndex) => (
          <span key={item.id} className={itemIndex < index ? 'done' : itemIndex === index ? 'active' : ''}>
            <i key={`${item.id}-${itemIndex === index ? index : 'idle'}`} style={{ animationDuration: `${SLIDE_MS}ms` }} />
          </span>
        ))}
      </div>

      <header className="story-top">
        <span className="story-brand"><Heart size={14} fill="currentColor" aria-hidden="true" /> {profile.myName} & {profile.partnerName}</span>
        <div className="story-controls">
          {ready && !isLast ? (
            <button type="button" aria-label={paused ? '继续播放' : '暂停'} onClick={() => setPaused((current) => !current)}>
              {paused ? <Play size={16} fill="currentColor" /> : <Pause size={16} fill="currentColor" />}
            </button>
          ) : null}
          <button type="button" aria-label="退出回顾" onClick={onExit}><X size={18} /></button>
        </div>
      </header>

      {ready && slide ? (
        <>
          <button type="button" className="story-nav prev" aria-label="上一页" disabled={index === 0} onClick={() => go(index - 1)}><ChevronLeft size={26} /></button>
          <button type="button" className="story-nav next" aria-label="下一页" disabled={isLast} onClick={() => go(index + 1)}><ChevronRight size={26} /></button>
          <main className={`story-stage slide-${slide.id}`} key={`${slide.id}-${index}`} aria-live="polite">
            {slide.content}
          </main>
          <footer className="story-hint">
            <span>{index + 1} / {slides.length}</span>
            <span className="story-keys">← → 翻页 · 空格暂停 · Esc 退出</span>
          </footer>
        </>
      ) : (
        <main className="story-stage" role="status">
          <span className="skeleton-spinner" aria-hidden="true" />
          <p className="story-sub">正在准备你们的故事…</p>
        </main>
      )}
    </div>
  )
}
