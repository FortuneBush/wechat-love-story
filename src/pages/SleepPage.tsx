import { BedDouble, MessageCircleHeart, Moon, MoveRight, Sunrise } from 'lucide-react'
import { useMemo, type ReactNode } from 'react'
import { Bar, BarChart, CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { COLORS, EmptyState, MetricCard, PageIntro, PanelHeading, SplitBar, axisTick, tooltipStyle } from '../components/ui'
import { formatLongDate, formatNumber, formatShortDate } from '../lib/format'
import { buildSleep, dayClock, nightClock } from '../lib/sleep'
import { weekdayLabel } from '../lib/time'
import type { ChatMessage, PerSpeaker, Profile } from '../types'

/** "晚安与作息": how your evenings end and mornings begin, as far as the chat can tell. */
export default function SleepPage({
  messages,
  profile,
  controls,
  onOpenReplay,
}: {
  messages: ChatMessage[]
  profile: Profile
  controls: ReactNode
  onOpenReplay: (target: { messageId?: string }) => void
}) {
  const names = { me: profile.myName, partner: profile.partnerName }
  const sleep = useMemo(() => buildSleep(messages), [messages])
  const nights = sleep.nights.length
  const intro = (
    <PageIntro
      eyebrow="晚安与作息"
      icon={BedDouble}
      title="一天是怎么结束的。"
      description="谁先说晚安、几点放下手机、第二天谁先开口。只看消息发出的时间，所以是「聊到几点」，不是真正睡着的时间。"
      controls={controls}
    />
  )
  if (nights < 3) {
    return <div className="page-content">{intro}<EmptyState label="这段时间晚上聊天的日子太少，还看不出作息" /></div>
  }

  const { typicalEndBy, typicalStart } = sleep
  const gap = typicalEndBy.me !== null && typicalEndBy.partner !== null ? typicalEndBy.me - typicalEndBy.partner : 0
  const later = gap >= 0 ? names.me : names.partner
  const latest = sleep.latest[0]
  const share = (values: PerSpeaker<number>) => {
    const total = values.me + values.partner
    return total ? Math.round((values.me / total) * 100) : 0
  }
  const compare = (label: string, values: PerSpeaker<number>, unit: string) => (
    <div className="stat-row">
      <div className="stat-row-head">
        <span>{label}</span>
        <span className="stat-row-values"><b className="mint-text">{names.me} {formatNumber(values.me)}</b> · <b className="coral-text">{names.partner} {formatNumber(values.partner)}</b> {unit}</span>
      </div>
      <SplitBar mine={values.me} partner={values.partner} />
    </div>
  )
  const firstGoodnight = share(sleep.goodnightFirst) >= 50 ? names.me : names.partner
  const firstMorning = share(sleep.firstWord) >= 50 ? names.me : names.partner

  return (
    <div className="page-content">
      {intro}

      <section className="metric-grid" aria-label="作息概况">
        <MetricCard accent="lilac" icon={Moon} label="通常聊到" value={nightClock(sleep.typicalEnd ?? 0)} context={<>{formatNumber(nights)} 个有聊天的晚上，取中位数</>} />
        <MetricCard accent="coral" icon={MessageCircleHeart} label="说了晚安的晚上" value={`${Math.round((sleep.goodnights / nights) * 100)}%`} context={<>{formatNumber(sleep.goodnights)} 晚{sleep.goodnightStreak.nights >= 2 ? <> · 最多连着 {sleep.goodnightStreak.nights} 晚</> : null}</>} />
        <MetricCard accent="gold" icon={BedDouble} label="聊到最晚的一次" value={nightClock(latest.lastMinute)} context={formatLongDate(latest.date)} />
        <MetricCard
          accent="mint"
          icon={Sunrise}
          label="早上先开口的"
          value={sleep.mornings ? firstMorning : '—'}
          context={sleep.mornings ? <>{formatNumber(sleep.mornings)} 个早上里的 {formatNumber(Math.max(sleep.firstWord.me, sleep.firstWord.partner))} 个</> : '早上还没怎么聊过'}
        />
      </section>

      <section className="lower-grid language-pair">
        <article className="panel">
          <PanelHeading
            eyebrow="01 · 谁先睡"
            title={Math.abs(gap) < 10 ? '你们差不多一起放下手机' : `${later} 通常晚 ${Math.abs(Math.round(gap))} 分钟`}
            description="各自当晚最后一条消息的时间，取中位数。"
          />
          <div className="sleep-clocks">
            {(['me', 'partner'] as const).map((speaker) => (
              <div key={speaker} className={speaker === 'me' ? 'mine' : 'partner'}>
                <span>{names[speaker]}</span>
                <strong>{typicalEndBy[speaker] === null ? '—' : nightClock(typicalEndBy[speaker])}</strong>
                <small>{typicalStart[speaker] === null ? '早上很少发消息' : `早上第一条 ${dayClock(typicalStart[speaker])}`}</small>
              </div>
            ))}
          </div>
          <div className="conversation-stats">
            {compare('当晚最后一句是谁说的', sleep.lastWord, '晚')}
            {sleep.goodnights ? compare(`先说晚安（${firstGoodnight} 更常先说）`, sleep.goodnightFirst, '晚') : null}
            {sleep.mornings ? compare('早上先开口', sleep.firstWord, '天') : null}
          </div>
        </article>

        <article className="panel">
          <PanelHeading eyebrow="02 · 几点结束" title="晚上通常几点聊完" description="每个晚上最后一条消息落在哪半个小时，18:00 到次日 5:00。" />
          <div className="chart-container reply-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sleep.endings} margin={{ top: 8, right: 4, left: -18, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={COLORS.grid} strokeDasharray="3 5" />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={{ ...axisTick, fontSize: 10 }} interval={3} />
                <YAxis axisLine={false} tickLine={false} tick={{ ...axisTick, fontSize: 10 }} width={40} allowDecimals={false} />
                <Tooltip cursor={{ fill: '#f2f4ef' }} {...tooltipStyle} formatter={(value) => [`${value} 晚`, '在这时结束']} labelFormatter={(label, items) => `${label} – ${nightClock(Number(items?.[0]?.payload?.minute ?? 0) + 30)}`} />
                <Bar dataKey="count" fill={COLORS.lilac} radius={[4, 4, 0, 0]} maxBarSize={22} animationDuration={900} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </article>
      </section>

      {sleep.months.length > 1 ? (
        <section className="panel sleep-panel">
          <PanelHeading eyebrow="03 · 变化" title="越聊越晚了吗" description="每个月晚上结束聊天的中位时间；当月不足 4 晚的不画。" />
          <div className="chart-container reply-chart">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={sleep.months} margin={{ top: 10, right: 14, left: -4, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={COLORS.grid} strokeDasharray="3 5" />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={axisTick} minTickGap={14} />
                <YAxis axisLine={false} tickLine={false} tick={axisTick} width={50} domain={[(low: number) => Math.floor((low - 20) / 60) * 60, (high: number) => Math.ceil((high + 20) / 60) * 60]} tickFormatter={nightClock} allowDecimals={false} />
                <Tooltip {...tooltipStyle} formatter={(value, _name, item) => [`${nightClock(Number(value))}（${item.payload.nights} 晚）`, '通常聊到']} />
                <Line type="monotone" dataKey="end" stroke={COLORS.lilac} strokeWidth={2.5} dot={{ r: 3.5, fill: COLORS.lilac }} animationDuration={900} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </section>
      ) : null}

      <section className="panel sleep-panel">
        <PanelHeading eyebrow="04 · 那些舍不得睡的夜晚" title="聊到最晚的几次" description="点一条，看看那晚的最后一句话。" />
        <div className="share-list">
          {sleep.latest.map((night) => (
            <button type="button" key={night.date} className="share-row" onClick={() => onOpenReplay({ messageId: night.last.id })}>
              <span className="share-icon sleep-time">{nightClock(night.lastMinute)}</span>
              <span className="share-text">
                <strong>{night.last.content || '……'}</strong>
                <small>{formatShortDate(night.date)} {weekdayLabel(night.date)}的晚上 · {names[night.last.speaker]} 说了最后一句</small>
              </span>
              <MoveRight size={14} className="share-go" aria-hidden="true" />
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}
