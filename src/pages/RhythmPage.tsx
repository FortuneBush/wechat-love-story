import { Activity, CalendarRange, Flame, Hourglass, MessagesSquare, Moon, Timer } from 'lucide-react'
import type { ReactNode } from 'react'
import { AnimatedNumber } from '../components/motion'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { CalendarHeatmap, WeekHourHeatmap } from '../components/Heatmaps'
import { COLORS, EmptyState, MetricCard, PageIntro, PanelHeading, SplitBar, axisTick, tooltipStyle } from '../components/ui'
import { formatMinutes, formatNumber, formatShortDate } from '../lib/format'
import type { ChatAnalytics, Profile } from '../types'
import { gapLabel, lateNightLabel } from '../lib/analytics'

export default function RhythmPage({
  analytics,
  profile,
  controls,
  onOpenReplay,
}: {
  analytics: ChatAnalytics
  profile: Profile
  controls: ReactNode
  onOpenReplay: (target: { messageId?: string; date?: string }) => void
}) {
  const names = { me: profile.myName, partner: profile.partnerName }
  const nameOf = (key: string) => (key === 'mine' ? names.me : names.partner)
  const session = analytics.longestSession
  const sessionMinutes = session ? Math.round((session.endTs - session.startTs) / 60_000) : 0
  const perSession = analytics.sessions ? Math.round(analytics.totalMessages / analytics.sessions) : 0
  const fasterReplier = analytics.replyMedian.me && analytics.replyMedian.partner
    ? analytics.replyMedian.me <= analytics.replyMedian.partner ? names.me : names.partner
    : null

  if (!analytics.totalMessages) {
    return (
      <div className="page-content">
        <PageIntro eyebrow="互动节奏" icon={Activity} title="你们的聊天，有自己的作息表。" description="换一个分析区间试试。" controls={controls} />
        <EmptyState />
      </div>
    )
  }

  return (
    <div className="page-content">
      <PageIntro
        eyebrow="互动节奏"
        icon={Activity}
        title="你们的聊天，有自己的作息表。"
        description="哪几天聊得最多、一周里什么时候最热闹、回复有多快，以及每一次对话是怎么开始、怎么结束的。"
        controls={controls}
      />

      <section className="metric-grid" aria-label="节奏指标">
        <MetricCard accent="mint" icon={MessagesSquare} label="对话次数" value={<AnimatedNumber value={analytics.sessions} />} context={<>平均每次 <span className="metric-neutral">{perSession}</span> 条消息</>} />
        <MetricCard accent="coral" icon={Flame} label="最长连续聊天" value={<><AnimatedNumber value={analytics.longestStreak.days} /> 天</>} context={analytics.longestStreak.start ? <>{formatShortDate(analytics.longestStreak.start)} — {formatShortDate(analytics.longestStreak.end)}</> : '暂无'} />
        <MetricCard accent="gold" icon={Hourglass} label="最长一次沉默" value={<><AnimatedNumber value={analytics.longestSilence.days} /> 天</>} context={analytics.longestSilence.days ? <>{formatShortDate(analytics.longestSilence.start)} — {formatShortDate(analytics.longestSilence.end)}</> : '每天都有聊天'} />
        <MetricCard accent="lilac" icon={Moon} label="凌晨消息" value={<AnimatedNumber value={analytics.lateNight.me + analytics.lateNight.partner} />} context={<>{lateNightLabel()} · {names.me} {analytics.lateNight.me} / {names.partner} {analytics.lateNight.partner}</>} />
      </section>

      <section className="panel calendar-panel">
        <PanelHeading
          eyebrow="01 · 聊天日历"
          title="每一天的聊天热度"
          description="一格是一天，颜色越深聊得越多。点击任意一天，直接打开当天的聊天回放。"
          action={<span className="panel-badge"><CalendarRange size={13} /> {analytics.activeDays} / {analytics.spanDays} 天</span>}
        />
        <CalendarHeatmap daily={analytics.daily} names={names} onSelectDate={(date) => onOpenReplay({ date })} />
      </section>

      <section className="lower-grid rhythm-grid">
        <article className="panel">
          <PanelHeading eyebrow="02 · 一周作息" title="一周里，你们什么时候在聊天" description="横轴是 24 小时，纵轴是周一到周日。" />
          <WeekHourHeatmap matrix={analytics.weekHour} />
        </article>

        <article className="panel">
          <PanelHeading eyebrow="03 · 星期分布" title="哪一天话最多" description="按星期汇总两个人的消息。" />
          <div className="chart-container weekday-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.weekday} layout="vertical" margin={{ top: 4, right: 8, left: -12, bottom: 0 }}>
                <CartesianGrid horizontal={false} stroke={COLORS.grid} strokeDasharray="3 5" />
                <XAxis type="number" axisLine={false} tickLine={false} tick={{ ...axisTick, fontSize: 10 }} />
                <YAxis type="category" dataKey="label" axisLine={false} tickLine={false} tick={axisTick} width={46} />
                <Tooltip cursor={{ fill: '#f2f4ef' }} {...tooltipStyle} formatter={(value, name) => [`${value} 条`, nameOf(String(name))]} />
                <Bar dataKey="mine" stackId="w" fill={COLORS.teal} barSize={14} />
                <Bar dataKey="partner" stackId="w" fill={COLORS.coral} radius={[0, 4, 4, 0]} barSize={14} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </article>
      </section>

      <section className="lower-grid rhythm-grid">
        <article className="panel">
          <PanelHeading
            eyebrow="04 · 回复速度"
            title={fasterReplier ? `${fasterReplier} 回得更快一些` : '回复速度'}
            description="对方说完后，多久接上下一句。只统计同一次对话里的回复。"
            action={<span className="panel-badge"><Timer size={13} /> 中位数</span>}
          />
          <div className="reply-medians">
            <div className="reply-median mine"><span>{names.me}</span><strong>{formatMinutes(analytics.replyMedian.me)}</strong></div>
            <div className="reply-median partner"><span>{names.partner}</span><strong>{formatMinutes(analytics.replyMedian.partner)}</strong></div>
          </div>
          <div className="chart-container reply-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics.replyBuckets} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={COLORS.grid} strokeDasharray="3 5" />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ ...axisTick, fontSize: 10 }} />
                <YAxis axisLine={false} tickLine={false} tick={{ ...axisTick, fontSize: 10 }} width={40} />
                <Tooltip cursor={{ fill: '#f2f4ef' }} {...tooltipStyle} formatter={(value, name) => [`${value} 次`, nameOf(String(name))]} />
                <Legend iconType="circle" iconSize={7} formatter={(value) => <span className="chart-legend-text">{nameOf(String(value))}</span>} />
                <Bar dataKey="mine" fill={COLORS.teal} radius={[4, 4, 0, 0]} maxBarSize={26} />
                <Bar dataKey="partner" fill={COLORS.coral} radius={[4, 4, 0, 0]} maxBarSize={26} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </article>

        <article className="panel">
          <PanelHeading eyebrow="05 · 对话结构" title="每一次对话的开头和结尾" description={`沉默 ${gapLabel()}以上再开口，算作一次新的对话。`} />
          <div className="conversation-stats">
            <StatRow label="先开口" mine={analytics.sessionStarters.me} partner={analytics.sessionStarters.partner} names={names} unit="次" />
            <StatRow label="说最后一句" mine={analytics.sessionEnders.me} partner={analytics.sessionEnders.partner} names={names} unit="次" />
            <StatRow label="凌晨消息" mine={analytics.lateNight.me} partner={analytics.lateNight.partner} names={names} unit="条" />
            <StatRow label="文字字数" mine={analytics.chars.me} partner={analytics.chars.partner} names={names} unit="字" />
            {analytics.types.call.me + analytics.types.call.partner ? (
              <StatRow label="发起通话" mine={analytics.types.call.me} partner={analytics.types.call.partner} names={names} unit="次" />
            ) : null}
          </div>
          {session ? (
            <button type="button" className="longest-session" onClick={() => onOpenReplay({ messageId: session.startId })}>
              <span className="metric-icon gold"><Flame size={15} /></span>
              <div>
                <strong>聊得最久的一次：{formatNumber(session.count)} 条，{formatMinutes(sessionMinutes)}</strong>
                <span>{new Date(session.startTs).toLocaleString('zh-CN', { month: 'long', day: 'numeric', hour: '2-digit', minute: '2-digit' })} 由 {names[session.starter]} 开启 · 点击回放</span>
              </div>
            </button>
          ) : null}
        </article>
      </section>
    </div>
  )
}

function StatRow({ label, mine, partner, names, unit }: { label: string; mine: number; partner: number; names: { me: string; partner: string }; unit: string }) {
  return (
    <div className="stat-row">
      <div className="stat-row-head">
        <span>{label}</span>
        <span className="stat-row-values"><b className="mint-text">{names.me} {formatNumber(mine)}</b> · <b className="coral-text">{names.partner} {formatNumber(partner)}</b> {unit}</span>
      </div>
      <SplitBar mine={mine} partner={partner} />
    </div>
  )
}
