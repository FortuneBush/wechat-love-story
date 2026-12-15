import { Flame, Heart, HeartHandshake, LineChart as LineChartIcon, PhoneCall, Zap } from 'lucide-react'
import type { ReactNode } from 'react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { COLORS, EmptyState, MetricCard, PageIntro, PanelHeading, axisTick, tooltipStyle } from '../components/ui'
import { formatNumber } from '../lib/format'
import { formatDuration } from '../lib/media'
import type { TrendPeriod, Trends } from '../lib/trends'
import type { Profile } from '../types'
import { gapLabel } from '../lib/analytics'

export const COMPANION_COLORS = {
  chat: '#4f9785',
  voiceCall: COLORS.lilac,
  videoCall: COLORS.gold,
  voiceMessage: '#e9a08c',
}

const companionSeries: Array<{ key: keyof TrendPeriod; label: string; color: string }> = [
  { key: 'chatHours', label: '文字聊天', color: COMPANION_COLORS.chat },
  { key: 'voiceCallHours', label: '语音通话', color: COMPANION_COLORS.voiceCall },
  { key: 'videoCallHours', label: '视频通话', color: COMPANION_COLORS.videoCall },
  { key: 'voiceMessageHours', label: '语音消息', color: COMPANION_COLORS.voiceMessage },
]

function seconds(value: number) {
  if (!value) return '—'
  return value < 60 ? `${Math.round(value)} 秒` : formatDuration(value)
}

/** The period with the largest value, ignoring empty ones. */
function best(periods: TrendPeriod[], pick: (period: TrendPeriod) => number, smallest = false) {
  const candidates = periods.filter((period) => pick(period) > 0)
  if (!candidates.length) return null
  return candidates.reduce((winner, period) => ((smallest ? pick(period) < pick(winner) : pick(period) > pick(winner)) ? period : winner))
}

export default function TrendsPage({
  trends,
  profile,
  controls,
  onOpenReplay,
}: {
  trends: Trends
  profile: Profile
  controls: ReactNode
  onOpenReplay: (target: { date?: string }) => void
}) {
  const names = { me: profile.myName, partner: profile.partnerName }
  const { periods, unit } = trends
  const unitName = unit === 'week' ? '周' : '月'
  const nameOf = (key: string) => (/mine|Mine/.test(key) ? names.me : names.partner)

  const intro = (
    <PageIntro
      eyebrow="变化趋势"
      icon={LineChartIcon}
      title="这段关系，是怎么一点点变化的。"
      description={`把每个${unitName}拆开来看：聊了多少、说了多少情话、回得多快、谁更主动，以及花在彼此身上的时间。`}
      controls={controls}
    />
  )

  if (periods.length < 2) {
    return (
      <div className="page-content">
        {intro}
        <EmptyState label={`当前区间只有一个${unitName}的数据，把分析区间放大一些就能看到变化`} />
      </div>
    )
  }

  const replyAverage = (period: TrendPeriod) => (period.replyMine && period.replyPartner ? (period.replyMine + period.replyPartner) / 2 : 0)
  const closest = best(periods, (period) => period.companionSeconds)
  const sweetest = best(periods, (period) => period.sweetMine + period.sweetPartner)
  const fastest = best(periods, replyAverage, true)
  const mostCalls = best(periods, (period) => period.voiceCallSeconds + period.videoCallSeconds)
  const hasCompanionExtras = periods.some((period) => period.voiceCallSeconds + period.videoCallSeconds + period.voiceMessageSeconds > 0)
  const hasSweet = Boolean(sweetest)
  const replyData = periods.map((period) => ({ label: period.label, replyMine: period.replyMine || null, replyPartner: period.replyPartner || null }))
  const columnMax = {
    messages: Math.max(...periods.map((period) => period.messages)),
    sweet: Math.max(...periods.map((period) => period.sweetMine + period.sweetPartner)),
    companion: Math.max(...periods.map((period) => period.companionSeconds)),
    calls: Math.max(...periods.map((period) => period.voiceCallSeconds + period.videoCallSeconds)),
  }
  const shade = (value: number, max: number) => ({ ['--heat' as string]: max > 0 ? Math.min(1, value / max) : 0 })

  return (
    <div className="page-content">
      {intro}

      <section className="metric-grid" aria-label="趋势摘要">
        <MetricCard accent="mint" icon={HeartHandshake} label={`陪伴最多的一${unitName}`} value={closest?.label ?? '暂无'} context={closest ? <>花在彼此身上 <span className="metric-neutral">{formatDuration(closest.companionSeconds)}</span></> : '等待数据'} />
        <MetricCard accent="coral" icon={Heart} label={`情话最多的一${unitName}`} value={sweetest?.label ?? '暂无'} context={sweetest ? <>想你 · 爱你 · 喜欢你 · 抱抱 共 <span className="metric-neutral">{formatNumber(sweetest.sweetMine + sweetest.sweetPartner)}</span> 次</> : '还没有出现'} />
        <MetricCard accent="gold" icon={Zap} label={`回复最快的一${unitName}`} value={fastest?.label ?? '暂无'} context={fastest ? <>中位时长 {names.me} {seconds(fastest.replyMine)} · {names.partner} {seconds(fastest.replyPartner)}</> : '回复数据太少'} />
        <MetricCard accent="lilac" icon={PhoneCall} label={`通话最久的一${unitName}`} value={mostCalls?.label ?? '暂无'} context={mostCalls ? <>一共 <span className="metric-neutral">{formatDuration(mostCalls.voiceCallSeconds + mostCalls.videoCallSeconds)}</span></> : '没有带时长的通话'} />
      </section>

      <section className="panel trends-wide">
        <PanelHeading
          eyebrow="01 · 聊天量"
          title={`每${unitName}说了多少话`}
          description="柱子是两个人的消息数，折线是有聊天的日子里平均每天多少条。"
          action={<span className="panel-badge"><Flame size={13} /> 峰值 {best(periods, (period) => period.messages)?.label}</span>}
        />
        <div className="chart-container trend-chart">
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={periods} margin={{ top: 10, right: 0, left: -8, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke={COLORS.grid} strokeDasharray="3 5" />
              <XAxis dataKey="label" axisLine={false} tickLine={false} tick={axisTick} minTickGap={14} />
              <YAxis yAxisId="left" axisLine={false} tickLine={false} tick={axisTick} width={50} />
              <YAxis yAxisId="right" orientation="right" axisLine={false} tickLine={false} tick={axisTick} width={40} />
              <Tooltip
                cursor={{ fill: '#f2f4ef' }}
                {...tooltipStyle}
                formatter={(value, name) => [name === 'perActiveDay' ? `${value} 条 / 天` : `${formatNumber(Number(value))} 条`, name === 'perActiveDay' ? '活跃日均' : nameOf(String(name))]}
              />
              <Bar yAxisId="left" dataKey="mine" stackId="m" fill={COLORS.teal} maxBarSize={40} animationDuration={900} />
              <Bar yAxisId="left" dataKey="partner" stackId="m" fill={COLORS.coral} radius={[5, 5, 0, 0]} maxBarSize={40} animationDuration={900} />
              <Line yAxisId="right" type="monotone" dataKey="perActiveDay" stroke={COLORS.gold} strokeWidth={2.4} dot={{ r: 3, fill: COLORS.gold, strokeWidth: 0 }} animationDuration={1100} />
            </ComposedChart>
          </ResponsiveContainer>
        </div>
      </section>

      <section className="lower-grid media-pair">
        <article className="panel">
          <PanelHeading eyebrow="02 · 陪伴时间" title="花在彼此身上的时间" description="文字聊天、语音消息和接通的通话，单位是小时。" action={<HeartHandshake size={18} className="heading-icon" aria-hidden="true" />} />
          <div className="chart-container reply-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={periods} margin={{ top: 8, right: 4, left: -14, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={COLORS.grid} strokeDasharray="3 5" />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ ...axisTick, fontSize: 10 }} minTickGap={12} />
                <YAxis axisLine={false} tickLine={false} tick={{ ...axisTick, fontSize: 10 }} width={42} tickFormatter={(value: number) => `${value}时`} />
                <Tooltip cursor={{ fill: '#f2f4ef' }} {...tooltipStyle} formatter={(value, name) => [formatDuration(Number(value) * 3600), companionSeries.find((series) => series.key === name)?.label ?? String(name)]} />
                <Legend iconType="circle" iconSize={7} formatter={(value) => <span className="chart-legend-text">{companionSeries.find((series) => series.key === value)?.label}</span>} />
                {companionSeries.filter((series) => series.key === 'chatHours' || hasCompanionExtras).map((series, index, list) => (
                  <Bar key={series.key} dataKey={series.key} stackId="c" fill={series.color} radius={index === list.length - 1 ? [5, 5, 0, 0] : undefined} maxBarSize={36} animationDuration={900} />
                ))}
              </BarChart>
            </ResponsiveContainer>
          </div>
        </article>

        <article className="panel">
          <PanelHeading eyebrow="03 · 情话" title="想你、爱你，说得越来越多了吗" description="包含「想你 / 爱你 / 喜欢你 / 抱抱」的消息条数。" action={<Heart size={18} className="heading-icon" aria-hidden="true" />} />
          {hasSweet ? (
            <div className="chart-container reply-chart">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={periods} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={COLORS.grid} strokeDasharray="3 5" />
                  <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ ...axisTick, fontSize: 10 }} minTickGap={12} />
                  <YAxis axisLine={false} tickLine={false} tick={{ ...axisTick, fontSize: 10 }} width={40} allowDecimals={false} />
                  <Tooltip cursor={{ fill: '#f2f4ef' }} {...tooltipStyle} formatter={(value, name) => [`${value} 次`, nameOf(String(name))]} />
                  <Legend iconType="circle" iconSize={7} formatter={(value) => <span className="chart-legend-text">{nameOf(String(value))}</span>} />
                  <Bar dataKey="sweetMine" fill={COLORS.teal} radius={[4, 4, 0, 0]} maxBarSize={22} animationDuration={900} />
                  <Bar dataKey="sweetPartner" fill={COLORS.coral} radius={[4, 4, 0, 0]} maxBarSize={22} animationDuration={900} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <EmptyState label="这段时间还没有出现这些词" />}
        </article>
      </section>

      <section className="lower-grid media-pair">
        <article className="panel">
          <PanelHeading eyebrow="04 · 回复速度" title="回得越来越快了吗" description="同一次对话里的回复中位时长，单位是秒；越低越快。" action={<Zap size={18} className="heading-icon" aria-hidden="true" />} />
          <div className="chart-container reply-chart">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={replyData} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={COLORS.grid} strokeDasharray="3 5" />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ ...axisTick, fontSize: 10 }} minTickGap={12} />
                <YAxis axisLine={false} tickLine={false} tick={{ ...axisTick, fontSize: 10 }} width={42} tickFormatter={(value: number) => `${value}秒`} />
                <Tooltip {...tooltipStyle} formatter={(value, name) => [seconds(Number(value)), nameOf(String(name))]} />
                <Legend iconType="circle" iconSize={7} formatter={(value) => <span className="chart-legend-text">{nameOf(String(value))}</span>} />
                <Line type="monotone" dataKey="replyMine" stroke={COLORS.teal} strokeWidth={2.4} dot={{ r: 3, fill: COLORS.teal, strokeWidth: 0 }} connectNulls animationDuration={1100} />
                <Line type="monotone" dataKey="replyPartner" stroke={COLORS.coral} strokeWidth={2.4} dot={{ r: 3, fill: COLORS.coral, strokeWidth: 0 }} connectNulls animationDuration={1100} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </article>

        <article className="panel">
          <PanelHeading eyebrow="05 · 主动性" title="谁更常先开口" description={`沉默 ${gapLabel()}后的第一句话里，${names.me} 说的占多少；50% 表示一人一半。`} />
          <div className="chart-container reply-chart">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={periods} margin={{ top: 8, right: 8, left: -14, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={COLORS.grid} strokeDasharray="3 5" />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ ...axisTick, fontSize: 10 }} minTickGap={12} />
                <YAxis domain={[0, 100]} ticks={[0, 25, 50, 75, 100]} axisLine={false} tickLine={false} tick={{ ...axisTick, fontSize: 10 }} width={42} tickFormatter={(value: number) => `${value}%`} />
                <ReferenceLine y={50} stroke="#b9c3ba" strokeDasharray="4 4" />
                <Tooltip {...tooltipStyle} formatter={(value) => [`${names.me} ${value}% · ${names.partner} ${100 - Number(value)}%`, '先开口']} />
                <Line type="monotone" dataKey="myStartShare" stroke={COLORS.lilac} strokeWidth={2.4} dot={{ r: 3, fill: COLORS.lilac, strokeWidth: 0 }} connectNulls animationDuration={1100} />
              </LineChart>
            </ResponsiveContainer>
          </div>
          <div className="share-axis"><span className="coral-text">↓ {names.partner} 更主动</span><span className="mint-text">{names.me} 更主动 ↑</span></div>
        </article>
      </section>

      <section className="panel trends-table-panel">
        <PanelHeading eyebrow={`06 · ${unitName}度对比`} title={`一张表看完每个${unitName}`} description="颜色越深数值越高；点击任意一行，回到那段时间的聊天。" />
        <div className="trends-table-wrap">
          <table className="trends-table">
            <thead>
              <tr>
                <th>{unit === 'week' ? '周（起始日）' : '月份'}</th>
                <th>消息</th>
                <th>聊天天数</th>
                <th>日均</th>
                <th>情话</th>
                <th>回复 {names.me} / {names.partner}</th>
                <th>{names.me} 先开口</th>
                <th>通话</th>
                <th>陪伴时间</th>
              </tr>
            </thead>
            <tbody>
              {periods.map((period) => {
                const callSeconds = period.voiceCallSeconds + period.videoCallSeconds
                return (
                  <tr key={period.key} onClick={() => onOpenReplay({ date: period.start })} tabIndex={0} onKeyDown={(event) => event.key === 'Enter' && onOpenReplay({ date: period.start })}>
                    <th scope="row">{period.label}</th>
                    <td className="heat mint" style={shade(period.messages, columnMax.messages)}>{formatNumber(period.messages)}</td>
                    <td>{period.activeDays}</td>
                    <td>{formatNumber(period.perActiveDay)}</td>
                    <td className="heat coral" style={shade(period.sweetMine + period.sweetPartner, columnMax.sweet)}>{period.sweetMine + period.sweetPartner || '—'}</td>
                    <td>{period.replyMine || period.replyPartner ? `${seconds(period.replyMine)} / ${seconds(period.replyPartner)}` : '—'}</td>
                    <td>{period.myStartShare === null ? '—' : `${period.myStartShare}%`}</td>
                    <td className="heat lilac" style={shade(callSeconds, columnMax.calls)}>{callSeconds ? formatDuration(callSeconds) : period.calls ? `${period.calls} 次` : '—'}</td>
                    <td className="heat gold" style={shade(period.companionSeconds, columnMax.companion)}>{period.companionSeconds ? formatDuration(period.companionSeconds) : '—'}</td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  )
}
