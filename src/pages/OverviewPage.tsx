import {
  ArrowUpRight,
  Clock3,
  Heart,
  HeartHandshake,
  Lightbulb,
  MessageCircle,
  Moon,
  PhoneCall,
  Send,
  Sparkles,
  Sunrise,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { Area, AreaChart, Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import HeroBanner from '../components/HeroBanner'
import { AnimatedNumber } from '../components/motion'
import { COLORS, EmptyState, MetricCard, PanelHeading, RingChart, Segmented, SplitBar, axisTick, tooltipStyle } from '../components/ui'
import { aggregateTrend, gapLabel, suggestGranularity, type Granularity } from '../lib/analytics'
import { formatDelta, formatMinutes, formatNumber, formatShortDate } from '../lib/format'
import type { Insight } from '../lib/insights'
import { formatDuration } from '../lib/media'
import type { Companion } from '../lib/trends'
import { weekdayLabel } from '../lib/time'
import type { ChatAnalytics, Profile } from '../types'
import OnThisDayPanel from '../components/OnThisDay'
import type { OnThisDay } from '../lib/calendar'
import { toDateString } from '../lib/time'

type ChartMode = 'both' | 'me' | 'partner'

const insightIcons = { starter: Users, reply: Zap, call: PhoneCall, hour: Clock3, late: Moon, streak: Sparkles, trend: TrendingUp }

const companionParts: Array<{ key: keyof Companion; label: string; tone: string }> = [
  { key: 'chatSeconds', label: '文字聊天', tone: 'chat' },
  { key: 'voiceCallSeconds', label: '语音通话', tone: 'voice-call' },
  { key: 'videoCallSeconds', label: '视频通话', tone: 'video-call' },
  { key: 'voiceMessageSeconds', label: '语音消息', tone: 'voice-message' },
]

export default function OverviewPage({
  analytics,
  previous,
  profile,
  insights,
  controls,
  togetherDays,
  companion,
  onOpenReplay,
  onPlayStory,
  storyLabel,
  onThisDay,
  news,
}: {
  /** what's new since the last visit; not in the print view */
  news?: ReactNode
  /** the same date in earlier years */
  onThisDay?: OnThisDay[]
  analytics: ChatAnalytics
  /** `label` names the window compared against, e.g. 去年同期 */
  previous: { total: number; averagePerDay: number; label?: string } | null
  profile: Profile
  insights: Insight[]
  controls: ReactNode
  /** Days since the anniversary (or the first message); shown in the banner. */
  togetherDays?: number
  /** Time spent on each other: typing, voice messages and calls. */
  companion?: Companion
  onOpenReplay: (target: { messageId?: string; date?: string }) => void
  onPlayStory?: () => void
  /** Text on the recap button, e.g. 播放 2025 年度回顾 */
  storyLabel?: string
}) {
  const { myName, partnerName } = profile
  const [chartMode, setChartMode] = useState<ChartMode>('both')
  const [granularity, setGranularity] = useState<Granularity | 'auto'>('auto')
  const effectiveGranularity = granularity === 'auto' ? suggestGranularity(analytics.daily.length) : granularity
  const trend = useMemo(() => aggregateTrend(analytics.daily, effectiveGranularity), [analytics.daily, effectiveGranularity])
  const rangeText = analytics.rangeStart ? `${formatShortDate(analytics.rangeStart)} — ${formatShortDate(analytics.rangeEnd)}` : '暂无日期'
  const { mineRatio, partnerRatio } = analytics
  const starts = analytics.sessionStarters
  const ends = analytics.sessionEnders
  const granularityName = { day: '每天', week: '每周', month: '每月' }[effectiveGranularity]

  return (
    <div className="page-content">
      {news}
      <HeroBanner
        profile={profile}
        daily={analytics.daily}
        totalMessages={analytics.totalMessages}
        activeDays={analytics.activeDays}
        togetherDays={togetherDays}
        callSeconds={companion?.callSeconds}
        controls={controls}
        onPlayStory={analytics.totalMessages ? onPlayStory : undefined}
        storyLabel={storyLabel}
      />

      <section className="metric-grid" aria-label="关键指标">
        <MetricCard
          accent="mint"
          icon={MessageCircle}
          label="总消息"
          value={<AnimatedNumber value={analytics.totalMessages} />}
          delta={previous ? formatDelta(analytics.totalMessages, previous.total) : null}
          deltaTitle={previous?.label ? `与${previous.label}相比` : undefined}
          context={<><span className="metric-up">{formatNumber(analytics.activeDays)} 天</span> 有对话 · 共 {formatNumber(analytics.spanDays)} 天</>}
        />
        <MetricCard
          accent="coral"
          icon={TrendingUp}
          label="活跃日均"
          value={<AnimatedNumber value={analytics.averagePerDay} />}
          delta={previous ? formatDelta(analytics.averagePerDay, previous.averagePerDay) : null}
          deltaTitle={previous?.label ? `与${previous.label}相比` : undefined}
          context={<>{analytics.peakDay ? <>峰值 <span className="metric-neutral">{formatNumber(analytics.peakDay.total)}</span> 条 · {formatShortDate(analytics.peakDay.date)}</> : '等待数据'}</>}
        />
        <MetricCard
          accent="gold"
          icon={Users}
          label="互动平衡"
          value={`${mineRatio} : ${partnerRatio}`}
          context={<><span className="metric-neutral">{myName} : {partnerName}</span> 的消息占比</>}
        />
        <MetricCard
          accent="lilac"
          icon={Clock3}
          label="回复中位时长"
          value={formatMinutes((analytics.replyMedian.me + analytics.replyMedian.partner) / 2)}
          context={<>{myName} {formatMinutes(analytics.replyMedian.me)} · {partnerName} {formatMinutes(analytics.replyMedian.partner)}</>}
        />
      </section>

      {onThisDay?.length ? <OnThisDayPanel days={onThisDay} today={toDateString(new Date())} profile={profile} onOpenReplay={onOpenReplay} /> : null}

      {companion && companion.totalSeconds > 0 ? (
        <section className="panel companion-panel" aria-label="陪伴时间">
          <div className="companion-main">
            <div className="panel-eyebrow"><HeartHandshake size={12} aria-hidden="true" /> 陪伴时间</div>
            <strong><AnimatedNumber value={companion.totalSeconds} format={formatDuration} /></strong>
            <p>
              把打字、语音和通话加在一起，你们在这段时间里陪了对方这么久；
              平均每个聊天的日子 <b>{formatDuration(companion.perActiveDaySeconds)}</b>。
            </p>
          </div>
          <div className="companion-breakdown">
            <div className="companion-bar" aria-hidden="true">
              {companionParts.map(({ key, tone }) => {
                const seconds = companion[key] as number
                return seconds > 0 ? <span key={key} className={`companion-seg ${tone}`} style={{ flexGrow: seconds }} /> : null
              })}
            </div>
            <ul className="companion-legend">
              {companionParts.map(({ key, label, tone }) => {
                const seconds = companion[key] as number
                return seconds > 0 ? (
                  <li key={key}>
                    <i className={`companion-seg ${tone}`} />
                    <span>{label}</span>
                    <strong>{formatDuration(seconds)}</strong>
                    <em>{Math.round((seconds / companion.totalSeconds) * 100)}%</em>
                  </li>
                ) : null
              })}
            </ul>
            <span className="companion-note">
              {companion.hasDurations
                ? '文字聊天的算法：有消息往来的每一分钟，算一分钟'
                : '这份档案没有通话和语音的时长，这里只算了文字聊天；从本机微信提取可补全'}
            </span>
          </div>
        </section>
      ) : null}

      <section className="overview-grid">
        <article className="panel trend-panel" id="trend-panel">
          <PanelHeading
            eyebrow="01 · 消息趋势"
            title={`你们${granularityName}说了多少话`}
            description={`${rangeText} · 共 ${formatNumber(analytics.totalMessages)} 条消息`}
            action={
              <div className="panel-action-row">
                <Segmented
                  label="时间粒度"
                  value={granularity}
                  onChange={setGranularity}
                  options={[{ value: 'auto', label: '自动' }, { value: 'day', label: '日' }, { value: 'week', label: '周' }, { value: 'month', label: '月' }]}
                />
                <Segmented
                  label="显示对象"
                  value={chartMode}
                  onChange={setChartMode}
                  options={[{ value: 'both', label: '全部' }, { value: 'me', label: myName }, { value: 'partner', label: partnerName }]}
                />
              </div>
            }
          />
          {analytics.totalMessages ? (
            <div className="chart-container trend-chart" aria-label="消息趋势图">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={trend} margin={{ top: 8, right: 6, left: -18, bottom: 0 }}>
                  <defs>
                    <linearGradient id="mineFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={COLORS.teal} stopOpacity={0.22} />
                      <stop offset="100%" stopColor={COLORS.teal} stopOpacity={0.02} />
                    </linearGradient>
                    <linearGradient id="partnerFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={COLORS.coral} stopOpacity={0.18} />
                      <stop offset="100%" stopColor={COLORS.coral} stopOpacity={0.02} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke={COLORS.grid} strokeDasharray="3 5" />
                  <XAxis dataKey="label" axisLine={false} tickLine={false} tick={axisTick} interval="preserveStartEnd" minTickGap={18} />
                  <YAxis axisLine={false} tickLine={false} tick={axisTick} width={40} />
                  <Tooltip {...tooltipStyle} formatter={(value, name) => [`${value} 条`, name === 'mine' ? myName : partnerName]} />
                  {chartMode !== 'partner' && (
                    <Area type="monotone" dataKey="mine" name="mine" stroke={COLORS.teal} strokeWidth={2.2} fill="url(#mineFill)" activeDot={{ r: 4, fill: COLORS.teal, strokeWidth: 0 }} />
                  )}
                  {chartMode !== 'me' && (
                    <Area type="monotone" dataKey="partner" name="partner" stroke={COLORS.coral} strokeWidth={2.2} fill="url(#partnerFill)" activeDot={{ r: 4, fill: COLORS.coral, strokeWidth: 0 }} />
                  )}
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : <EmptyState />}
          <div className="chart-footer">
            <div className="legend-list">
              <span className="legend-item static"><span className="legend-dot mint" /> {myName} <strong>{formatNumber(analytics.mine)}</strong></span>
              <span className="legend-item static"><span className="legend-dot coral" /> {partnerName} <strong>{formatNumber(analytics.partner)}</strong></span>
            </div>
            {analytics.peakDay ? (
              <button type="button" className="text-button" onClick={() => onOpenReplay({ date: analytics.peakDay?.date })}>
                <span>{formatShortDate(analytics.peakDay.date)}（{weekdayLabel(analytics.peakDay.date)}）最密集</span>
                <ArrowUpRight size={14} />
              </button>
            ) : <span className="chart-note">等待数据</span>}
          </div>
        </article>

        <article className="panel balance-panel">
          <PanelHeading eyebrow="02 · 互动关系" title="这段对话有来有回吗" description="消息占比、谁先开口、谁说最后一句。" />
          {analytics.totalMessages ? (
            <>
              <div className="balance-visual">
                <RingChart mine={mineRatio}>
                  <span>消息占比</span>
                  <strong><AnimatedNumber value={Math.max(mineRatio, partnerRatio)} />%</strong>
                  <small>{mineRatio === partnerRatio ? '刚好一样多' : `${mineRatio > partnerRatio ? myName : partnerName} 略多一些`}</small>
                </RingChart>
              </div>
              <div className="balance-rows">
                <BalanceRow icon={<MessageCircle size={13} />} label="消息数量" mine={analytics.mine} partner={analytics.partner} names={[myName, partnerName]} />
                <BalanceRow icon={<Sunrise size={13} />} label="先开口" mine={starts.me} partner={starts.partner} names={[myName, partnerName]} />
                <BalanceRow icon={<Moon size={13} />} label="说最后一句" mine={ends.me} partner={ends.partner} names={[myName, partnerName]} />
              </div>
              <div className="balance-footnote"><Heart size={14} fill="currentColor" aria-hidden="true" /> 沉默 {gapLabel()}以上再开口，算作一次新的对话</div>
            </>
          ) : <EmptyState />}
        </article>
      </section>

      <section className="lower-grid">
        <article className="panel" id="rhythm-panel">
          <PanelHeading
            eyebrow="03 · 时间分布"
            title="一天里什么时候最有话聊"
            description="按小时叠加两个人的消息数量。"
            action={<span className="panel-badge"><Clock3 size={13} /> {analytics.activeHourLabel}</span>}
          />
          {analytics.totalMessages ? (
            <div className="chart-container hourly-chart" aria-label="按小时统计的消息数量">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={analytics.hourly} margin={{ top: 12, right: 4, left: -20, bottom: 0 }}>
                  <defs>
                    <linearGradient id="barMine" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#3a9384" />
                      <stop offset="100%" stopColor="#1f6259" />
                    </linearGradient>
                    <linearGradient id="barPartner" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#f0a08a" />
                      <stop offset="100%" stopColor="#d2705a" />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke={COLORS.grid} strokeDasharray="3 5" />
                  <XAxis dataKey="hour" axisLine={false} tickLine={false} tick={{ ...axisTick, fontSize: 10 }} interval={2} tickFormatter={(hour: number) => `${hour}时`} />
                  <YAxis axisLine={false} tickLine={false} tick={{ ...axisTick, fontSize: 10 }} width={36} />
                  <Tooltip
                    cursor={{ fill: '#f2f4ef' }}
                    {...tooltipStyle}
                    labelFormatter={(hour) => `${hour}:00 – ${Number(hour) + 1}:00`}
                    formatter={(value, name) => [`${value} 条`, name === 'mine' ? myName : partnerName]}
                  />
                  <Bar dataKey="mine" stackId="hour" fill="url(#barMine)" maxBarSize={22} animationDuration={900} />
                  <Bar dataKey="partner" stackId="hour" fill="url(#barPartner)" radius={[4, 4, 0, 0]} maxBarSize={22} animationDuration={900} animationBegin={150} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          ) : <EmptyState />}
        </article>

        <article className="panel insight-panel">
          <PanelHeading eyebrow="04 · 关系信号" title="从数字里读到的几件事" description="根据当前分析区间自动生成。" action={<Lightbulb size={18} className="heading-icon" aria-hidden="true" />} />
          {insights.length ? (
            <ul className="insight-list">
              {insights.map((insight) => {
                const Icon = insightIcons[insight.id as keyof typeof insightIcons] ?? Sparkles
                return (
                  <li key={insight.id}>
                    <span className={`metric-icon ${insight.tone}`}><Icon size={15} aria-hidden="true" /></span>
                    <div>
                      <strong>{insight.title}</strong>
                      <p>{insight.body}</p>
                    </div>
                  </li>
                )
              })}
            </ul>
          ) : <EmptyState label="数据再多一些，这里会出现观察" />}
        </article>
      </section>

      <section className="panel moments-panel" id="moments-panel">
        <PanelHeading
          eyebrow="05 · 最近发生"
          title="把时间线拉近一点"
          description="这里保留区间里最后几条对话，方便把统计数字放回真实语境里。"
          action={<button className="text-button" type="button" onClick={() => onOpenReplay({ messageId: analytics.recentMessages[0]?.id })}><span>查看完整回放</span><ArrowUpRight size={15} /></button>}
        />
        {analytics.recentMessages.length ? (
          <div className="moment-list">
            {analytics.recentMessages.map((message) => (
              <button type="button" className="moment-row" key={message.id} onClick={() => onOpenReplay({ messageId: message.id })}>
                <div className={`moment-avatar ${message.speaker === 'me' ? 'mine' : 'partner'}`}>
                  {(message.speaker === 'me' ? myName : partnerName).slice(0, 1)}
                </div>
                <div className="moment-content">
                  <div className="moment-meta">
                    <strong>{message.speaker === 'me' ? myName : partnerName}</strong>
                    <span>{formatShortDate(message.date)} · {message.time}</span>
                  </div>
                  <p className={message.type !== 'text' ? 'sticker-text' : ''}>{message.content}</p>
                </div>
                <Send size={15} className={`moment-direction ${message.speaker === 'me' ? 'mine' : 'partner'}`} aria-hidden="true" />
              </button>
            ))}
          </div>
        ) : <EmptyState label="导入聊天后，这里会出现最近的消息" />}
      </section>
    </div>
  )
}

function BalanceRow({ icon, label, mine, partner, names }: { icon: ReactNode; label: string; mine: number; partner: number; names: [string, string] }) {
  const total = mine + partner
  return (
    <div className="balance-row">
      <div className="balance-label">
        <span className="balance-label-name">{icon} {label}</span>
        <span className="balance-label-values">
          <b className="mint-text">{names[0]} {total ? Math.round((mine / total) * 100) : 0}%</b>
          <b className="coral-text">{names[1]} {total ? 100 - Math.round((mine / total) * 100) : 0}%</b>
        </span>
      </div>
      <SplitBar mine={mine} partner={partner} />
    </div>
  )
}
