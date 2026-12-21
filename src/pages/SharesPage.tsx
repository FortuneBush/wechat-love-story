import { Clapperboard, Link2, MoveRight, Newspaper, Search, Share2 } from 'lucide-react'
import type { ReactNode } from 'react'
import { useMemo } from 'react'
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { AnimatedNumber } from '../components/motion'
import { COLORS, EmptyState, MetricCard, PageIntro, PanelHeading, axisTick, tooltipStyle } from '../components/ui'
import { formatNumber, formatShortDate } from '../lib/format'
import { buildShares, shareKindLabels, type ShareKind, type SourceStat } from '../lib/shares'
import type { ChatMessage, Profile } from '../types'

const KIND_COLORS: Record<ShareKind, string> = { channels: COLORS.coral, article: COLORS.teal, link: COLORS.gold }
const KIND_ICONS = { channels: Clapperboard, article: Newspaper, link: Link2 }

/** "一起看的内容": the videos, articles and links the two of you send each other. */
export default function SharesPage({
  messages,
  profile,
  controls,
  onOpenReplay,
  onSearch,
}: {
  /** the messages of the current range */
  messages: ChatMessage[]
  profile: Profile
  controls: ReactNode
  onOpenReplay: (target: { messageId?: string }) => void
  onSearch: (query: string) => void
}) {
  const names = { me: profile.myName, partner: profile.partnerName }
  const shares = useMemo(() => buildShares(messages), [messages])
  const { byKind } = shares
  const count = (kind: ShareKind) => byKind[kind].me + byKind[kind].partner
  const mineTotal = byKind.channels.me + byKind.article.me + byKind.link.me
  const sourceMax = Math.max(1, ...shares.sources.map((stat) => stat.count))
  const wordMax = Math.max(1, ...shares.words.map((word) => word.count))

  const intro = (
    <PageIntro
      eyebrow="一起看的内容"
      icon={Share2}
      title="你们互相分享过什么。"
      description="聊天里转发的视频号、公众号文章和链接：谁转得多、常看哪些作者和公众号、最近在聊什么话题。只用聊天记录里已有的标题和来源，不联网。"
      controls={controls}
    />
  )

  if (!shares.total) {
    return (
      <div className="page-content">
        {intro}
        <EmptyState label="这段时间里没有互相转发视频号、公众号文章或链接" />
      </div>
    )
  }

  const sourceRow = (stat: SourceStat, index: number) => {
    const Icon = KIND_ICONS[stat.kind]
    return (
      <button type="button" className="keyword-row" key={`${stat.kind}:${stat.source}`} onClick={() => onOpenReplay({ messageId: stat.last.message.id })} title={`最近一次：${formatShortDate(stat.last.message.date)}「${stat.last.title || shareKindLabels[stat.kind]}」`}>
        <div className="keyword-rank">{String(index + 1).padStart(2, '0')}</div>
        <div className="keyword-main">
          <div className="keyword-name">
            <strong><Icon size={13} className="share-kind-icon" style={{ color: KIND_COLORS[stat.kind] }} aria-label={shareKindLabels[stat.kind]} /> {stat.source}</strong>
            <span>{formatNumber(stat.count)} 次 · {names.me} {stat.mine} / {names.partner} {stat.partner}</span>
          </div>
          <div className="keyword-track"><span className={`keyword-bar ${stat.mine >= stat.partner ? 'active' : 'warm'}`} style={{ width: `${Math.max(8, (stat.count / sourceMax) * 100)}%` }} /></div>
        </div>
      </button>
    )
  }

  return (
    <div className="page-content">
      {intro}

      <section className="metric-grid" aria-label="分享概况">
        <MetricCard accent="coral" icon={Share2} label="一共分享" value={<AnimatedNumber value={shares.total} />} context={<>{names.me} {formatNumber(mineTotal)} · {names.partner} {formatNumber(shares.total - mineTotal)}</>} />
        <MetricCard accent="coral" icon={Clapperboard} label="视频号" value={<AnimatedNumber value={count('channels')} />} context={<>{names.me} {formatNumber(byKind.channels.me)} · {names.partner} {formatNumber(byKind.channels.partner)}</>} />
        <MetricCard accent="mint" icon={Newspaper} label="公众号文章" value={<AnimatedNumber value={count('article')} />} context={<>{names.me} {formatNumber(byKind.article.me)} · {names.partner} {formatNumber(byKind.article.partner)}</>} />
        <MetricCard accent="gold" icon={Link2} label="其他链接" value={<AnimatedNumber value={count('link')} />} context={<>{names.me} {formatNumber(byKind.link.me)} · {names.partner} {formatNumber(byKind.link.partner)}</>} />
      </section>

      {shares.missingSources ? (
        <p className="settings-note shares-note">这份档案是在记录来源之前提取的，所以看不到作者和公众号。从本机微信重新同步（侧栏的同步按钮）后就会补上。</p>
      ) : null}

      {shares.months.length > 1 ? (
        <section className="panel">
          <PanelHeading eyebrow="01 · 走势" title="每个月转发了多少" description="按视频号、公众号文章和其他链接分开叠加。" />
          <div className="chart-container trend-chart">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={shares.months} margin={{ top: 10, right: 6, left: -14, bottom: 0 }}>
                <CartesianGrid vertical={false} stroke={COLORS.grid} strokeDasharray="3 5" />
                <XAxis dataKey="label" axisLine={false} tickLine={false} tick={axisTick} minTickGap={14} />
                <YAxis axisLine={false} tickLine={false} tick={axisTick} width={40} allowDecimals={false} />
                <Tooltip cursor={{ fill: '#f2f4ef' }} {...tooltipStyle} formatter={(value, name) => [`${value} 次`, shareKindLabels[name as ShareKind]]} />
                <Legend iconType="circle" iconSize={7} formatter={(value) => <span className="chart-legend-text">{shareKindLabels[value as ShareKind]}</span>} />
                <Bar dataKey="channels" stackId="s" fill={KIND_COLORS.channels} maxBarSize={34} animationDuration={900} />
                <Bar dataKey="article" stackId="s" fill={KIND_COLORS.article} maxBarSize={34} animationDuration={900} animationBegin={120} />
                <Bar dataKey="link" stackId="s" fill={KIND_COLORS.link} radius={[5, 5, 0, 0]} maxBarSize={34} animationDuration={900} animationBegin={240} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      ) : null}

      <section className="lower-grid language-pair">
        <article className="panel">
          <PanelHeading eyebrow="02 · 来源" title="最常转发的作者和公众号" description="视频号作者、公众号和网站，点一下回到最近一次转发。" />
          {shares.sources.length ? <div className="keyword-list">{shares.sources.map(sourceRow)}</div> : <EmptyState label="还看不到来源" />}
        </article>

        <article className="panel">
          <PanelHeading
            eyebrow="03 · 话题"
            title="转发内容里反复出现的词"
            description="来自视频说明和文章标题；点词语在回放里搜索。"
            action={<span className="panel-badge"><Search size={13} /> 点击搜索</span>}
          />
          {shares.words.length ? (
            <div className="word-cloud shares-cloud">
              {shares.words.map((word, index) => {
                const weight = word.count / wordMax
                const tone = word.mine > word.partner * 1.5 ? 'mine' : word.partner > word.mine * 1.5 ? 'partner' : 'shared'
                return (
                  <button
                    type="button"
                    key={word.word}
                    className={`cloud-word ${tone}`}
                    style={{ fontSize: `${13 + Math.sqrt(weight) * 17}px`, fontWeight: weight > 0.4 ? 760 : 620, ['--i' as string]: index }}
                    title={`${word.word}：${word.count} 条（${names.me} ${word.mine} / ${names.partner} ${word.partner}）`}
                    onClick={() => onSearch(word.word)}
                  >
                    {word.word}
                  </button>
                )
              })}
            </div>
          ) : <EmptyState label="标题太少，还看不出话题" />}
        </article>
      </section>

      {shares.favourites.me.length || shares.favourites.partner.length ? (
        <section className="lower-grid language-pair">
          {(['me', 'partner'] as const).map((speaker) => (
            <article className="panel" key={speaker}>
              <PanelHeading eyebrow={speaker === 'me' ? '04 · 专属来源' : '05 · 专属来源'} title={`${names[speaker]} 一个人在追的`} description={`八成以上都是 ${names[speaker]} 转发的作者和公众号。`} />
              {shares.favourites[speaker].length
                ? <div className="keyword-list">{shares.favourites[speaker].map(sourceRow)}</div>
                : <EmptyState label="没有特别偏爱的来源" />}
            </article>
          ))}
        </section>
      ) : null}

      <section className="panel">
        <PanelHeading eyebrow="06 · 最近" title="最近互相分享的内容" description="点一条回到当时的聊天。" />
        <div className="share-list">
          {shares.recent.map((item) => {
            const Icon = KIND_ICONS[item.kind]
            return (
              <button type="button" key={item.message.id} className="share-row" onClick={() => onOpenReplay({ messageId: item.message.id })}>
                <span className="share-icon" style={{ color: KIND_COLORS[item.kind] }}><Icon size={15} aria-label={shareKindLabels[item.kind]} /></span>
                <span className="share-text">
                  <strong>{item.title || shareKindLabels[item.kind]}</strong>
                  <small>{item.source ? `${item.source} · ` : ''}{names[item.message.speaker]} 转发 · {formatShortDate(item.message.date)}</small>
                </span>
                <MoveRight size={14} className="share-go" aria-hidden="true" />
              </button>
            )
          })}
        </div>
      </section>
    </div>
  )
}
