import {
  AlertTriangle,
  ArrowRight,
  Braces,
  Check,
  ClipboardPaste,
  Database,
  FileText,
  FileUp,
  Info,
  LoaderCircle,
  Rows3,
  ShieldCheck,
  Table2,
  UploadCloud,
  UserRound,
} from 'lucide-react'
import { useRef, useState, type ChangeEvent, type DragEvent } from 'react'
import { formatSourceFormat } from '../lib/importer'
import type { ChatImportResult, Speaker } from '../types'
import WeChatExtractPanel from './WeChatExtractPanel'
import type { ArchiveOrigin } from '../lib/snapshot'

interface ImportWorkspaceProps {
  draftText: string
  result: ChatImportResult | null
  roleMap: Record<string, Speaker>
  isParsing: boolean
  names: { me: string; partner: string }
  onDraftTextChange: (text: string) => void
  onFileSelected: (file: File) => void | Promise<void>
  onWeChatExtracted: (text: string, fileName: string, origin: ArchiveOrigin) => void
  onParseDraft: () => void
  onLoadDemo: () => void
  onRoleChange: (sender: string, role: Speaker | '') => void
  onLoadAnalysis: () => void
  onBackToDashboard: () => void
}

const typeLabels: Record<ChatImportResult['messages'][number]['type'], string> = {
  text: '文字',
  image: '图片',
  sticker: '表情',
  voice: '语音',
  video: '视频',
  call: '通话',
  link: '链接',
  system: '系统',
}

function StatusBadge({ result }: { result: ChatImportResult | null }) {
  if (!result) {
    return <span className="import-status neutral"><Info size={13} /> 等待源文件</span>
  }
  if (result.status === 'error') {
    return <span className="import-status error"><AlertTriangle size={13} /> 需要检查</span>
  }
  if (result.status === 'warning') {
    return <span className="import-status warning"><AlertTriangle size={13} /> 已解析 · 有提示</span>
  }
  return <span className="import-status ready"><Check size={13} /> 可以载入</span>
}

function SourceFormatIcon({ format }: { format: ChatImportResult['format'] }) {
  if (format === 'json') return <Braces size={18} aria-hidden="true" />
  if (format === 'csv') return <Table2 size={18} aria-hidden="true" />
  return <FileText size={18} aria-hidden="true" />
}

export default function ImportWorkspace({
  draftText,
  result,
  roleMap,
  isParsing,
  names,
  onDraftTextChange,
  onFileSelected,
  onWeChatExtracted,
  onParseDraft,
  onLoadDemo,
  onRoleChange,
  onLoadAnalysis,
  onBackToDashboard,
}: ImportWorkspaceProps) {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [isDragging, setIsDragging] = useState(false)

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (file) void onFileSelected(file)
    event.target.value = ''
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setIsDragging(false)
    const file = event.dataTransfer.files?.[0]
    if (file) void onFileSelected(file)
  }

  const hasBothRoles = Object.values(roleMap).includes('me') && Object.values(roleMap).includes('partner')
  const needsRoleMapping = (result?.participants.length ?? 0) > 1
  const canLoad = Boolean(result?.messages.length) && (!needsRoleMapping || hasBothRoles)
  const roleAssignedCount = result?.participants.filter((participant) => roleMap[participant.name]).length ?? 0
  const previewMessages = result?.messages.slice(0, 8) ?? []
  const supportedFormats = [
    { title: '微信文本', detail: '「2025-02-14 20:31:02 昵称」+ 下一行内容，或「昵称: 内容」同一行' },
    { title: '备份工具 CSV', detail: '含 StrTime / CreateTime、IsSender、StrContent、Type 等列（如留痕、WeChatMsg 导出）' },
    { title: 'JunHaiChatExport', detail: '导出的 chat_昵称.csv 或 .json 可直接拖入，自动识别对方身份并过滤系统消息' },
    { title: 'JSON', detail: '消息数组，字段如 timestamp / sender / content / isMe / type' },
  ]

  return (
    <div className="import-page">
      <section className="import-hero">
        <div>
          <div className="eyebrow"><Database size={14} aria-hidden="true" /> 数据入口 · SOURCE BUILDER</div>
          <h1>先把聊天记录，变成一份干净的源数据。</h1>
          <p>从本机微信一键提取，或选择一份导出文件，识别、拆行和字段标准化都在本地完成。原始内容不会离开当前设备。</p>
        </div>
        <div className="import-privacy-lockup">
          <ShieldCheck size={19} aria-hidden="true" />
          <div>
            <strong>本地解析</strong>
            <span>不上传 · 可回看 · 可重置</span>
          </div>
        </div>
      </section>

      <section className="import-stepper" aria-label="数据准备步骤">
        <div className="import-step active"><span>01</span><strong>选择源文件</strong><small>TXT · JSON · CSV</small></div>
        <ArrowRight className="import-step-arrow" size={16} aria-hidden="true" />
        <div className={`import-step ${result?.messages.length ? 'active' : ''}`}><span>02</span><strong>校对身份</strong><small>{names.me} / {names.partner}</small></div>
        <ArrowRight className="import-step-arrow" size={16} aria-hidden="true" />
        <div className={`import-step ${canLoad && roleAssignedCount > 0 ? 'active' : ''}`}><span>03</span><strong>生成档案</strong><small>进入分析工作台</small></div>
      </section>

      <WeChatExtractPanel onExtracted={onWeChatExtracted} />

      <section className="import-grid">
        <article className="panel import-input-panel">
          <div className="import-panel-heading">
            <div>
              <div className="panel-eyebrow">SOURCE · 01</div>
              <h2>导入微信聊天记录</h2>
            </div>
            <StatusBadge result={result} />
          </div>

          <div
            className={`dropzone ${isDragging ? 'dragging' : ''}`}
            onDragEnter={(event) => { event.preventDefault(); setIsDragging(true) }}
            onDragOver={(event) => event.preventDefault()}
            onDragLeave={() => setIsDragging(false)}
            onDrop={handleDrop}
          >
            <div className="dropzone-icon"><UploadCloud size={22} aria-hidden="true" /></div>
            <strong>{isDragging ? '松开以开始解析' : '拖入微信导出文件'}</strong>
            <span>支持 .txt · .json · .csv / .tsv</span>
            <button className="secondary-button" type="button" onClick={() => fileInputRef.current?.click()}>
              <FileUp size={15} aria-hidden="true" />
              选择文件
            </button>
            <input ref={fileInputRef} className="visually-hidden" type="file" accept=".txt,.json,.csv,.tsv" onChange={handleFileChange} />
          </div>

          <div className="import-divider"><span>或粘贴一小段源文本</span></div>

          <label className="import-textarea-label" htmlFor="source-text">
            <span><ClipboardPaste size={14} /> 源文本</span>
            <small>{draftText.length ? `${draftText.length.toLocaleString('zh-CN')} 字符` : '还没有输入'}</small>
          </label>
          <textarea
            id="source-text"
            className="source-textarea"
            value={draftText}
            onChange={(event) => onDraftTextChange(event.target.value)}
            placeholder={'2025-02-14 20:31:02 我\n今晚想吃什么？\n2025-02-14 20:31:20 小满\n都可以，听你的'}
            spellCheck={false}
          />
          <div className="import-actions">
            <button className="primary-button" type="button" disabled={isParsing || !draftText.trim()} onClick={onParseDraft}>
              {isParsing ? <LoaderCircle size={15} className="spin" /> : <Rows3 size={15} />}
              {isParsing ? '正在解析' : '解析源文本'}
            </button>
            <button className="ghost-button" type="button" onClick={onLoadDemo}>
              载入演示样例
            </button>
          </div>
          <p className="import-footnote"><Info size={13} /> 先解析一小段样例，确认格式后再导入完整档案。</p>
          <div className="format-guide">
            {supportedFormats.map((format) => (
              <div key={format.title}><strong>{format.title}</strong><span>{format.detail}</span></div>
            ))}
          </div>
        </article>

        <article className="panel source-result-panel">
          <div className="import-panel-heading">
            <div>
              <div className="panel-eyebrow">SOURCE · 02</div>
              <h2>源数据状态</h2>
            </div>
            {result ? <span className="format-chip"><SourceFormatIcon format={result.format} /> {formatSourceFormat(result.format)}</span> : null}
          </div>

          {result ? (
            <>
              <div className="source-file-row">
                <div className="source-file-icon"><FileText size={17} /></div>
                <div className="source-file-copy"><strong>{result.fileName}</strong><span>{result.rawText.length.toLocaleString('zh-CN')} 字符 · {result.totalLines} 行原文</span></div>
                <StatusBadge result={result} />
              </div>
              <div className="source-stat-grid">
                <div><span>识别消息</span><strong>{result.detectedRows.toLocaleString('zh-CN')}</strong></div>
                <div><span>参与者</span><strong>{result.participants.length}</strong></div>
                <div><span>跳过行</span><strong className={result.skippedRows ? 'warning-number' : ''}>{result.skippedRows}</strong></div>
              </div>
              <div className="source-schema">
                <span>标准字段</span>
                <code>timestamp</code><code>sender</code><code>role</code><code>content</code><code>type</code>
              </div>
              <div className="source-result-note">
                <Check size={14} /> 已生成可供分析模块读取的标准消息记录
              </div>
            </>
          ) : (
            <div className="source-empty-state">
              <div className="source-empty-icon"><Database size={23} /></div>
              <strong>还没有源数据</strong>
              <span>文件解析完成后，字段统计和数据质量会显示在这里。</span>
            </div>
          )}
        </article>
      </section>

      {result ? (
        <>
          <section className="panel identity-panel">
            <div className="import-panel-heading">
              <div>
                <div className="panel-eyebrow">SOURCE · 03</div>
                <h2>校对参与者身份</h2>
                <p>把原始发送者映射成分析中的「{names.me}」和「{names.partner}」，原始昵称仍会保留在源记录里。</p>
              </div>
              <span className="mapping-count"><UserRound size={14} /> {roleAssignedCount} / {result.participants.length} 已分配</span>
            </div>
            {result.participants.length ? (
              <div className="participant-grid">
                {result.participants.map((participant) => (
                  <div className="participant-row" key={participant.name}>
                    <div className="participant-avatar">{participant.name.slice(0, 1).toUpperCase()}</div>
                    <div className="participant-copy"><strong>{participant.name}</strong><span>{participant.messageCount.toLocaleString('zh-CN')} 条 · {participant.firstSeen.slice(5).replace('-', '/')} — {participant.lastSeen.slice(5).replace('-', '/')}</span></div>
                    <select
                      aria-label={`${participant.name} 的身份`}
                      value={roleMap[participant.name] ?? ''}
                      onChange={(event) => onRoleChange(participant.name, event.target.value as Speaker | '')}
                    >
                      <option value="">未分配</option>
                      <option value="me">{names.me}</option>
                      <option value="partner">{names.partner}</option>
                    </select>
                  </div>
                ))}
              </div>
            ) : <div className="inline-empty">没有可用于身份映射的参与者。</div>}
          </section>

          <section className="import-detail-grid">
            <article className="panel preview-panel">
              <div className="import-panel-heading">
                <div><div className="panel-eyebrow">PREVIEW · 04</div><h2>标准化记录预览</h2></div>
                <span className="preview-count">前 {previewMessages.length} 条</span>
              </div>
              {previewMessages.length ? (
                <div className="preview-table-wrap">
                  <table className="preview-table">
                    <thead><tr><th>时间</th><th>发送者</th><th>角色</th><th>内容</th><th>类型</th></tr></thead>
                    <tbody>
                      {previewMessages.map((message) => (
                        <tr key={message.id}>
                          <td className="nowrap">{message.date.slice(5).replace('-', '/')} {message.time}</td>
                          <td>{message.rawSender}</td>
                          <td><span className={`role-pill ${roleMap[message.rawSender] ?? 'unassigned'}`}>{roleMap[message.rawSender] === 'me' ? names.me : roleMap[message.rawSender] === 'partner' ? names.partner : '待分配'}</span></td>
                          <td className="preview-content">{message.content}</td>
                          <td><span className="type-text">{typeLabels[message.type]}</span></td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : <div className="inline-empty">暂无可预览记录。</div>}
            </article>

            <article className="panel diagnostics-panel">
              <div className="import-panel-heading">
                <div><div className="panel-eyebrow">QUALITY · 05</div><h2>解析诊断</h2></div>
                <span className={`diagnostic-count ${result.diagnostics.some((item) => item.severity === 'error') ? 'has-error' : ''}`}>{result.diagnostics.length} 条</span>
              </div>
              {result.diagnostics.length ? (
                <div className="diagnostic-list" aria-live="polite">
                  {result.diagnostics.slice(0, 7).map((diagnostic, index) => (
                    <div className={`diagnostic-row ${diagnostic.severity}`} key={`${diagnostic.message}-${index}`}>
                      {diagnostic.severity === 'error' ? <AlertTriangle size={15} /> : diagnostic.severity === 'warning' ? <AlertTriangle size={15} /> : <Info size={15} />}
                      <div><strong>{diagnostic.message}</strong>{diagnostic.line ? <span>第 {diagnostic.line} 行</span> : null}{diagnostic.detail ? <small>{diagnostic.detail}</small> : null}</div>
                    </div>
                  ))}
                  {result.diagnostics.length > 7 ? <span className="diagnostic-more">还有 {result.diagnostics.length - 7} 条提示未展开</span> : null}
                </div>
              ) : (
                <div className="diagnostic-ok"><Check size={18} /><strong>没有发现格式问题</strong><span>这份源数据可以直接进入分析模块。</span></div>
              )}
            </article>
          </section>

          <section className="import-complete-bar">
            <div><strong>源数据已经准备好了吗？</strong><span>{canLoad ? '确认身份后，分析页面会使用这份标准化记录。' : '请先把参与者分配为「{names.me}」和「{names.partner}」，再载入分析。'}</span></div>
            <div className="import-complete-actions">
              <button className="ghost-button" type="button" onClick={onBackToDashboard}>返回总览</button>
              <button className="primary-button" type="button" disabled={!canLoad} onClick={onLoadAnalysis}><span>载入分析工作台</span><ArrowRight size={15} /></button>
            </div>
          </section>
        </>
      ) : null}
    </div>
  )
}
