import { Check, ListChecks, MessageCircleMore, MessagesSquare, MoveRight, NotebookPen, Sparkles } from 'lucide-react'
import type { ReactNode } from 'react'
import { messageKey } from '../lib/archive'
import { formatNumber } from '../lib/format'
import type { News } from '../lib/news'
import type { ChatMessage, Speaker } from '../types'

const MAX = 6
const short = (text: string, length = 24) => (text.length > length ? `${text.slice(0, length)}…` : text)
const dayLabel = (date: string) => `${Number(date.slice(5, 7))} 月 ${Number(date.slice(8))} 日`

function sinceLabel(iso: string) {
  const hours = (Date.now() - Date.parse(iso)) / 3_600_000
  if (hours >= 48) return `你不在的 ${Math.floor(hours / 24)} 天里`
  return hours >= 20 ? '从昨天到现在' : '上次来之后'
}

/** At the top of the overview: what's new since the last visit, each line leading to it. */
export default function NewsPanel({
  news,
  messages,
  people,
  self,
  onOpenReplay,
  onOpenWishes,
  onDismiss,
}: {
  news: News
  messages: ChatMessage[]
  people: { me: string; partner: string }
  self: Speaker
  onOpenReplay: (target: { messageId?: string; date?: string }) => void
  onOpenWishes: () => void
  onDismiss: () => void
}) {
  const other = people[self === 'me' ? 'partner' : 'me']
  const lines: Array<{ key: string; icon: ReactNode; text: ReactNode; go: () => void }> = []
  news.comments.slice().reverse().forEach((comment) => {
    const day = comment.on.startsWith('day:') ? comment.on.slice(4) : ''
    const source = day ? undefined : messages.find((message) => messageKey(message) === comment.on)
    lines.push({
      key: comment.id,
      icon: <MessageCircleMore size={15} />,
      text: <><b>{other}</b> 给{day ? ` ${dayLabel(day)}` : source ? `「${short(source.content, 14)}」` : '一条消息'}留言：{short(comment.text, 40)}</>,
      go: () => onOpenReplay(source ? { messageId: source.id } : { date: day }),
    })
  })
  news.wishes.slice().reverse().forEach((wish) => lines.push({ key: wish.id, icon: <ListChecks size={15} />, text: <><b>{other}</b> 加了愿望「{short(wish.text)}」</>, go: onOpenWishes }))
  news.done.forEach((wish) => lines.push({ key: `done-${wish.id}`, icon: <Check size={15} />, text: <><b>{other}</b> 划掉了愿望「{short(wish.text)}」</>, go: onOpenWishes }))
  news.notes.forEach((note) => lines.push({ key: note.date, icon: <NotebookPen size={15} />, text: <><b>{other}</b> 在 {dayLabel(note.date)} 写了备注：{short(note.text)}</>, go: () => onOpenReplay({ date: note.date }) }))
  const { messages: fresh } = news
  return (
    <section className="panel news-panel" aria-label="新鲜事">
      <header>
        <Sparkles size={16} aria-hidden="true" />
        <h2>{sinceLabel(news.since)}</h2>
        <button type="button" className="text-button" onClick={onDismiss}>知道了</button>
      </header>
      <ul>
        {lines.slice(0, MAX).map((line) => (
          <li key={line.key}><button type="button" onClick={line.go}><span className="news-icon">{line.icon}</span><span>{line.text}</span><MoveRight size={14} aria-hidden="true" /></button></li>
        ))}
        {lines.length > MAX ? <li className="news-more">还有 {lines.length - MAX} 件</li> : null}
        {fresh ? (
          <li><button type="button" onClick={() => onOpenReplay({ messageId: fresh.first.id })}><span className="news-icon"><MessagesSquare size={15} /></span><span>聊了 <b>{formatNumber(fresh.total)}</b> 条新消息：{people.me} {formatNumber(fresh.me)} · {people.partner} {formatNumber(fresh.partner)}，从这里接着看</span><MoveRight size={14} aria-hidden="true" /></button></li>
        ) : null}
      </ul>
    </section>
  )
}
