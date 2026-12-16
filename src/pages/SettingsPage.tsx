import { BookOpen, Check, Database, Download, FolderOpen, HeartHandshake, RefreshCw, Ruler, Save, Settings2, ShieldCheck, SpellCheck, Trash2, Upload } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { PageIntro, PanelHeading } from '../components/ui'
import { DEFAULT_METRICS, gapLabel } from '../lib/analytics'
import { formatLongDate, formatNumber } from '../lib/format'
import type { Dictionary, MetricSettings, Profile, Relation } from '../types'

/** One entry in the archive list: an imported archive, this machine's default one, or the demo. */
export interface ArchiveEntry {
  id: string
  title: string
  detail: string
  /** imported archives can be deleted; the default archive and the demo can't */
  deletable: boolean
}

const relations: Array<[Relation, string]> = [['lover', '恋人'], ['family', '家人'], ['friend', '朋友']]

const linesOf = (text: string) => text.split('\n').map((line) => line.trim()).filter(Boolean)

function definitions(metrics: MetricSettings): Array<[string, string]> {
  return [
    ['一次对话', `两条消息间隔超过 ${gapLabel(metrics.sessionGapMinutes)}，后一条就算新对话的开始；这条消息的发送者记为「先开口」。`],
    ['一天', metrics.dayStartHour
      ? `从凌晨 ${metrics.dayStartHour} 点算起：${metrics.dayStartHour} 点前的消息算前一天，聊过零点的夜聊不会被拆成两天。回放里仍显示真实日期。`
      : '从零点算起。'],
    ['回复时长', '同一次对话里，说话人切换时两条消息的时间差。用中位数而不是平均数，避免一次「睡着了没回」拉高整体。'],
    ['活跃日均', '总消息数 ÷ 有聊天的天数，不把完全没聊的日子算进去。'],
    ['陪伴时间', '文字聊天 + 语音消息 + 接通的通话。文字聊天按「有消息往来的每一分钟算一分钟」计算，不含看消息和打字的间隙；边打电话边发消息的时间会被重复计入，所以是一个近似值。'],
    ['环比变化', '与当前区间等长、紧挨着的上一段时间相比；按年查看时与去年同期（同样的起止日期）相比；选择「完整档案」时不显示。'],
    ['高频词', '浏览器内置的中文分词（Intl.Segmenter），去掉常见虚词和你在词典里加的词，按「出现在多少条消息里」计数。'],
    ['凌晨消息', `0:00 – ${metrics.lateNightEndHour - 1}:59 之间发出的消息。`],
    ['同步', '从本机微信提取的档案会记住对方的微信号。打开网站时自动读取一次最新消息，也可以点侧栏的同步按钮；新提取的记录覆盖它涵盖的时间段，档案里更早的消息保留。'],
  ]
}

export default function SettingsPage({
  profile,
  dictionary,
  metrics,
  archives,
  activeId,
  sourceName,
  messageCount,
  firstDate,
  lastDate,
  readOnly,
  autoSyncNote,
  onSaveProfile,
  onSaveDictionary,
  onChangeMetrics,
  onSwitchArchive,
  onDeleteArchive,
  onExportData,
  onGoImport,
}: {
  profile: Profile
  dictionary: Dictionary
  metrics: MetricSettings
  archives: ArchiveEntry[]
  activeId: string
  sourceName: string
  messageCount: number
  firstDate: string
  lastDate: string
  /** the demo: names and words can be tried out but aren't kept */
  readOnly?: boolean
  /** how the open archive keeps up with WeChat, when it does */
  autoSyncNote?: string
  onSaveProfile: (profile: Profile) => void
  onSaveDictionary: (dictionary: Dictionary) => void
  onChangeMetrics: (metrics: MetricSettings) => void
  onSwitchArchive: (id: string) => void
  onDeleteArchive: (id: string) => void
  onExportData: () => void
  onGoImport: () => void
}) {
  const [draft, setDraft] = useState(profile)
  useEffect(() => setDraft(profile), [profile])
  const dirty = (Object.keys({ ...draft, ...profile }) as Array<keyof Profile>).some((key) => (draft[key] ?? '') !== (profile[key] ?? ''))

  const [words, setWords] = useState(() => ({ phrases: dictionary.phrases.join('\n'), firsts: dictionary.firsts.join('\n'), stopwords: dictionary.stopwords.join('\n') }))
  useEffect(() => {
    setWords({ phrases: dictionary.phrases.join('\n'), firsts: dictionary.firsts.join('\n'), stopwords: dictionary.stopwords.join('\n') })
  }, [dictionary])
  const wordsDirty = linesOf(words.phrases).join('\n') !== dictionary.phrases.join('\n')
    || linesOf(words.firsts).join('\n') !== dictionary.firsts.join('\n')
    || linesOf(words.stopwords).join('\n') !== dictionary.stopwords.join('\n')

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    onSaveProfile({
      myName: draft.myName.trim().slice(0, 8) || '我',
      partnerName: draft.partnerName.trim().slice(0, 8) || 'TA',
      anniversary: draft.anniversary,
      myBirthday: draft.myBirthday || undefined,
      partnerBirthday: draft.partnerBirthday || undefined,
      relation: draft.relation ?? 'lover',
    })
  }

  const handleWords = (event: FormEvent) => {
    event.preventDefault()
    onSaveDictionary({ phrases: linesOf(words.phrases), firsts: linesOf(words.firsts), stopwords: linesOf(words.stopwords) })
  }

  const relation = draft.relation ?? 'lover'
  const savedHint = readOnly ? '演示数据的修改不会保存' : '已保存在这份档案里'

  return (
    <div className="page-content">
      <PageIntro
        eyebrow="设置"
        icon={Settings2}
        title="让这份档案，更像你们的。"
        description="改一下彼此的称呼、记下重要的日子和你们自己的词，或者管理保存在这台设备上的聊天档案。"
      />

      <section className="lower-grid settings-grid">
        <form className="panel settings-form" onSubmit={handleSubmit}>
          <PanelHeading eyebrow="01 · 我们" title="称呼与日子" description="会用在所有图表、回放和纪念卡片里，每份档案各自保存。" action={<HeartHandshake size={18} className="heading-icon" aria-hidden="true" />} />
          <div className="field-grid">
            <label className="field">
              <span>我的称呼</span>
              <input type="text" maxLength={8} value={draft.myName} placeholder="我" onChange={(event) => setDraft({ ...draft, myName: event.target.value })} />
            </label>
            <label className="field">
              <span>对方的称呼</span>
              <input type="text" maxLength={8} value={draft.partnerName} placeholder="TA" onChange={(event) => setDraft({ ...draft, partnerName: event.target.value })} />
            </label>
            <div className="field field-wide">
              <span>你们的关系 <small>（影响「在一起 / 认识」等说法）</small></span>
              <div className="choice-row" role="radiogroup" aria-label="你们的关系">
                {relations.map(([value, label]) => (
                  <button key={value} type="button" role="radio" aria-checked={relation === value} className={`choice ${relation === value ? 'active' : ''}`} onClick={() => setDraft({ ...draft, relation: value })}>
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <label className="field field-wide">
              <span>{relation === 'lover' ? '在一起的日子' : '认识的日子'} <small>（可选，用来计算纪念日）</small></span>
              <div className="field-inline">
                <input type="date" value={draft.anniversary} onChange={(event) => setDraft({ ...draft, anniversary: event.target.value })} />
                {draft.anniversary ? <button type="button" className="ghost-button" onClick={() => setDraft({ ...draft, anniversary: '' })}>清除</button> : null}
              </div>
            </label>
            <BirthdayField label={`${draft.myName || '我'}的生日`} value={draft.myBirthday} onChange={(value) => setDraft({ ...draft, myBirthday: value })} />
            <BirthdayField label={`${draft.partnerName || 'TA'}的生日`} value={draft.partnerBirthday} onChange={(value) => setDraft({ ...draft, partnerBirthday: value })} />
          </div>
          <div className="form-actions">
            <button type="submit" className="primary-button" disabled={!dirty}><Save size={15} /> 保存</button>
            {dirty ? <button type="button" className="ghost-button" onClick={() => setDraft(profile)}>撤销修改</button> : <span className="form-hint">{savedHint}</span>}
          </div>
        </form>

        <form className="panel settings-form" onSubmit={handleWords}>
          <PanelHeading eyebrow="02 · 你们的词" title="自定义词典" description="昵称、口头禅和只有你们懂的梗。每行一个，可以写成「标签 = 词1 / 词2」。" action={<SpellCheck size={18} className="heading-icon" aria-hidden="true" />} />
          <div className="field-grid">
            <label className="field field-wide">
              <span>情话与昵称 <small>（加进「语言线索」的情话词典）</small></span>
              <textarea rows={3} value={words.phrases} placeholder={'猪猪\n小笨蛋 = 笨蛋 / 小笨蛋'} onChange={(event) => setWords({ ...words, phrases: event.target.value })} />
            </label>
            <label className="field field-wide">
              <span>「第一次说」 <small>（第一次出现的那条消息会成为关键时刻）</small></span>
              <textarea rows={2} value={words.firsts} placeholder={'想见你\n我们结婚吧'} onChange={(event) => setWords({ ...words, firsts: event.target.value })} />
            </label>
            <label className="field field-wide">
              <span>不统计的词 <small>（从高频词里去掉）</small></span>
              <textarea rows={2} value={words.stopwords} placeholder={'嗯嗯\n好的'} onChange={(event) => setWords({ ...words, stopwords: event.target.value })} />
            </label>
          </div>
          <div className="form-actions">
            <button type="submit" className="primary-button" disabled={!wordsDirty}><Save size={15} /> 保存</button>
            <span className="form-hint">{wordsDirty ? '保存后重新统计' : savedHint}</span>
          </div>
        </form>
      </section>

      <section className="lower-grid settings-grid">
        <article className="panel">
          <PanelHeading eyebrow="03 · 数据" title="本地档案" description="每个聊天对象一份档案，保存在这个浏览器的 IndexedDB 里，可以随时切换。" action={<Database size={18} className="heading-icon" aria-hidden="true" />} />
          <ul className="archive-list">
            {archives.map((archive) => {
              const active = archive.id === activeId
              return (
                <li key={archive.id} className={active ? 'active' : ''}>
                  <div>
                    <strong>{archive.title}</strong>
                    <span>{active && messageCount ? `${formatNumber(messageCount)} 条 · ${firstDate ? `${formatLongDate(firstDate)} — ${formatLongDate(lastDate)}` : ''}` : archive.detail}</span>
                  </div>
                  {active ? (
                    <span className="archive-current"><Check size={13} /> 正在查看</span>
                  ) : (
                    <button type="button" className="ghost-button" onClick={() => onSwitchArchive(archive.id)}><FolderOpen size={14} /> 打开</button>
                  )}
                  {archive.deletable ? (
                    <button
                      type="button"
                      className="icon-danger"
                      aria-label={`删除 ${archive.title}`}
                      title="删除这份档案"
                      onClick={() => {
                        if (window.confirm(`确定要从这台设备上删除「${archive.title}」吗？收藏、备注和词典会一起删除，无法恢复；原始的聊天导出文件不受影响。`)) onDeleteArchive(archive.id)
                      }}
                    >
                      <Trash2 size={14} />
                    </button>
                  ) : null}
                </li>
              )
            })}
          </ul>
          <div className="data-actions">
            <button type="button" className="secondary-button" onClick={onGoImport}><Upload size={15} /> 导入新的聊天</button>
            <button type="button" className="ghost-button" onClick={onExportData} disabled={!messageCount}><Download size={15} /> 导出「{sourceName}」</button>
          </div>
          {autoSyncNote ? <p className="settings-note"><RefreshCw size={14} /> {autoSyncNote}</p> : null}
          <p className="settings-note"><ShieldCheck size={14} /> 本机默认档案来自 local/default-archive.json，它的称呼、收藏和备注会写回这个文件。删除只影响本机。</p>
        </article>

        <article className="panel">
          <PanelHeading eyebrow="04 · 口径" title="怎么算" description="调整后所有页面立刻按新口径重新统计；这是这台设备上的偏好，对所有档案生效。" action={<Ruler size={18} className="heading-icon" aria-hidden="true" />} />
          <div className="field-grid">
            <label className="field field-wide">
              <span>一天从几点开始</span>
              <select value={metrics.dayStartHour} onChange={(event) => onChangeMetrics({ ...metrics, dayStartHour: Number(event.target.value) })}>
                <option value={0}>零点（按日历）</option>
                {[3, 4, 5, 6].map((hour) => <option key={hour} value={hour}>凌晨 {hour} 点（之前的消息算前一天）</option>)}
              </select>
            </label>
            <label className="field">
              <span>沉默多久算新的对话</span>
              <select value={metrics.sessionGapMinutes} onChange={(event) => onChangeMetrics({ ...metrics, sessionGapMinutes: Number(event.target.value) })}>
                {[30, 60, 120, 180, 360].map((minutes) => <option key={minutes} value={minutes}>{gapLabel(minutes)}</option>)}
              </select>
            </label>
            <label className="field">
              <span>凌晨消息截止到</span>
              <select value={metrics.lateNightEndHour} onChange={(event) => onChangeMetrics({ ...metrics, lateNightEndHour: Number(event.target.value) })}>
                {[3, 4, 5, 6].map((hour) => <option key={hour} value={hour}>{hour} 点</option>)}
              </select>
            </label>
          </div>
          <div className="form-actions">
            <button
              type="button"
              className="ghost-button"
              disabled={JSON.stringify(metrics) === JSON.stringify(DEFAULT_METRICS)}
              onClick={() => onChangeMetrics(DEFAULT_METRICS)}
            >
              恢复默认
            </button>
            <span className="form-hint">默认：凌晨 4 点换日，沉默 3 小时算新对话，凌晨到 5 点</span>
          </div>
        </article>
      </section>

      <section className="panel definitions-panel">
        <PanelHeading eyebrow="05 · 说明" title="这些数字是怎么算的" description="统计都在本地完成，下面是几个关键指标的定义。" action={<BookOpen size={18} className="heading-icon" aria-hidden="true" />} />
        <dl className="definitions">
          {definitions(metrics).map(([term, description]) => (
            <div key={term}><dt>{term}</dt><dd>{description}</dd></div>
          ))}
        </dl>
      </section>
    </div>
  )
}

/** Month and day only: a birthday repeats every year. */
function BirthdayField({ label, value, onChange }: { label: string; value?: string; onChange: (value: string) => void }) {
  const [month, day] = (value ?? '').split('-')
  const set = (nextMonth: string, nextDay: string) => onChange(nextMonth && nextDay ? `${nextMonth}-${nextDay}` : '')
  return (
    <div className="field">
      <span>{label} <small>（可选）</small></span>
      <div className="field-inline">
        <select aria-label={`${label}：月`} value={month ?? ''} onChange={(event) => set(event.target.value, day || '01')}>
          <option value="">月</option>
          {Array.from({ length: 12 }, (_, index) => String(index + 1).padStart(2, '0')).map((item) => <option key={item} value={item}>{Number(item)} 月</option>)}
        </select>
        <select aria-label={`${label}：日`} value={day ?? ''} onChange={(event) => set(month || '01', event.target.value)}>
          <option value="">日</option>
          {Array.from({ length: 31 }, (_, index) => String(index + 1).padStart(2, '0')).map((item) => <option key={item} value={item}>{Number(item)} 日</option>)}
        </select>
      </div>
    </div>
  )
}
