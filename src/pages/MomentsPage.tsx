import {
  Bookmark,
  CalendarHeart,
  NotebookPen,
  PartyPopper,
  Flag,
  Flame,
  Gift,
  Hash,
  Heart,
  Hourglass,
  MessagesSquare,
  Moon,
  MoveRight,
  PhoneCall,
  Quote,
  Sparkles,
  TrendingUp,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useMemo } from 'react'
import { AnimatedNumber } from '../components/motion'
import { EmptyState, PageIntro } from '../components/ui'
import { formatLongDate, formatNumber } from '../lib/format'
import { togetherWord } from '../lib/analytics'
import { nextBirthdays, type FestivalRow } from '../lib/calendar'
import { addDays, daysBetween, toDateString, weekdayLabel } from '../lib/time'
import type { Milestone, MilestoneKind, Profile } from '../types'

const kindMeta: Record<MilestoneKind, { icon: LucideIcon; tone: 'mint' | 'coral' | 'gold' | 'lilac'; label: string }> = {
  first: { icon: Flag, tone: 'mint', label: '起点' },
  anniversary: { icon: CalendarHeart, tone: 'coral', label: '纪念日' },
  count: { icon: Hash, tone: 'lilac', label: '数字' },
  peak: { icon: TrendingUp, tone: 'gold', label: '记录' },
  streak: { icon: Flame, tone: 'coral', label: '记录' },
  silence: { icon: Hourglass, tone: 'lilac', label: '空白' },
  session: { icon: MessagesSquare, tone: 'mint', label: '记录' },
  latenight: { icon: Moon, tone: 'lilac', label: '深夜' },
  phrase: { icon: Heart, tone: 'coral', label: '第一次' },
  call: { icon: PhoneCall, tone: 'gold', label: '通话' },
  bookmark: { icon: Bookmark, tone: 'coral', label: '收藏' },
  note: { icon: NotebookPen, tone: 'mint', label: '备注' },
  wish: { icon: Sparkles, tone: 'gold', label: '愿望' },
}

function nextAnniversaries(profile: Profile, today: string) {
  const { anniversary } = profile
  const candidates: Array<{ title: string; date: string }> = [...nextBirthdays(profile, today)]
  if (!anniversary) {
    return candidates
      .map((item) => ({ ...item, daysLeft: daysBetween(today, item.date) }))
      .sort((a, b) => a.daysLeft - b.daysLeft)
  }
  const word = togetherWord(profile)
  const passed = daysBetween(anniversary, today)
  const nextHundred = Math.max(100, Math.ceil((passed + 1) / 100) * 100)
  candidates.push({ title: `${word}第 ${nextHundred} 天`, date: addDays(anniversary, nextHundred - 1) })
  const [year, month, day] = anniversary.split('-').map(Number)
  const todayYear = Number(today.slice(0, 4))
  for (let offset = 0; offset <= 1; offset += 1) {
    const date = toDateString(new Date(todayYear + offset, month - 1, day))
    const years = todayYear + offset - year
    if (date > today && years > 0) {
      candidates.push({ title: `${word} ${years} 周年`, date })
      break
    }
  }
  return candidates
    .map((item) => ({ ...item, daysLeft: daysBetween(today, item.date) }))
    .filter((item) => item.daysLeft >= 0)
    .sort((a, b) => a.daysLeft - b.daysLeft)
}

export default function MomentsPage({
  milestones,
  profile,
  firstDate,
  totalMessages,
  onOpenReplay,
  onEditProfile,
  lastDate,
  festivals,
}: {
  /** how much you talked on festivals and birthdays, year by year */
  festivals?: { years: number[]; rows: FestivalRow[] }
  milestones: Milestone[]
  profile: Profile
  firstDate: string
  totalMessages: number
  onOpenReplay: (target: { messageId?: string; date?: string }) => void
  /** Omitted in read-only snapshots, where there is no settings page. */
  onEditProfile?: () => void
  lastDate?: string
}) {
  const names = { me: profile.myName, partner: profile.partnerName }
  const today = toDateString(new Date())
  const upcoming = useMemo(() => nextAnniversaries(profile, today), [profile, today])
  const togetherDays = profile.anniversary ? daysBetween(profile.anniversary, today) + 1 : 0
  const knownDays = firstDate ? daysBetween(firstDate, today) + 1 : 0

  const byYear = useMemo(() => {
    const groups = new Map<string, Milestone[]>()
    milestones.forEach((milestone) => {
      const year = milestone.date.slice(0, 4)
      groups.set(year, [...(groups.get(year) ?? []), milestone])
    })
    return [...groups.entries()]
  }, [milestones])

  return (
    <div className="page-content">
      <PageIntro
        eyebrow="关键时刻"
        icon={Sparkles}
        title="那些值得被记住的日子。"
        description="第一句话、第一次说想你、聊到最晚的那一夜……从整份档案里自动找出的时间节点，点击即可回到当时。"
      />

      <section className="moments-summary">
        <div className="summary-card hero">
          <Heart size={18} fill="currentColor" aria-hidden="true" />
          <span>{profile.anniversary ? togetherWord(profile) : '认识'}</span>
          <strong><AnimatedNumber value={profile.anniversary ? togetherDays : knownDays} /><small> 天</small></strong>
          <em>{profile.anniversary ? `从 ${formatLongDate(profile.anniversary)} 开始` : `从第一条消息 ${formatLongDate(firstDate)} 算起`}</em>
        </div>
        <div className="summary-card">
          <span>档案里的消息</span>
          <strong><AnimatedNumber value={totalMessages} /><small> 条</small></strong>
          <em>平均每天 {knownDays ? formatNumber(totalMessages / knownDays) : 0} 条</em>
        </div>
        <div className="summary-card countdown">
          <span><Gift size={14} /> {upcoming.length || onEditProfile ? '下一个重要的日子' : '档案记录到'}</span>
          {upcoming.length ? (
            <>
              <strong>{upcoming[0].daysLeft === 0 ? '就是今天' : <>{upcoming[0].daysLeft}<small> 天后</small></>}</strong>
              <em>{upcoming[0].title} · {formatLongDate(upcoming[0].date)}</em>
            </>
          ) : onEditProfile ? (
            <>
              <strong className="muted-strong">未设置</strong>
              <button type="button" className="text-button" onClick={onEditProfile}>去设置纪念日和生日 <MoveRight size={13} /></button>
            </>
          ) : (
            <>
              <strong className="muted-strong">{lastDate ? formatLongDate(lastDate) : '--'}</strong>
              <em>故事还在继续</em>
            </>
          )}
        </div>
      </section>

      {festivals?.rows.length ? (
        <section className="panel festival-panel">
          <div className="festival-heading">
            <PartyPopper size={17} aria-hidden="true" />
            <div>
              <h2>节日里的你们</h2>
              <p>每个节日和生日那天聊了多少；点数字回到那一天。</p>
            </div>
          </div>
          <div className="festival-scroll">
            <table className="festival-table">
              <thead>
                <tr><th scope="col">节日</th>{festivals.years.map((year) => <th key={year} scope="col">{year}</th>)}</tr>
              </thead>
              <tbody>
                {festivals.rows.map((row) => {
                  const max = Math.max(1, ...row.cells.map((cell) => cell.count))
                  return (
                    <tr key={row.key}>
                      <th scope="row">{row.label}</th>
                      {row.cells.map((cell) => (
                        <td key={cell.year}>
                          {cell.count < 0 ? <span className="festival-none">—</span> : cell.count === 0 ? (
                            <span className="festival-quiet" title={`${formatLongDate(cell.date)}：这一天没有聊天`}>0</span>
                          ) : (
                            <button
                              type="button"
                              className="festival-count"
                              style={{ ['--heat' as string]: String(0.18 + (cell.count / max) * 0.82) }}
                              title={`${formatLongDate(cell.date)} · ${weekdayLabel(cell.date)}`}
                              onClick={() => onOpenReplay(cell.messageId ? { messageId: cell.messageId } : { date: cell.date })}
                            >
                              {formatNumber(cell.count)}
                            </button>
                          )}
                        </td>
                      ))}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {byYear.length ? (
        <section className="timeline">
          {byYear.map(([year, items]) => (
            <div className="timeline-year" key={year}>
              <div className="timeline-year-label"><span>{year}</span></div>
              <ol>
                {items.map((milestone) => {
                  const meta = kindMeta[milestone.kind]
                  const Icon = meta.icon
                  const clickable = Boolean(milestone.messageId || milestone.date)
                  return (
                    <li key={milestone.id} className={`timeline-item ${meta.tone}`}>
                      <span className={`timeline-dot metric-icon ${meta.tone}`}><Icon size={15} aria-hidden="true" /></span>
                      <article className="panel timeline-card">
                        <div className="timeline-meta">
                          <span className={`timeline-kind ${meta.tone}`}>{meta.label}</span>
                          <span>{formatLongDate(milestone.date)} · {weekdayLabel(milestone.date)}</span>
                        </div>
                        <h3>{milestone.title}</h3>
                        <p>{milestone.detail}</p>
                        {milestone.quote ? (
                          <blockquote className={milestone.speaker === 'me' ? 'mine' : 'partner'}>
                            <Quote size={13} aria-hidden="true" />
                            <span>{milestone.quote}</span>
                            {milestone.speaker ? <cite>— {names[milestone.speaker]}</cite> : null}
                          </blockquote>
                        ) : null}
                        {clickable ? (
                          <button type="button" className="text-button" onClick={() => onOpenReplay(milestone.messageId ? { messageId: milestone.messageId } : { date: milestone.date })}>
                            回到这一天 <MoveRight size={13} />
                          </button>
                        ) : null}
                      </article>
                    </li>
                  )
                })}
              </ol>
            </div>
          ))}
        </section>
      ) : <EmptyState label="导入聊天后，这里会自动整理出关键时刻" />}
    </div>
  )
}
