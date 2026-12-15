import { History, MoveRight } from 'lucide-react'
import type { OnThisDay } from '../lib/calendar'
import { formatNumber } from '../lib/format'
import type { Profile } from '../types'

/** "N 年前的今天": what you were talking about on this date in earlier years. */
export default function OnThisDayPanel({
  days,
  today,
  profile,
  onOpenReplay,
}: {
  days: OnThisDay[]
  today: string
  profile: Profile
  onOpenReplay: (target: { messageId?: string; date?: string }) => void
}) {
  if (!days.length) return null
  const thisYear = Number(today.slice(0, 4))
  const names = { me: profile.myName, partner: profile.partnerName }
  return (
    <section className="panel on-this-day" aria-label="那年今日">
      <div className="on-this-day-heading">
        <History size={17} aria-hidden="true" />
        <div>
          <h2>那年今日</h2>
          <p>{Number(today.slice(5, 7))} 月 {Number(today.slice(8))} 日，往年的这一天你们在聊什么</p>
        </div>
      </div>
      <div className="on-this-day-list">
        {days.slice(0, 4).map((day) => (
          <article key={day.date} className="on-this-day-card">
            <header>
              <strong>{thisYear - day.year} 年前</strong>
              <span>{day.year} · {formatNumber(day.count)} 条</span>
            </header>
            <ul>
              {day.quotes.map((message) => (
                <li key={message.id} className={message.speaker === 'me' ? 'mine' : 'partner'}>
                  <b>{names[message.speaker]}</b>
                  <span>{message.content.length > 40 ? `${message.content.slice(0, 40)}…` : message.content}</span>
                </li>
              ))}
            </ul>
            <button type="button" className="text-button" onClick={() => onOpenReplay(day.quotes[0] ? { messageId: day.quotes[0].id } : { date: day.date })}>
              回到那一天 <MoveRight size={13} />
            </button>
          </article>
        ))}
      </div>
    </section>
  )
}
