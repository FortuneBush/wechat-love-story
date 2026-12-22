import { Heart, Image, MessageSquareQuote, Search, Smile, Type } from 'lucide-react'
import type { ReactNode } from 'react'
import { AnimatedNumber } from '../components/motion'
import { EmptyState, MetricCard, PageIntro, PanelHeading, SplitBar } from '../components/ui'
import { formatNumber, formatShortDate } from '../lib/format'
import type { ChatAnalytics, KeywordStat, LanguageAnalytics, MessageType, Profile } from '../types'

const typeLabels: Array<{ type: MessageType; label: string }> = [
  { type: 'text', label: '文字' },
  { type: 'sticker', label: '表情包' },
  { type: 'image', label: '图片' },
  { type: 'voice', label: '语音' },
  { type: 'video', label: '视频' },
  { type: 'call', label: '语音 / 视频通话' },
  { type: 'link', label: '链接 / 文件' },
]

function wordTone(word: KeywordStat) {
  const share = word.mine / word.count
  if (share >= 0.62) return 'mine'
  if (share <= 0.38) return 'partner'
  return 'shared'
}

export default function LanguagePage({
  analytics,
  language,
  profile,
  controls,
  onSearch,
  onOpenReplay,
}: {
  analytics: ChatAnalytics
  language: LanguageAnalytics
  profile: Profile
  controls: ReactNode
  onSearch: (query: string) => void
  onOpenReplay: (target: { messageId?: string }) => void
}) {
  const names = { me: profile.myName, partner: profile.partnerName }
  const words = language.topWords.slice(0, 40)
  const maxCount = words[0]?.count ?? 1
  const minCount = words[words.length - 1]?.count ?? 0
  const cloud = [...words].sort((a, b) => a.word.localeCompare(b.word, 'zh-CN'))
  const phraseMax = Math.max(1, ...language.phrases.map((phrase) => Math.max(phrase.mine, phrase.partner)))
  const sweetTotal = language.phrases
    .filter((phrase) => ['想你', '爱你', '喜欢你', '抱抱'].includes(phrase.label))
    .reduce((sum, phrase) => sum + phrase.mine + phrase.partner, 0)
  const stickerTotal = analytics.types.sticker.me + analytics.types.sticker.partner
  const callTotal = analytics.types.call.me + analytics.types.call.partner
  const mediaTotal = analytics.types.image.me + analytics.types.image.partner + analytics.types.voice.me + analytics.types.voice.partner + analytics.types.video.me + analytics.types.video.partner

  if (!analytics.totalMessages) {
    return (
      <div className="page-content">
        <PageIntro eyebrow="语言线索" icon={MessageSquareQuote} title="你们说话的方式，就是你们的样子。" description="换一个分析区间试试。" controls={controls} />
        <EmptyState />
      </div>
    )
  }

  return (
    <div className="page-content">
      <PageIntro
        eyebrow="语言线索"
        icon={MessageSquareQuote}
        title="你们说话的方式，就是你们的样子。"
        description="高频词、各自的口头禅、那些反复说的情话和表情。点击任何一个词，都能在回放里找到它出现的地方。"
        controls={controls}
      />

      <section className="metric-grid" aria-label="语言指标">
        <MetricCard accent="mint" icon={Type} label="平均每条字数" value={`${analytics.avgLength.me} / ${analytics.avgLength.partner}`} context={<><span className="metric-neutral">{names.me} / {names.partner}</span> 的文字消息</>} />
        <MetricCard accent="coral" icon={Heart} label="情话次数" value={<AnimatedNumber value={sweetTotal} />} context={<>想你 · 爱你 · 喜欢你 · 抱抱</>} />
        <MetricCard accent="gold" icon={Smile} label="表情包" value={<AnimatedNumber value={stickerTotal} />} context={<>{names.me} {formatNumber(analytics.types.sticker.me)} · {names.partner} {formatNumber(analytics.types.sticker.partner)}</>} />
        <MetricCard accent="lilac" icon={Image} label="图片 / 语音 / 视频" value={<AnimatedNumber value={mediaTotal} />} context={callTotal ? <>另外还打了 <span className="metric-neutral">{formatNumber(callTotal)}</span> 次电话</> : <>分享生活的瞬间</>} />
      </section>

      <section className="panel word-cloud-panel">
        <PanelHeading
          eyebrow="01 · 高频词"
          title="你们最常说的词"
          description={<>字越大说得越多；<span className="mint-text">绿色</span>更多是 {names.me} 说的，<span className="coral-text">橙色</span>更多是 {names.partner}，<span className="gold-text">金色</span>是两个人都常说。</>}
          action={<span className="panel-badge"><Search size={13} /> 点击词语搜索</span>}
        />
        {cloud.length ? (
          <div className="word-cloud">
            {cloud.map((word, index) => {
              const weight = maxCount === minCount ? 0.5 : (word.count - minCount) / (maxCount - minCount)
              return (
                <button
                  type="button"
                  key={word.word}
                  className={`cloud-word ${wordTone(word)}`}
                  style={{ fontSize: `${13 + Math.sqrt(weight) * 25}px`, fontWeight: weight > 0.4 ? 780 : 640, ['--i' as string]: index }}
                  title={`${word.word}：${word.count} 条消息（${names.me} ${word.mine} / ${names.partner} ${word.partner}）`}
                  onClick={() => onSearch(word.word)}
                >
                  {word.word}
                </button>
              )
            })}
          </div>
        ) : <EmptyState label="文字消息太少，还提取不出高频词" />}
      </section>

      <section className="lower-grid language-pair">
        <WordColumn title={`${names.me} 的口头禅`} eyebrow="02 · 专属词" tone="mine" words={language.myWords} own="mine" names={names} onSearch={onSearch} />
        <WordColumn title={`${names.partner} 的口头禅`} eyebrow="03 · 专属词" tone="partner" words={language.partnerWords} own="partner" names={names} onSearch={onSearch} />
      </section>

      {language.months.some((month) => month.topics.length) ? (
        <section className="panel sleep-panel">
          <PanelHeading
            eyebrow="每月话题"
            title="那个月你们在聊什么"
            description={<>和其他月份相比突然多出来的词，点一下回到那个月第一次提到的地方。<span className="mint-text">绿色</span>多半是 {names.me} 说的，<span className="coral-text">橙色</span>多半是 {names.partner}。</>}
          />
          <ol className="topic-months">
            {[...language.months].reverse().filter((month) => month.topics.length).map((month) => (
              <li key={month.month}>
                <time>{month.month.slice(0, 4)} 年 {Number(month.month.slice(5))} 月<small>{formatNumber(month.messages)} 条文字</small></time>
                <div className="topic-words">
                  {month.topics.map((topic) => (
                    <button
                      key={topic.word}
                      type="button"
                      className={topic.mine / topic.count >= 0.65 ? 'mine' : topic.partner / topic.count >= 0.65 ? 'partner' : ''}
                      title={`${topic.count} 条消息提到，约为平时的 ${Math.round(topic.lift)} 倍（${names.me} ${topic.mine} / ${names.partner} ${topic.partner}）`}
                      onClick={() => onOpenReplay({ messageId: topic.firstMessageId })}
                    >
                      {topic.word}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ol>
        </section>
      ) : null}

      <section className="lower-grid language-pair">
        <article className="panel">
          <PanelHeading eyebrow="04 · 情话词典" title="那些反复说出口的话" description={`统计包含这些词的消息条数，左边是 ${names.me}，右边是 ${names.partner}。`} />
          <div className="phrase-list">
            <div className="phrase-head"><span className="mint-text">{names.me}</span><span /><span className="coral-text">{names.partner}</span></div>
            {language.phrases.map((phrase) => (
              <button type="button" className="phrase-row" key={phrase.label} onClick={() => onSearch(phrase.label.split(' / ')[0])} title={phrase.firstDate ? `第一次出现在 ${phrase.firstDate}` : '还没有出现过'}>
                <span className="phrase-bar left">
                  <em>{formatNumber(phrase.mine)}</em>
                  <i style={{ width: `${(phrase.mine / phraseMax) * 100}%` }} />
                </span>
                <span className="phrase-label">{phrase.label}</span>
                <span className="phrase-bar right">
                  <i style={{ width: `${(phrase.partner / phraseMax) * 100}%` }} />
                  <em>{formatNumber(phrase.partner)}</em>
                </span>
              </button>
            ))}
          </div>
        </article>

        <article className="panel">
          <PanelHeading eyebrow="05 · 表情与消息形式" title="除了文字，还用什么聊天" description="微信小表情、emoji 排行，以及各类消息的占比。" />
          {language.emojis.length ? (
            <div className="emoji-grid">
              {language.emojis.slice(0, 8).map((emoji, index) => (
                <button type="button" key={emoji.word} className="emoji-chip" onClick={() => onSearch(emoji.word)}>
                  <span className="emoji-rank">{index + 1}</span>
                  <span className="emoji-glyph">{emoji.word}</span>
                  <span className="emoji-count">{formatNumber(emoji.count)}</span>
                  <SplitBar mine={emoji.mine} partner={emoji.partner} height={4} />
                </button>
              ))}
            </div>
          ) : <div className="inline-empty">这段时间没有用到表情符号。</div>}
          <div className="type-table">
            {typeLabels.map(({ type, label }) => {
              const value = analytics.types[type]
              if (!value.me && !value.partner) return null
              return (
                <div className="stat-row" key={type}>
                  <div className="stat-row-head">
                    <span>{label}</span>
                    <span className="stat-row-values"><b className="mint-text">{formatNumber(value.me)}</b> · <b className="coral-text">{formatNumber(value.partner)}</b></span>
                  </div>
                  <SplitBar mine={value.me} partner={value.partner} height={6} />
                </div>
              )
            })}
          </div>
        </article>
      </section>

      <section className="lower-grid language-pair">
        {(['me', 'partner'] as const).map((speaker) => {
          const message = language.longest[speaker]
          return (
            <article className={`panel longest-message ${speaker === 'me' ? 'mine' : 'partner'}`} key={speaker}>
              <PanelHeading eyebrow={speaker === 'me' ? '06 · 最长的一条' : '07 · 最长的一条'} title={`${names[speaker]} 写过最长的一条消息`} description={message ? `${formatShortDate(message.date)} ${message.time} · ${[...message.content].length} 个字` : undefined} />
              {message ? (
                <>
                  <blockquote>{message.content}</blockquote>
                  <button type="button" className="text-button" onClick={() => onOpenReplay({ messageId: message.id })}>在回放中查看上下文</button>
                </>
              ) : <div className="inline-empty">这段时间没有文字消息。</div>}
            </article>
          )
        })}
      </section>
    </div>
  )
}

function WordColumn({
  title,
  eyebrow,
  tone,
  words,
  own,
  names,
  onSearch,
}: {
  title: string
  eyebrow: string
  tone: 'mine' | 'partner'
  words: KeywordStat[]
  own: 'mine' | 'partner'
  names: { me: string; partner: string }
  onSearch: (query: string) => void
}) {
  const max = Math.max(1, ...words.map((word) => word[own]))
  return (
    <article className="panel">
      <PanelHeading eyebrow={eyebrow} title={title} description={`这些词大多出自 ${own === 'mine' ? names.me : names.partner} 之口。`} />
      {words.length ? (
        <div className="keyword-list">
          {words.map((word, index) => (
            <button type="button" className="keyword-row" key={word.word} onClick={() => onSearch(word.word)}>
              <div className="keyword-rank">{String(index + 1).padStart(2, '0')}</div>
              <div className="keyword-main">
                <div className="keyword-name"><strong>{word.word}</strong><span>{word[own]} 次 · 占 {Math.round((word[own] / word.count) * 100)}%</span></div>
                <div className="keyword-track"><span className={`keyword-bar ${tone === 'mine' ? 'active' : 'warm'}`} style={{ width: `${Math.max(8, (word[own] / max) * 100)}%` }} /></div>
              </div>
            </button>
          ))}
        </div>
      ) : <EmptyState label="还没有明显的专属词" />}
    </article>
  )
}
