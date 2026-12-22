import { ArrowDownToLine, ArrowLeft, ArrowUpToLine, Bookmark, CalendarSearch, ListPlus, LoaderCircle, MessageCircleMore, MessagesSquare, NotebookPen, Pause, Play, Search, Shuffle, X } from 'lucide-react'
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { EmptyState, PageIntro, Segmented } from '../components/ui'
import Thread from '../components/Thread'
import { messageKey } from '../lib/archive'
import { formatLongDate, formatNumber } from '../lib/format'
import { weekdayLabel } from '../lib/time'
import type { ArchiveComment, ChatMessage, Profile, Speaker } from '../types'

export interface ReplayTarget {
  messageId?: string
  date?: string
  query?: string
  nonce: number
}

const PAGE = 150
const MAX_RESULTS = 300

type SpeakerFilter = 'all' | Speaker

function highlight(text: string, query: string): ReactNode {
  if (!query) return text
  const lower = text.toLowerCase()
  const needle = query.toLowerCase()
  const parts: ReactNode[] = []
  let cursor = 0
  let index = lower.indexOf(needle)
  while (index >= 0) {
    if (index > cursor) parts.push(text.slice(cursor, index))
    parts.push(<mark key={index}>{text.slice(index, index + needle.length)}</mark>)
    cursor = index + needle.length
    index = lower.indexOf(needle, cursor)
  }
  if (cursor < text.length) parts.push(text.slice(cursor))
  return parts
}

/** A day's note: shown under the date, editable in place. */
function DayNote({ date, note, author, readOnly, onSave }: { date: string; note?: string; author?: string; readOnly?: boolean; onSave?: (date: string, text: string, was: string) => void }) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(note ?? '')
  // the note as it was when editing began: the other person may change it while this one types
  const [was, setWas] = useState('')
  const edit = () => {
    setDraft(note ?? '')
    setWas(note ?? '')
    setEditing(true)
  }
  if (editing && onSave) {
    return (
      <form
        className="day-note editing"
        onSubmit={(event) => {
          event.preventDefault()
          onSave(date, draft.trim(), was)
          setEditing(false)
        }}
      >
        <textarea autoFocus rows={2} maxLength={500} value={draft} placeholder="这一天发生了什么？写给以后的你们看" onChange={(event) => setDraft(event.target.value)} />
        <div>
          <button type="submit" className="primary-button">保存</button>
          <button type="button" className="ghost-button" onClick={() => setEditing(false)}>取消</button>
        </div>
      </form>
    )
  }
  if (note) {
    return (
      <div className="day-note">
        <NotebookPen size={13} aria-hidden="true" />
        <p>{note}{author ? <small> —— {author}</small> : null}</p>
        {!readOnly && onSave ? <button type="button" className="text-button" onClick={edit}>编辑</button> : null}
      </div>
    )
  }
  return !readOnly && onSave ? (
    <button type="button" className="day-note-add" onClick={edit}><NotebookPen size={12} /> 写一句备注</button>
  ) : null
}

export default function ReplayPage({
  messages,
  profile,
  target,
  bookmarks,
  notes,
  readOnly,
  onToggleBookmark,
  onSaveNote,
  onAddWish,
  comments,
  people,
  self,
  onAddComment,
  onRemoveComment,
  noteBy,
  voiceSource,
}: {
  messages: ChatMessage[]
  profile: Profile
  target: ReplayTarget | null
  /** message keys (see messageKey) */
  bookmarks?: string[]
  /** YYYY-MM-DD → note */
  notes?: Record<string, string>
  /** in a snapshot: bookmarks and notes are shown but can't be changed */
  readOnly?: boolean
  onToggleBookmark?: (message: ChatMessage) => void
  onSaveNote?: (date: string, text: string, was: string) => void
  /** puts a text message on the wish list */
  onAddWish?: (message: ChatMessage) => void
  comments: ArchiveComment[]
  /** the two names by who they really are, whichever perspective the page is in */
  people: { me: string; partner: string }
  /** who is looking at this page */
  self: Speaker
  /** `on` is a message key or `day:YYYY-MM-DD` */
  onAddComment?: (on: string, text: string) => void
  onRemoveComment?: (id: string) => void
  /** who last wrote each day's note */
  noteBy?: Record<string, Speaker>
  /** where a voice message can be played from; absent when the chat isn't on this computer */
  voiceSource?: (message: ChatMessage) => string
}) {
  const audio = useRef<HTMLAudioElement | null>(null)
  const [voice, setVoice] = useState<{ id: string; state: 'loading' | 'playing' | 'error' } | null>(null)
  useEffect(() => () => audio.current?.pause(), [])
  const playVoice = (message: ChatMessage) => {
    if (!voiceSource) return
    const player = audio.current ?? new Audio()
    audio.current = player
    if (voice?.id === message.id && voice.state === 'playing') {
      player.pause()
      setVoice(null)
      return
    }
    player.pause()
    setVoice({ id: message.id, state: 'loading' })
    player.src = voiceSource(message)
    player.onplaying = () => setVoice({ id: message.id, state: 'playing' })
    player.onended = () => setVoice(null)
    player.onerror = () => setVoice({ id: message.id, state: 'error' })
    void player.play().catch(() => setVoice({ id: message.id, state: 'error' }))
  }
  const bookmarked = useMemo(() => new Set(bookmarks ?? []), [bookmarks])
  /** Instead of the chat: only what was bookmarked, or only what has comments. */
  const [list, setList] = useState<'favorites' | 'comments' | null>(null)
  /** The message whose buttons are showing: a tap does on a phone what hovering does with a mouse. */
  const [touchedId, setTouchedId] = useState<string | null>(null)
  /** What a comment is being written on (see ArchiveComment.on). */
  const [writingOn, setWritingOn] = useState<string | null>(null)
  const threads = useMemo(() => {
    const map = new Map<string, ArchiveComment[]>()
    comments.forEach((comment) => map.set(comment.on, [...(map.get(comment.on) ?? []), comment]))
    return map
  }, [comments])
  const thread = (on: string) => (
    <Thread
      comments={threads.get(on) ?? []}
      people={people}
      self={self}
      writing={writingOn === on}
      onAdd={onAddComment ? (text) => onAddComment(on, text) : undefined}
      onRemove={onRemoveComment}
      onClose={() => setWritingOn(null)}
    />
  )
  const names = { me: profile.myName, partner: profile.partnerName }
  const [window_, setWindow] = useState(() => ({ start: Math.max(0, messages.length - PAGE), end: messages.length }))
  const [highlightId, setHighlightId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [speaker, setSpeaker] = useState<SpeakerFilter>('all')
  const [contextMode, setContextMode] = useState(false)
  const [jumpDate, setJumpDate] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const scrollToId = useRef<string | 'bottom' | null>('bottom')
  const preserveFrom = useRef<number | null>(null)

  const indexById = useMemo(() => new Map(messages.map((message, index) => [message.id, index])), [messages])

  const focusIndex = (index: number, id: string | null) => {
    const start = Math.max(0, index - 60)
    setWindow({ start, end: Math.min(messages.length, start + PAGE + 60) })
    setHighlightId(id)
    scrollToId.current = id ?? messages[index]?.id ?? null
  }

  const jumpToDate = (date: string) => {
    const index = messages.findIndex((message) => message.date >= date)
    if (index < 0) return
    setContextMode(true)
    focusIndex(index, null)
    scrollToId.current = messages[index].id
  }

  // external navigation (from charts, milestones, recent messages)
  useEffect(() => {
    if (!target) return
    setQuery(target.query ?? '')
    setContextMode(false)
    if (target.query) {
      setSpeaker('all')
      return
    }
    if (target.messageId && indexById.has(target.messageId)) {
      focusIndex(indexById.get(target.messageId) ?? 0, target.messageId)
    } else if (target.date) {
      jumpToDate(target.date)
      setJumpDate(target.date)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target?.nonce])

  // reset when a different archive is loaded
  useEffect(() => {
    if (target) return
    setWindow({ start: Math.max(0, messages.length - PAGE), end: messages.length })
    scrollToId.current = 'bottom'
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messages])

  const results = useMemo(() => {
    if (list) {
      const seenDays = new Set<string>()
      const matched = messages.filter((message) => {
        if (list === 'favorites') return bookmarked.has(messageKey(message))
        // a day's comments are listed by its first message
        const day = `day:${message.date}`
        const first = threads.has(day) && !seenDays.has(day)
        if (first) seenDays.add(day)
        return first || threads.has(messageKey(message))
      })
      return { total: matched.length, mine: matched.filter((message) => message.speaker === 'me').length, items: [...matched].reverse() }
    }
    const needle = query.trim().toLowerCase()
    if (!needle) return null
    const matched = messages.filter((message) =>
      (speaker === 'all' || message.speaker === speaker) && message.content.toLowerCase().includes(needle),
    )
    return {
      total: matched.length,
      mine: matched.filter((message) => message.speaker === 'me').length,
      items: matched.slice(-MAX_RESULTS).reverse(),
    }
  }, [messages, query, speaker, list, bookmarked, threads])

  const visible = messages.slice(window_.start, window_.end)
  const showResults = Boolean(results) && !contextMode

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list) return
    if (preserveFrom.current !== null) {
      list.scrollTop += list.scrollHeight - preserveFrom.current
      preserveFrom.current = null
      return
    }
    const id = scrollToId.current
    if (!id) return
    scrollToId.current = null
    if (id === 'bottom') {
      list.scrollTop = list.scrollHeight
      return
    }
    const element = list.querySelector<HTMLElement>(`[data-id="${id}"]`)
    if (element) list.scrollTop = element.offsetTop - list.clientHeight / 2 + element.clientHeight / 2
  })

  const loadEarlier = () => {
    preserveFrom.current = listRef.current?.scrollHeight ?? null
    setWindow((current) => ({ ...current, start: Math.max(0, current.start - PAGE) }))
  }

  const loadLater = () => setWindow((current) => ({ ...current, end: Math.min(messages.length, current.end + PAGE) }))

  const randomDay = () => {
    const dates = [...new Set(messages.map((message) => message.date))]
    const date = dates[Math.floor(Math.random() * dates.length)]
    setJumpDate(date)
    jumpToDate(date)
  }

  if (!messages.length) {
    return <div className="page-content"><EmptyState label="导入聊天后，就可以在这里回放每一条消息" /></div>
  }

  return (
    <div className="page-content replay-page">
      <PageIntro
        eyebrow="聊天回放"
        icon={MessagesSquare}
        title="回到当时的对话里。"
        description="按日期跳转、搜索关键词，或者随机翻到某一天。所有内容只在本地浏览器里读取。"
      />

      <section className="replay-layout">
        <aside className="panel replay-tools">
          <label className="replay-search">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              placeholder="搜索聊天内容，如「晚安」"
              value={query}
              onChange={(event) => {
                setQuery(event.target.value)
                setList(null)
                setContextMode(false)
              }}
            />
            {query ? <button type="button" aria-label="清空搜索" onClick={() => { setQuery(''); setContextMode(false) }}><X size={14} /></button> : null}
          </label>
          {query ? <Segmented
            label="按发送者筛选搜索结果"
            value={speaker}
            onChange={setSpeaker}
            options={[{ value: 'all', label: '全部' }, { value: 'me', label: names.me }, { value: 'partner', label: names.partner }]}
          /> : null}

          <div className="replay-lists">
            <button
              type="button"
              className={`favorites-toggle ${list === 'favorites' ? 'active' : ''}`}
              aria-pressed={list === 'favorites'}
              onClick={() => { setList((value) => (value === 'favorites' ? null : 'favorites')); setContextMode(false) }}
            >
              <Bookmark size={14} fill={list === 'favorites' ? 'currentColor' : 'none'} aria-hidden="true" />
              收藏
              <span>{formatNumber(bookmarked.size)}</span>
            </button>
            <button
              type="button"
              className={`favorites-toggle ${list === 'comments' ? 'active' : ''}`}
              aria-pressed={list === 'comments'}
              onClick={() => { setList((value) => (value === 'comments' ? null : 'comments')); setContextMode(false) }}
            >
              <MessageCircleMore size={14} aria-hidden="true" />
              留言
              <span>{formatNumber(comments.length)}</span>
            </button>
          </div>

          <div className="replay-tool-group">
            <span className="replay-tool-label"><CalendarSearch size={14} /> 跳到某一天</span>
            <input
              type="date"
              className="replay-date"
              value={jumpDate}
              min={messages[0].date}
              max={messages[messages.length - 1].date}
              onChange={(event) => {
                setJumpDate(event.target.value)
                if (event.target.value) jumpToDate(event.target.value)
              }}
            />
            <div className="replay-quick">
              <button type="button" className="ghost-button" onClick={() => { setContextMode(true); focusIndex(0, messages[0].id) }}><ArrowUpToLine size={14} /> 第一条</button>
              <button type="button" className="ghost-button" onClick={() => { setContextMode(true); setWindow({ start: Math.max(0, messages.length - PAGE), end: messages.length }); setHighlightId(null); scrollToId.current = 'bottom' }}><ArrowDownToLine size={14} /> 最新</button>
              <button type="button" className="ghost-button" onClick={randomDay}><Shuffle size={14} /> 随机一天</button>
            </div>
          </div>

          <div className="replay-stats">
            <div><span>档案共</span><strong>{formatNumber(messages.length)}</strong><span>条</span></div>
            <div><span>时间跨度</span><strong className="small">{messages[0].date}</strong><span>至 {messages[messages.length - 1].date}</span></div>
            {results ? (
              <div><span>搜索命中</span><strong>{formatNumber(results.total)}</strong><span>{names.me} {results.mine} · {names.partner} {results.total - results.mine}</span></div>
            ) : null}
          </div>
        </aside>

        <article className="panel replay-panel">
          {showResults && results ? (
            <div className="replay-results">
              <div className="replay-results-head">
                <strong>{list === 'favorites' ? `收藏了 ${formatNumber(results.total)} 条消息` : list === 'comments' ? `${formatNumber(results.total)} 处有留言` : `找到 ${formatNumber(results.total)} 条包含「${query.trim()}」的消息`}</strong>
                <span>{results.total > MAX_RESULTS ? `显示最近 ${MAX_RESULTS} 条，` : ''}点击可查看上下文</span>
              </div>
              {results.items.length ? results.items.map((message) => (
                <button
                  type="button"
                  key={message.id}
                  className="result-row"
                  onClick={() => {
                    setContextMode(true)
                    focusIndex(indexById.get(message.id) ?? 0, message.id)
                  }}
                >
                  <span className={`result-who ${message.speaker === 'me' ? 'mine' : 'partner'}`}>{names[message.speaker]}</span>
                  <span className="result-text">{highlight(message.content, query.trim())}</span>
                  <span className="result-time">{message.date} {message.time}</span>
                </button>
              )) : <EmptyState label={list === 'favorites' ? '还没有收藏。在聊天里点一下消息，再点书签图标' : list === 'comments' ? '还没有留言。在聊天里点一下消息，再点留言图标' : '没有找到匹配的消息，换个词试试'} />}
            </div>
          ) : (
            <>
              {results ? (
                <button type="button" className="text-button replay-back" onClick={() => setContextMode(false)}>
                  <ArrowLeft size={14} /> {list === 'favorites' ? '返回收藏' : list === 'comments' ? '返回留言' : '返回搜索结果'}
                </button>
              ) : null}
              <div className="chat-scroll" ref={listRef}>
                {window_.start > 0 ? (
                  <button type="button" className="load-more" onClick={loadEarlier}>加载更早的消息（还有 {formatNumber(window_.start)} 条）</button>
                ) : <div className="chat-origin">— 档案从这里开始 —</div>}
                {visible.map((message, index) => {
                  const previous = visible[index - 1] ?? messages[window_.start - 1]
                  const newDay = !previous || previous.date !== message.date
                  const sameSender = !newDay && previous?.speaker === message.speaker && message.ts - previous.ts < 5 * 60_000
                  return (
                    <Fragment key={message.id}>
                      {newDay ? (
                        <>
                          <div className="chat-day"><span>{formatLongDate(message.date)} · {weekdayLabel(message.date)}</span></div>
                          <div className="day-extras">
                            <DayNote date={message.date} note={notes?.[message.date]} author={noteBy?.[message.date] ? people[noteBy[message.date]] : undefined} readOnly={readOnly} onSave={onSaveNote} />
                            {!readOnly && onAddComment && writingOn !== `day:${message.date}` ? (
                              <button type="button" className={`day-note-add ${threads.has(`day:${message.date}`) ? 'shown' : ''}`} onClick={() => setWritingOn(`day:${message.date}`)}><MessageCircleMore size={12} /> {threads.has(`day:${message.date}`) ? '回复' : '给这天留言'}</button>
                            ) : null}
                            {thread(`day:${message.date}`)}
                          </div>
                        </>
                      ) : null}
                      <div
                        data-id={message.id}
                        className={`chat-line ${message.speaker === 'me' ? 'mine' : 'partner'} ${sameSender ? 'grouped' : ''} ${highlightId === message.id ? 'highlighted' : ''} ${touchedId === message.id ? 'touched' : ''}`}
                      >
                        {!sameSender ? <span className="chat-avatar">{names[message.speaker].slice(0, 1)}</span> : <span className="chat-avatar spacer" />}
                        <div className="chat-bubble-wrap">
                          <div className={`chat-bubble type-${message.type}`} onClick={() => setTouchedId((id) => (id === message.id ? null : message.id))}>
                            {message.type === 'voice' && voiceSource ? (
                              <button
                                type="button"
                                className={`voice-play ${voice?.id === message.id ? voice.state : ''}`}
                                aria-label={voice?.id === message.id && voice.state === 'playing' ? '暂停语音' : '播放语音'}
                                title={voice?.id === message.id && voice.state === 'error' ? '这条语音没能播放（可能没有下载到这台电脑上）' : undefined}
                                onClick={() => playVoice(message)}
                              >
                                {voice?.id === message.id && voice.state === 'loading' ? <LoaderCircle size={13} className="voice-spin" />
                                  : voice?.id === message.id && voice.state === 'playing' ? <Pause size={13} fill="currentColor" /> : <Play size={13} fill="currentColor" />}
                              </button>
                            ) : null}
                            {highlight(message.content, contextMode ? query.trim() : '')}
                          </div>
                          <span className="chat-time">{message.time}</span>
                          {(() => {
                            const saved = bookmarked.has(messageKey(message))
                            if (readOnly || !onToggleBookmark) return saved ? <Bookmark size={13} className="chat-bookmark saved static" fill="currentColor" aria-label="已收藏" /> : null
                            return (
                              <button
                                type="button"
                                className={`chat-bookmark ${saved ? 'saved' : ''}`}
                                aria-label={saved ? '取消收藏' : '收藏这条消息'}
                                aria-pressed={saved}
                                title={saved ? '取消收藏' : '收藏：会出现在「关键时刻」里'}
                                onClick={() => onToggleBookmark(message)}
                              >
                                <Bookmark size={13} fill={saved ? 'currentColor' : 'none'} />
                              </button>
                            )
                          })()}
                          {!readOnly && onAddWish && message.type === 'text' ? (
                            <button type="button" className="chat-bookmark" aria-label="加入愿望清单" title="加入愿望清单" onClick={() => onAddWish(message)}>
                              <ListPlus size={14} />
                            </button>
                          ) : null}
                          {!readOnly && onAddComment ? (
                            <button type="button" className="chat-bookmark" aria-label="给这条消息留言" title="留言：对方打开时会看到" onClick={() => setWritingOn(messageKey(message))}>
                              <MessageCircleMore size={14} />
                            </button>
                          ) : null}
                        </div>
                      </div>
                      {threads.has(messageKey(message)) || writingOn === messageKey(message) ? (
                        <div className={`message-thread ${message.speaker === 'me' ? 'mine' : 'partner'}`}>
                          {thread(messageKey(message))}
                          {!readOnly && onAddComment && writingOn !== messageKey(message) ? <button type="button" className="day-note-add shown" onClick={() => setWritingOn(messageKey(message))}>回复</button> : null}
                        </div>
                      ) : null}
                    </Fragment>
                  )
                })}
                {window_.end < messages.length ? (
                  <button type="button" className="load-more" onClick={loadLater}>加载之后的消息（还有 {formatNumber(messages.length - window_.end)} 条）</button>
                ) : <div className="chat-origin">— 最新的消息 —</div>}
              </div>
            </>
          )}
        </article>
      </section>
    </div>
  )
}
