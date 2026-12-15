import { BookOpen, Database, Download, HeartHandshake, RotateCcw, Save, Settings2, ShieldCheck, Trash2 } from 'lucide-react'
import { useEffect, useState, type FormEvent } from 'react'
import { PageIntro, PanelHeading } from '../components/ui'
import { formatLongDate, formatNumber } from '../lib/format'
import type { Profile } from '../types'

const definitions: Array<[string, string]> = [
  ['一次对话', '两条消息间隔超过 3 小时，后一条就算新对话的开始；这条消息的发送者记为「先开口」。'],
  ['回复时长', '同一次对话里，说话人切换时两条消息的时间差。用中位数而不是平均数，避免一次「睡着了没回」拉高整体。'],
  ['活跃日均', '总消息数 ÷ 有聊天的天数，不把完全没聊的日子算进去。'],
  ['陪伴时间', '文字聊天 + 语音消息 + 接通的通话。文字聊天按「有消息往来的每一分钟算一分钟」计算，不含看消息和打字的间隙；边打电话边发消息的时间会被重复计入，所以是一个近似值。'],
  ['环比变化', '与当前区间等长、紧挨着的上一段时间相比；按年查看时与去年同期（同样的起止日期）相比；选择「完整档案」时不显示。'],
  ['同步', '从本机微信提取的档案会记住对方的微信号。打开网站时自动读取一次最新消息，也可以点侧栏的同步按钮；新提取的记录覆盖它涵盖的时间段，档案里更早的消息保留。'],
  ['高频词', '浏览器内置的中文分词（Intl.Segmenter），去掉常见虚词，按「出现在多少条消息里」计数。'],
  ['凌晨消息', '0:00 – 4:59 之间发出的消息。'],
]

export default function SettingsPage({
  profile,
  isDemo,
  isDefault,
  sourceName,
  messageCount,
  firstDate,
  lastDate,
  onSaveProfile,
  onExportData,
  onClearData,
  onGoImport,
}: {
  profile: Profile
  isDemo: boolean
  /** Showing this machine's default archive (local/default-archive.json). */
  isDefault?: boolean
  sourceName: string
  messageCount: number
  firstDate: string
  lastDate: string
  onSaveProfile: (profile: Profile) => void
  onExportData: () => void
  onClearData: () => void
  onGoImport: () => void
}) {
  const [draft, setDraft] = useState(profile)
  useEffect(() => setDraft(profile), [profile])
  const dirty = draft.myName !== profile.myName || draft.partnerName !== profile.partnerName || draft.anniversary !== profile.anniversary

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    onSaveProfile({
      myName: draft.myName.trim().slice(0, 8) || '我',
      partnerName: draft.partnerName.trim().slice(0, 8) || 'TA',
      anniversary: draft.anniversary,
    })
  }

  return (
    <div className="page-content">
      <PageIntro
        eyebrow="设置"
        icon={Settings2}
        title="让这份档案，更像你们的。"
        description="改一下彼此的称呼、记下在一起的日子，或者管理保存在这台设备上的聊天档案。"
      />

      <section className="lower-grid settings-grid">
        <form className="panel settings-form" onSubmit={handleSubmit}>
          <PanelHeading eyebrow="01 · 我们" title="称呼与纪念日" description="会用在所有图表、回放和纪念卡片里。" action={<HeartHandshake size={18} className="heading-icon" aria-hidden="true" />} />
          <div className="field-grid">
            <label className="field">
              <span>我的称呼</span>
              <input type="text" maxLength={8} value={draft.myName} placeholder="我" onChange={(event) => setDraft({ ...draft, myName: event.target.value })} />
            </label>
            <label className="field">
              <span>对方的称呼</span>
              <input type="text" maxLength={8} value={draft.partnerName} placeholder="TA" onChange={(event) => setDraft({ ...draft, partnerName: event.target.value })} />
            </label>
            <label className="field field-wide">
              <span>在一起的日子 <small>（可选，用来计算纪念日）</small></span>
              <div className="field-inline">
                <input type="date" value={draft.anniversary} onChange={(event) => setDraft({ ...draft, anniversary: event.target.value })} />
                {draft.anniversary ? <button type="button" className="ghost-button" onClick={() => setDraft({ ...draft, anniversary: '' })}>清除</button> : null}
              </div>
            </label>
          </div>
          <div className="form-actions">
            <button type="submit" className="primary-button" disabled={!dirty}><Save size={15} /> 保存</button>
            {dirty ? <button type="button" className="ghost-button" onClick={() => setDraft(profile)}>撤销修改</button> : <span className="form-hint">已保存在这台设备上</span>}
          </div>
        </form>

        <article className="panel">
          <PanelHeading eyebrow="02 · 数据" title="本地档案" description="聊天记录保存在浏览器的 IndexedDB 里，只有这台设备上的这个浏览器能读到。" action={<Database size={18} className="heading-icon" aria-hidden="true" />} />
          <dl className="archive-info">
            <div><dt>当前数据</dt><dd>{isDemo ? '演示数据（虚构）' : isDefault ? `${sourceName}（本机默认档案）` : sourceName}</dd></div>
            <div><dt>消息数量</dt><dd>{formatNumber(messageCount)} 条</dd></div>
            <div><dt>时间范围</dt><dd>{firstDate ? `${formatLongDate(firstDate)} — ${formatLongDate(lastDate)}` : '--'}</dd></div>
          </dl>
          <div className="data-actions">
            <button type="button" className="secondary-button" onClick={onGoImport}><Database size={15} /> 导入新的聊天记录</button>
            <button type="button" className="ghost-button" onClick={onExportData} disabled={!messageCount}><Download size={15} /> 导出标准化数据</button>
            {isDefault ? (
              <span className="form-hint"><RotateCcw size={13} /> 默认档案来自本机的 local/default-archive.json，用 npm run set-default 更新</span>
            ) : !isDemo ? (
              <button
                type="button"
                className="danger-button"
                onClick={() => {
                  if (window.confirm('确定要从这台设备上删除已导入的聊天档案吗？删除后无法恢复，页面会切回演示数据。')) onClearData()
                }}
              >
                <Trash2 size={15} /> 删除本地档案
              </button>
            ) : (
              <span className="form-hint"><RotateCcw size={13} /> 导入自己的记录后，演示数据会被替换</span>
            )}
          </div>
          <p className="settings-note"><ShieldCheck size={14} /> 导出的 JSON 可以在其他设备上重新导入；删除只影响本机，不会碰原始的聊天导出文件。</p>
        </article>
      </section>

      <section className="panel definitions-panel">
        <PanelHeading eyebrow="03 · 口径" title="这些数字是怎么算的" description="统计都在本地完成，下面是几个关键指标的定义。" action={<BookOpen size={18} className="heading-icon" aria-hidden="true" />} />
        <dl className="definitions">
          {definitions.map(([term, description]) => (
            <div key={term}><dt>{term}</dt><dd>{description}</dd></div>
          ))}
        </dl>
      </section>
    </div>
  )
}
