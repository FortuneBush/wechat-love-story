import { Heart } from 'lucide-react'
import { useEffect } from 'react'
import { formatLongDate, formatNumber } from '../lib/format'
import type { Insight } from '../lib/insights'
import type { MediaAnalytics } from '../lib/media'
import type { Trends } from '../lib/trends'
import { daysBetween, toDateString } from '../lib/time'
import type { ChatAnalytics, LanguageAnalytics, Milestone, Profile } from '../types'
import LanguagePage from './LanguagePage'
import MediaPage from './MediaPage'
import MomentsPage from './MomentsPage'
import TrendsPage from './TrendsPage'
import OverviewPage from './OverviewPage'
import RhythmPage from './RhythmPage'

declare global {
  interface Window {
    /** Set once every chart has had time to draw; the PDF exporter waits for it. */
    __PRINT_READY__?: boolean
  }
}

const noop = () => {}

/**
 * All analysis pages stacked for printing (`#/print`). Used by `npm run snapshot -- --pdf`
 * and also works with the browser's own "Print → Save as PDF".
 */
export default function PrintReport({
  analytics,
  previous,
  language,
  media,
  trends,
  milestones,
  insights,
  profile,
  firstDate,
  lastDate,
  totalMessages,
}: {
  analytics: ChatAnalytics
  previous: { total: number; averagePerDay: number; label?: string } | null
  language: LanguageAnalytics
  media: MediaAnalytics | null
  trends: Trends
  milestones: Milestone[]
  insights: Insight[]
  profile: Profile
  firstDate: string
  lastDate: string
  totalMessages: number
}) {
  useEffect(() => {
    window.__PRINT_READY__ = false
    // recharts animates for ~1.5 s after mount
    const timer = window.setTimeout(() => { window.__PRINT_READY__ = true }, 2600)
    return () => window.clearTimeout(timer)
  }, [])

  const togetherStart = profile.anniversary || firstDate
  const togetherDays = togetherStart ? daysBetween(togetherStart, toDateString(new Date())) + 1 : undefined
  const isPartial = analytics.rangeStart !== firstDate || analytics.rangeEnd !== lastDate
  const rangeCaption = (
    <span className="print-range">分析区间：{formatLongDate(analytics.rangeStart)} — {formatLongDate(analytics.rangeEnd)}</span>
  )

  return (
    <div className="print-report">
      <section className="print-cover">
        <div className="print-cover-mark"><Heart size={26} fill="currentColor" aria-hidden="true" /></div>
        <div className="eyebrow">关系档案 · WECHAT LOVE STORY</div>
        <h1>{profile.myName} & {profile.partnerName}</h1>
        <p className="print-cover-sub">{isPartial ? '我们的聊天档案 · 阶段报告' : '我们的聊天档案'}</p>
        <dl className="print-cover-facts">
          <div><dt>{isPartial ? '分析区间' : '时间跨度'}</dt><dd>{formatLongDate(analytics.rangeStart)} — {formatLongDate(analytics.rangeEnd)}</dd></div>
          <div><dt>{isPartial ? '区间内消息' : '消息总数'}</dt><dd>{formatNumber(analytics.totalMessages)} 条</dd></div>
          <div><dt>有聊天的日子</dt><dd>{formatNumber(analytics.activeDays)} 天</dd></div>
          <div><dt>生成时间</dt><dd>{formatLongDate(new Date().toISOString().slice(0, 10))}</dd></div>
        </dl>
        <p className="print-cover-note">
          {isPartial ? `完整档案自 ${formatLongDate(firstDate)} 起共 ${formatNumber(totalMessages)} 条消息；「关键时刻」一章按完整档案整理。` : null}
          本报告由「关系档案」在本地生成，聊天内容未经过任何服务器。
        </p>
      </section>

      <section className="print-section">
        <OverviewPage analytics={analytics} previous={previous} profile={profile} insights={insights} controls={rangeCaption} togetherDays={togetherDays} companion={trends.companion} onOpenReplay={noop} />
      </section>
      {trends.periods.length >= 2 ? (
        <section className="print-section">
          <TrendsPage trends={trends} profile={profile} controls={rangeCaption} onOpenReplay={noop} />
        </section>
      ) : null}
      <section className="print-section">
        <RhythmPage analytics={analytics} profile={profile} controls={rangeCaption} onOpenReplay={noop} />
      </section>
      <section className="print-section">
        <LanguagePage analytics={analytics} language={language} profile={profile} controls={rangeCaption} onSearch={noop} onOpenReplay={noop} />
      </section>
      {media?.hasAnything ? (
        <section className="print-section">
          <MediaPage media={media} profile={profile} controls={rangeCaption} onOpenReplay={noop} />
        </section>
      ) : null}
      <section className="print-section">
        <MomentsPage milestones={milestones} profile={profile} firstDate={firstDate} lastDate={lastDate} totalMessages={totalMessages} onOpenReplay={noop} />
      </section>
    </div>
  )
}
