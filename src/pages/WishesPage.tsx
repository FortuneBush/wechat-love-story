import { Check, ListChecks, MessagesSquare, Plus, Trash2, X } from 'lucide-react'
import { useMemo, useState, type FormEvent } from 'react'
import { EmptyState, PageIntro, PanelHeading } from '../components/ui'
import { messageKey } from '../lib/archive'
import { formatLongDate, formatNumber } from '../lib/format'
import { toDateString } from '../lib/time'
import { newWishId, sortWishes, suggestWishes, wishCategoryLabels, type WishSuggestion } from '../lib/wishes'
import { mayRemoveWish, type ExtrasOp } from '../lib/extrasOps'
import type { ChatMessage, Profile, Speaker, Wish, WishCategory } from '../types'

const categories = Object.entries(wishCategoryLabels) as Array<[WishCategory, string]>
const FIRST = 8

/** "愿望清单": what the two of you want to do, kept by hand, with ideas picked out of the chat. */
export default function WishesPage({
  messages,
  wishes,
  dismissed,
  profile,
  readOnly,
  people,
  self,
  canSuggest,
  onChange,
  onOpenReplay,
}: {
  messages: ChatMessage[]
  wishes: Wish[]
  dismissed: string[]
  profile: Profile
  /** a snapshot: the list is shown but can't be changed */
  readOnly?: boolean
  /** the two names by who they really are, whichever perspective the page is in */
  people: { me: string; partner: string }
  /** who is looking at this page */
  self: Speaker
  /** pick ideas out of the chat; only where the archive lives, the misses can be awkward */
  canSuggest?: boolean
  onChange: (ops: ExtrasOp[]) => void
  onOpenReplay: (target: { messageId?: string }) => void
}) {
  const names = { me: profile.myName, partner: profile.partnerName }
  const [text, setText] = useState('')
  const [category, setCategory] = useState<WishCategory>('place')
  const [filter, setFilter] = useState<WishCategory | 'all'>('all')
  const [showAll, setShowAll] = useState(false)

  // the messages wishes came from, to quote them and jump back
  const sources = useMemo(() => {
    const wanted = new Set(wishes.map((wish) => wish.messageKey).filter(Boolean))
    const found = new Map<string, ChatMessage>()
    if (wanted.size) {
      messages.forEach((message) => {
        const key = messageKey(message)
        if (wanted.has(key)) found.set(key, message)
      })
    }
    return found
  }, [messages, wishes])

  const all = useMemo(() => (canSuggest ? suggestWishes(messages) : []), [messages, canSuggest])
  const suggestions = useMemo(() => {
    const handled = new Set([...dismissed, ...wishes.map((wish) => wish.messageKey)])
    return all.filter((item) => !item.keys.some((key) => handled.has(key)))
  }, [all, dismissed, wishes])

  const sorted = sortWishes(wishes).filter((wish) => filter === 'all' || wish.category === filter)
  const open = sorted.filter((wish) => !wish.doneOn)
  const done = sorted.filter((wish) => wish.doneOn)
  const doneTotal = wishes.filter((wish) => wish.doneOn).length

  const patch = (id: string, change: Extract<ExtrasOp, { op: 'wish.edit' }>['change']) => onChange([{ op: 'wish.edit', id, change }])
  const remove = (wish: Wish) => {
    if (!window.confirm(`从愿望清单里删除「${wish.text}」吗？`)) return
    onChange([{ op: 'wish.remove', id: wish.id }])
  }
  const add = (event: FormEvent) => {
    event.preventDefault()
    const value = text.trim()
    if (!value) return
    onChange([{ op: 'wish.add', wish: { id: newWishId(), text: value.slice(0, 60), category, createdAt: new Date().toISOString() } }])
    setText('')
  }
  const accept = (item: WishSuggestion) => onChange([{
    op: 'wish.add',
    wish: { id: newWishId(), text: item.text, category: item.category, createdAt: new Date().toISOString(), messageKey: item.key },
  }])

  const row = (wish: Wish) => {
    const source = wish.messageKey ? sources.get(wish.messageKey) : undefined
    return (
      <li key={wish.id} className={`wish-row ${wish.doneOn ? 'done' : ''}`}>
        <button
          type="button"
          className="wish-check"
          role="checkbox"
          aria-checked={Boolean(wish.doneOn)}
          aria-label={wish.doneOn ? `把「${wish.text}」改回未实现` : `「${wish.text}」实现了`}
          disabled={readOnly}
          onClick={() => patch(wish.id, { doneOn: wish.doneOn ? null : toDateString(new Date()) })}
        >
          {wish.doneOn ? <Check size={14} strokeWidth={3} /> : null}
        </button>
        <div className="wish-main">
          {readOnly ? <strong>{wish.text}</strong> : (
            <input
              key={wish.text}
              className="wish-text"
              defaultValue={wish.text}
              maxLength={60}
              aria-label="愿望内容"
              onKeyDown={(event) => { if (event.key === 'Enter') event.currentTarget.blur() }}
              onBlur={(event) => {
                const value = event.target.value.trim()
                if (!value) event.target.value = wish.text
                else if (value !== wish.text) patch(wish.id, { text: value })
              }}
            />
          )}
          <div className="wish-meta">
            {readOnly ? <span>{wishCategoryLabels[wish.category]}</span> : (
              <select value={wish.category} aria-label="分类" onChange={(event) => patch(wish.id, { category: event.target.value as WishCategory })}>
                {categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            )}
            <span className={`wish-by ${wish.by ?? 'me'}`}>{people[wish.by ?? 'me']} 加的</span>
            {wish.doneOn ? (
              readOnly ? <span>{formatLongDate(wish.doneOn)} 实现</span> : (
                <label>实现于 <input type="date" value={wish.doneOn} max={toDateString(new Date())} onChange={(event) => { if (event.target.value) patch(wish.id, { doneOn: event.target.value }) }} /></label>
              )
            ) : null}
            {source ? (
              <button type="button" className="wish-quote" onClick={() => onOpenReplay({ messageId: source.id })} title="回到当时的聊天">
                {names[source.speaker]}，{formatLongDate(source.date)}：「{source.content.length > 28 ? `${source.content.slice(0, 28)}…` : source.content}」
              </button>
            ) : null}
          </div>
        </div>
        {readOnly || !mayRemoveWish(wish, self) ? null : <button type="button" className="icon-danger" aria-label={`删除「${wish.text}」`} onClick={() => remove(wish)}><Trash2 size={14} /></button>}
      </li>
    )
  }

  return (
    <div className="page-content">
      <PageIntro
        eyebrow="愿望清单"
        icon={ListChecks}
        title="说好要一起做的事。"
        description="把聊天里随口说的「下次一起去」留下来，做到了就划掉。实现的愿望会出现在「关键时刻」里。"
      />

      <section className="panel wish-panel">
        <PanelHeading
          eyebrow="01 · 清单"
          title={wishes.length ? `还有 ${formatNumber(wishes.length - doneTotal)} 个愿望，已经实现 ${formatNumber(doneTotal)} 个` : '还没有愿望'}
          description={readOnly ? '这里只能查看。' : '两个人都可以加。点文字可以改；点圆圈表示实现了，日期可以改成真正那天。'}
        />
        {readOnly ? null : (
          <form className="wish-add" onSubmit={add}>
            <input value={text} maxLength={60} placeholder="写一个愿望，比如「去看一次日出」" aria-label="新的愿望" onChange={(event) => setText(event.target.value)} />
            <select value={category} aria-label="新愿望的分类" onChange={(event) => setCategory(event.target.value as WishCategory)}>
              {categories.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <button type="submit" className="primary-button" disabled={!text.trim()}><Plus size={15} /> 添加</button>
          </form>
        )}
        {wishes.length > 3 ? (
          <div className="choice-row wish-filter">
            <button type="button" className={`choice ${filter === 'all' ? 'active' : ''}`} aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>全部</button>
            {categories.filter(([value]) => wishes.some((wish) => wish.category === value)).map(([value, label]) => (
              <button key={value} type="button" className={`choice ${filter === value ? 'active' : ''}`} aria-pressed={filter === value} onClick={() => setFilter(value)}>{label}</button>
            ))}
          </div>
        ) : null}
        {open.length ? <ul className="wish-list">{open.map(row)}</ul> : null}
        {done.length ? <><h3 className="wish-subtitle">已经实现</h3><ul className="wish-list">{done.map(row)}</ul></> : null}
        {!sorted.length ? <EmptyState label={wishes.length ? '这个分类里还没有愿望' : readOnly ? '清单还是空的' : canSuggest ? '从下面挑几条加进来，或者自己写一个' : '写下第一个愿望吧；也可以在聊天回放里把某句话加进来'} /> : null}
      </section>

      {!canSuggest ? null : (
        <section className="panel wish-panel">
          <PanelHeading
            eyebrow="02 · 聊天里提到过"
            title={suggestions.length ? `找到 ${formatNumber(suggestions.length)} 句像愿望的话` : '没有新的候选了'}
            description="按「下次」「有机会」「一起去」这类说法自动挑的，难免有误判：是愿望就加入，不是就忽略。漏掉的可以在聊天回放里把消息加进来。"
          />
          {suggestions.length ? (
            <ul className="wish-list">
              {(showAll ? suggestions : suggestions.slice(0, FIRST)).map((item) => (
                <li key={item.key} className="wish-row suggestion">
                  <div className="wish-main">
                    <strong>{item.text}</strong>
                    <div className="wish-meta">
                      <span>{wishCategoryLabels[item.category]}</span>
                      {item.count > 1 ? <span>{item.speakers.length > 1 ? '两个人都提过，' : ''}说过 {item.count} 次</span> : null}
                      <button type="button" className="wish-quote" onClick={() => onOpenReplay({ messageId: item.message.id })} title="回到当时的聊天">
                        <MessagesSquare size={12} aria-hidden="true" /> {names[item.message.speaker]}，{formatLongDate(item.message.date)}：「{item.message.content}」
                      </button>
                    </div>
                  </div>
                  <button type="button" className="secondary-button" onClick={() => accept(item)}><Plus size={14} /> 加入</button>
                  <button type="button" className="ghost-button" aria-label={`忽略「${item.text}」`} onClick={() => onChange([{ op: 'wish.dismiss', keys: item.keys }])}><X size={14} /> 忽略</button>
                </li>
              ))}
            </ul>
          ) : <EmptyState label="以后聊到新的愿望，会自动出现在这里" />}
          {suggestions.length > FIRST ? (
            <button type="button" className="text-button wish-more" onClick={() => setShowAll((value) => !value)}>{showAll ? '收起' : `显示全部 ${suggestions.length} 句`}</button>
          ) : null}
        </section>
      )}
    </div>
  )
}
