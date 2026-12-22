import { MessageCircleMore, Send, Trash2 } from 'lucide-react'
import { useState } from 'react'
import type { ArchiveComment, Speaker } from '../types'

/** "3 月 4 日 21:05", with the year when it isn't this one. */
function when(iso: string) {
  const date = new Date(iso)
  if (Number.isNaN(date.valueOf())) return ''
  const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
  return `${date.getFullYear() === new Date().getFullYear() ? '' : `${date.getFullYear()} 年 `}${date.getMonth() + 1} 月 ${date.getDate()} 日 ${time}`
}

/** What the two of you wrote to each other about one message or one day, years later. */
export default function Thread({
  comments,
  people,
  self,
  writing,
  onAdd,
  onRemove,
  onClose,
}: {
  comments: ArchiveComment[]
  /** the two names by who they really are, whichever perspective the page is in */
  people: { me: string; partner: string }
  self: Speaker
  /** show the box to write in */
  writing: boolean
  onAdd?: (text: string) => void
  onRemove?: (id: string) => void
  onClose: () => void
}) {
  const [draft, setDraft] = useState('')
  if (!comments.length && !writing) return null
  const send = () => {
    const text = draft.trim()
    if (!text || !onAdd) return
    onAdd(text)
    setDraft('')
    onClose()
  }
  return (
    <div className="thread">
      {comments.map((comment) => (
        <div key={comment.id} className={`thread-item ${comment.by}`}>
          <MessageCircleMore size={13} aria-hidden="true" />
          <div>
            <b>{people[comment.by]}</b>
            <time>{when(comment.at)}</time>
            <p>{comment.text}</p>
          </div>
          {onRemove && comment.by === self ? (
            <button type="button" className="thread-remove" aria-label="删除这条留言" onClick={() => { if (window.confirm('删除这条留言吗？')) onRemove(comment.id) }}><Trash2 size={13} /></button>
          ) : null}
        </div>
      ))}
      {writing && onAdd ? (
        <form className="thread-form" onSubmit={(event) => { event.preventDefault(); send() }}>
          <textarea
            autoFocus
            rows={2}
            maxLength={300}
            value={draft}
            placeholder={`写给 ${people[self === 'me' ? 'partner' : 'me']}…`}
            aria-label="留言"
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) send()
              if (event.key === 'Escape' && !draft) onClose()
            }}
          />
          <div>
            <button type="submit" className="primary-button" disabled={!draft.trim()}><Send size={13} /> 留言</button>
            <button type="button" className="ghost-button" onClick={() => { setDraft(''); onClose() }}>取消</button>
          </div>
        </form>
      ) : null}
    </div>
  )
}
