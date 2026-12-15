import { AlertTriangle, FolderOpen, KeyRound, LoaderCircle, MessageCircleHeart, RefreshCw, Search, Sparkles, Wand2, Zap } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ArchiveOrigin } from '../lib/snapshot'
import { autoImportKeys, BridgeUnavailableError, fetchChat, fetchSessions, fetchStatus, importKeys, loadSavedDir, saveDir, type SessionListing, type WeChatSession } from '../lib/wechatBridge'

interface WeChatExtractPanelProps {
  /** Receives the extracted chat as importer-ready JSON text. */
  onExtracted: (text: string, fileName: string, origin: ArchiveOrigin) => void
}

type Status =
  | { kind: 'loading' }
  | { kind: 'scanning' }
  | { kind: 'ready'; listing: SessionListing }
  | { kind: 'unavailable'; message: string }
  | { kind: 'error'; message: string }

const PAGE_SIZE = 12

function formatDay(seconds: number) {
  if (!seconds) return '时间未知'
  const date = new Date(seconds * 1000)
  return `${date.getFullYear()}/${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}`
}

function formatStamp(iso: string | null) {
  if (!iso) return '未知时间'
  return new Date(iso).toLocaleString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function matches(session: WeChatSession, query: string) {
  if (!query) return true
  const needle = query.toLowerCase()
  return [session.name, session.remark, session.nickname, session.username].some((value) => value.toLowerCase().includes(needle))
}

export default function WeChatExtractPanel({ onExtracted }: WeChatExtractPanelProps) {
  const [dirInput, setDirInput] = useState(loadSavedDir)
  const [status, setStatus] = useState<Status>({ kind: 'loading' })
  const [query, setQuery] = useState('')
  const [limit, setLimit] = useState(PAGE_SIZE)
  const [extracting, setExtracting] = useState<string | null>(null)
  const [extractError, setExtractError] = useState('')
  const [keyText, setKeyText] = useState('')
  const [keyBusy, setKeyBusy] = useState(false)
  const [keyMsg, setKeyMsg] = useState('')
  const autoTried = useRef(false)

  const connect = useCallback(async (dir: string) => {
    setStatus({ kind: 'loading' })
    setExtractError('')
    try {
      // First visit with no keys yet but WeChat data present → extract keys from memory automatically.
      if (!autoTried.current) {
        autoTried.current = true
        let canAuto = false
        try {
          const s = await fetchStatus()
          canAuto = !s.canLive && Boolean(s.dbStorage) && s.keyCount === 0
        } catch {
          // status unavailable (static host etc.) — skip auto-scan, fall through
        }
        if (canAuto) {
          setStatus({ kind: 'scanning' })
          try {
            await autoImportKeys()
          } catch {
            // scan failed (WeChat not running, etc.) — fall back to whatever source is available
          }
        }
      }
      const listing = await fetchSessions(dir)
      saveDir(dir)
      setStatus({ kind: 'ready', listing })
    } catch (error) {
      const message = error instanceof Error ? error.message : '读取失败'
      setStatus(error instanceof BridgeUnavailableError ? { kind: 'unavailable', message } : { kind: 'error', message })
    }
  }, [])

  useEffect(() => {
    void connect(loadSavedDir())
  }, [connect])

  const visible = useMemo(() => {
    if (status.kind !== 'ready') return []
    return status.listing.sessions.filter((session) => matches(session, query.trim()))
  }, [status, query])

  const submitKeys = async () => {
    const text = keyText.trim()
    if (!text) return
    setKeyBusy(true)
    setKeyMsg('')
    try {
      const { added, total } = await importKeys(text)
      setKeyText('')
      setKeyMsg(`已导入 ${added} 把密钥（共 ${total} 把），正在用实时数据重新读取…`)
      await connect(dirInput.trim())
    } catch (error) {
      setKeyMsg(`导入失败：${error instanceof Error ? error.message : '未知错误'}`)
    } finally {
      setKeyBusy(false)
    }
  }

  const autoScan = async () => {
    setKeyBusy(true)
    setKeyMsg('正在从运行中的微信内存里提取密钥，约 10–30 秒，请勿关闭微信…')
    try {
      const { added, total } = await autoImportKeys()
      setKeyMsg(`已自动获取 ${added} 把新密钥（共 ${total} 把），正在用实时数据重新读取…`)
      await connect(dirInput.trim())
    } catch (error) {
      setKeyMsg(`自动获取失败：${error instanceof Error ? error.message : '未知错误'}`)
    } finally {
      setKeyBusy(false)
    }
  }

  const extract = async (session: WeChatSession) => {
    if (status.kind !== 'ready') return
    setExtracting(session.username)
    setExtractError('')
    try {
      const text = await fetchChat(status.listing.dir, session.username)
      onExtracted(text, `微信_${session.name}.json`, { kind: 'wechat', username: session.username, name: session.name })
    } catch (error) {
      setExtractError(`「${session.name}」提取失败：${error instanceof Error ? error.message : '未知错误'}`)
    } finally {
      setExtracting(null)
    }
  }

  return (
    <section className="panel wechat-panel">
      <div className="import-panel-heading">
        <div>
          <div className="panel-eyebrow">SOURCE · 00</div>
          <h2>从本机微信一键提取</h2>
          <p>直接读取 JunHaiChatExport 解密后的微信数据库，选一个联系人即可提取全部私聊记录并生成档案。只在本机读取，不会上传任何内容。</p>
        </div>
        {status.kind === 'ready'
          ? (
            <span className={`import-status ${status.listing.mode === 'live' ? 'live' : 'ready'}`}>
              {status.listing.mode === 'live' ? <Zap size={13} /> : <MessageCircleHeart size={13} />}
              {status.listing.mode === 'live' ? '实时' : '导出'} · {status.listing.sessions.length} 个私聊
            </span>
          )
          : status.kind === 'scanning'
            ? <span className="import-status neutral"><LoaderCircle size={13} className="spin" /> 获取密钥中</span>
            : status.kind === 'loading'
              ? <span className="import-status neutral"><LoaderCircle size={13} className="spin" /> 正在读取</span>
              : <span className="import-status warning"><AlertTriangle size={13} /> 未连接</span>}
      </div>

      <form
        className="wechat-dir-row"
        onSubmit={(event) => {
          event.preventDefault()
          void connect(dirInput.trim())
        }}
      >
        <label className="wechat-dir-field">
          <FolderOpen size={15} aria-hidden="true" />
          <input
            value={dirInput}
            onChange={(event) => setDirInput(event.target.value)}
            placeholder="JunHaiChatExport 安装目录，留空则自动查找"
            spellCheck={false}
            aria-label="JunHaiChatExport 目录"
          />
        </label>
        <button className="secondary-button" type="submit" disabled={status.kind === 'loading'}>
          <RefreshCw size={14} aria-hidden="true" />
          {status.kind === 'ready' ? '重新读取' : '连接'}
        </button>
      </form>

      <details className="wechat-keys">
        <summary><KeyRound size={14} aria-hidden="true" /> 数据库密钥 · 启用实时解密</summary>
        <p>
          启用实时解密后，本程序直接解密本机微信的 <code>db_storage</code>，数据始终最新，<strong>无需 JunHaiChatExport</strong>。
          密钥只保存在本机 <code>~/.visual-chat-analysis/</code>，不会上传。
        </p>
        <div className="wechat-keys-auto">
          <button className="primary-button" type="button" disabled={keyBusy} onClick={() => void autoScan()}>
            {keyBusy ? <LoaderCircle size={14} className="spin" /> : <Wand2 size={14} />}
            {keyBusy ? '处理中…' : '自动获取密钥（从运行中的微信）'}
          </button>
          <span className="wechat-keys-hint">需要微信正在运行并已登录。首次约 10–30 秒，读取微信进程内存，全程本地。</span>
        </div>
        {keyMsg ? <div className="wechat-keys-msg">{keyMsg}</div> : null}
        <details className="wechat-keys-manual">
          <summary>或手动粘贴密钥</summary>
          <textarea
            value={keyText}
            onChange={(event) => setKeyText(event.target.value)}
            placeholder={'salt  00..  key  9a..\nsalt  08..  key  43..\n（salt 为 32 位十六进制，key 为 64 位十六进制）'}
            rows={5}
            spellCheck={false}
            aria-label="数据库密钥"
          />
          <div className="wechat-keys-actions">
            <button className="secondary-button" type="button" disabled={keyBusy || !keyText.trim()} onClick={() => void submitKeys()}>
              {keyBusy ? <LoaderCircle size={14} className="spin" /> : <KeyRound size={14} />}
              {keyBusy ? '导入中' : '导入密钥'}
            </button>
          </div>
        </details>
      </details>

      {status.kind === 'scanning' ? (
        <div className="wechat-notice">
          <LoaderCircle size={15} className="spin" />
          <div>
            <strong>正在从运行中的微信获取数据库密钥…</strong>
            <span>首次约 10–30 秒，读取微信进程内存，全程本地，请勿关闭微信。之后会自动缓存，不再重复。</span>
          </div>
        </div>
      ) : null}

      {status.kind === 'loading' ? (
        <div className="wechat-meta"><span>首次启用实时解密时需要解密本机数据库，可能需要几十秒，请稍候…</span></div>
      ) : null}

      {status.kind === 'unavailable' ? (
        <div className="wechat-notice">
          <AlertTriangle size={15} />
          <div>
            <strong>{status.message}</strong>
            <span>一键提取需要本机的 Node 服务读取数据库：请在项目目录运行 <code>npm run dev</code>（或 <code>npm run preview</code>）后用它打开本页。也可以继续用下方的文件导入。</span>
          </div>
        </div>
      ) : null}

      {status.kind === 'error' ? (
        <div className="wechat-notice">
          <AlertTriangle size={15} />
          <div>
            <strong>还没有可读取的数据</strong>
            <span>{status.message}</span>
          </div>
        </div>
      ) : null}

      {status.kind === 'ready' ? (
        <>
          <div className="wechat-meta">
            <span>数据库：<code>{status.listing.dir}</code></span>
            {status.listing.mode === 'live'
              ? <span>实时解密本机微信数据库 · 每次读取都会自动更新最新消息（更新于 {formatStamp(status.listing.decryptedAt)}）</span>
              : <span>读取 JunHaiChatExport 解密副本（{formatStamp(status.listing.decryptedAt)}）· 导入密钥后可改用实时解密，新消息无需再手动解密</span>}
          </div>
          <label className="wechat-search">
            <Search size={14} aria-hidden="true" />
            <input
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setLimit(PAGE_SIZE)
              }}
              placeholder="搜索备注、昵称或微信号"
              aria-label="搜索联系人"
            />
          </label>
          {extractError ? <div className="wechat-error"><AlertTriangle size={14} /> {extractError}</div> : null}
          {visible.length ? (
            <div className="wechat-session-grid">
              {visible.slice(0, limit).map((session) => (
                <div className="participant-row wechat-session" key={session.username}>
                  <div className="participant-avatar">{session.name.slice(0, 1).toUpperCase()}</div>
                  <div className="participant-copy">
                    <strong title={session.username}>
                      {session.name}
                      {session.remark && session.nickname && session.nickname !== session.remark ? <em>{session.nickname}</em> : null}
                    </strong>
                    <span>约 {session.approxCount.toLocaleString('zh-CN')} 条 · 最近 {formatDay(session.lastTime)}</span>
                  </div>
                  <button
                    className="primary-button wechat-extract-button"
                    type="button"
                    disabled={extracting !== null}
                    onClick={() => void extract(session)}
                  >
                    {extracting === session.username ? <LoaderCircle size={14} className="spin" /> : <Sparkles size={14} />}
                    {extracting === session.username ? '提取中' : '提取并分析'}
                  </button>
                </div>
              ))}
            </div>
          ) : <div className="inline-empty">没有匹配的联系人。</div>}
          {visible.length > limit ? (
            <button className="ghost-button wechat-more" type="button" onClick={() => setLimit((current) => current + PAGE_SIZE * 2)}>
              显示更多（还有 {visible.length - limit} 个）
            </button>
          ) : null}
        </>
      ) : null}
    </section>
  )
}
