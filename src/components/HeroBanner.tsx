import { CalendarHeart, Heart, MessageCircle, PhoneCall, Play, Sparkles } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import type { DailyStat, Profile } from '../types'
import { formatDuration } from '../lib/media'
import { AnimatedNumber } from './motion'

/** Turns the daily message counts into a smooth skyline along the bottom of the banner. */
function buildSkyline(daily: DailyStat[], width = 1000, height = 110) {
  if (daily.length < 2) return ''
  const bucketCount = Math.min(64, daily.length)
  const size = daily.length / bucketCount
  const buckets = Array.from({ length: bucketCount }, (_, index) => {
    const slice = daily.slice(Math.floor(index * size), Math.max(Math.floor(index * size) + 1, Math.floor((index + 1) * size)))
    return slice.reduce((sum, day) => sum + day.total, 0) / slice.length
  })
  const max = Math.max(1, ...buckets)
  const points = buckets.map((value, index) => ({
    x: (index / (bucketCount - 1)) * width,
    y: height - 6 - Math.sqrt(value / max) * (height - 22),
  }))
  let path = `M0,${height} L${points[0].x},${points[0].y}`
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1]
    const current = points[index]
    const middle = (previous.x + current.x) / 2
    path += ` C${middle},${previous.y} ${middle},${current.y} ${current.x},${current.y}`
  }
  return `${path} L${width},${height} Z`
}

const hearts = [
  { left: '6%', size: 14, delay: 0, duration: 13 },
  { left: '17%', size: 9, delay: 4.5, duration: 16 },
  { left: '31%', size: 12, delay: 8, duration: 14 },
  { left: '46%', size: 8, delay: 2, duration: 18 },
  { left: '58%', size: 15, delay: 6.5, duration: 15 },
  { left: '71%', size: 10, delay: 10, duration: 17 },
  { left: '83%', size: 13, delay: 1.5, duration: 14 },
  { left: '93%', size: 9, delay: 7.5, duration: 19 },
]

export default function HeroBanner({
  profile,
  daily,
  totalMessages,
  activeDays,
  togetherDays,
  callSeconds = 0,
  controls,
  onPlayStory,
  storyLabel = '播放回顾故事',
}: {
  profile: Profile
  daily: DailyStat[]
  totalMessages: number
  activeDays: number
  togetherDays?: number
  callSeconds?: number
  controls: ReactNode
  /** Opens the full-screen recap; omitted in the print view. */
  onPlayStory?: () => void
  storyLabel?: string
}) {
  const skyline = useMemo(() => buildSkyline(daily), [daily])

  return (
    <section className="hero-banner">
      <div className="hero-aurora" aria-hidden="true">
        <span className="aurora-blob one" />
        <span className="aurora-blob two" />
        <span className="aurora-blob three" />
      </div>
      <div className="hero-hearts" aria-hidden="true">
        {hearts.map((heart, index) => (
          <Heart
            key={index}
            size={heart.size}
            fill="currentColor"
            style={{ left: heart.left, animationDelay: `${heart.delay}s`, animationDuration: `${heart.duration}s` }}
          />
        ))}
      </div>
      {skyline ? (
        <svg className="hero-skyline" viewBox="0 0 1000 110" preserveAspectRatio="none" aria-hidden="true">
          <defs>
            <linearGradient id="skylineFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.22" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0.02" />
            </linearGradient>
          </defs>
          <path d={skyline} fill="url(#skylineFill)" />
        </svg>
      ) : null}

      <div className="hero-banner-main">
        <div className="eyebrow"><Sparkles size={14} aria-hidden="true" /> 关系分析工作台</div>
        <h1>
          <span>{profile.myName}</span>
          <Heart className="hero-heartbeat" size={30} fill="currentColor" aria-hidden="true" />
          <span>{profile.partnerName}</span>
        </h1>
        <p>把你们的聊天，读成一段关系的节奏。</p>
        <div className="hero-stats">
          {togetherDays ? (
            <div>
              <CalendarHeart size={15} aria-hidden="true" />
              <span>{profile.anniversary ? '在一起' : '认识'}</span>
              <strong><AnimatedNumber value={togetherDays} /></strong>
              <span>天</span>
            </div>
          ) : null}
          <div>
            <MessageCircle size={15} aria-hidden="true" />
            <span>说了</span>
            <strong><AnimatedNumber value={totalMessages} /></strong>
            <span>句话</span>
          </div>
          <div>
            <Heart size={15} aria-hidden="true" />
            <span>聊了</span>
            <strong><AnimatedNumber value={activeDays} /></strong>
            <span>天</span>
          </div>
          {callSeconds > 0 ? (
            <div>
              <PhoneCall size={15} aria-hidden="true" />
              <span>通话</span>
              <strong><AnimatedNumber value={callSeconds} format={formatDuration} /></strong>
            </div>
          ) : null}
        </div>
        {onPlayStory ? (
          <button type="button" className="story-launch" onClick={onPlayStory}>
            <span className="story-launch-icon"><Play size={14} fill="currentColor" aria-hidden="true" /></span>
            {storyLabel}
          </button>
        ) : null}
      </div>
      <div className="hero-banner-side hero-controls">{controls}</div>
    </section>
  )
}
