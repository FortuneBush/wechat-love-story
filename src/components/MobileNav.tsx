import { ArrowLeftRight, BookHeart, Ellipsis, ImageDown, RefreshCw, X, type LucideIcon } from 'lucide-react'
import { useEffect, useState } from 'react'

export interface MobileNavItem<Id extends string> {
  id: Id
  label: string
  icon: LucideIcon
}

/** Short enough for a tab under a thumb. */
const TAB_LABELS: Record<string, string> = { overview: '总览', replay: '回放', wishes: '愿望', moments: '时刻' }

/** On phones: the four pages people come back to as tabs, everything else behind "更多". */
export default function MobileNav<Id extends string>({
  items,
  view,
  names,
  caption,
  perspective,
  onNavigate,
  onSwapPerspective,
  onShareCard,
  onYearbook,
  sync,
}: {
  items: Array<MobileNavItem<Id>>
  view: Id
  names: string
  caption: string
  /** what the perspective button says now */
  perspective: string
  onNavigate: (id: Id) => void
  onSwapPerspective: () => void
  onShareCard: () => void
  onYearbook: () => void
  /** absent where this computer's WeChat can't be read */
  sync?: { busy: boolean; onSync: () => void }
}) {
  const [open, setOpen] = useState(false)
  const tabs = Object.keys(TAB_LABELS).map((id) => items.find((item) => item.id === id)).filter((item): item is MobileNavItem<Id> => Boolean(item))
  const rest = items.filter((item) => !(item.id in TAB_LABELS))
  const inMore = rest.some((item) => item.id === view)

  useEffect(() => setOpen(false), [view])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    const overflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = overflow
      window.removeEventListener('keydown', onKey)
    }
  }, [open])

  const run = (action: () => void) => () => {
    setOpen(false)
    action()
  }

  return (
    <div className="mobile-nav">
      {open ? (
        <div className="mobile-sheet-backdrop" onClick={() => setOpen(false)}>
          <div className="mobile-sheet" role="dialog" aria-modal="true" aria-label="更多页面" onClick={(event) => event.stopPropagation()}>
            <div className="mobile-sheet-head">
              <div><strong>{names}</strong><span>{caption}</span></div>
              <button type="button" className="icon-button" aria-label="关闭" onClick={() => setOpen(false)}><X size={18} /></button>
            </div>
            <div className="mobile-sheet-grid">
              {rest.map(({ id, label, icon: Icon }) => (
                <button key={id} type="button" className={id === view ? 'active' : ''} aria-current={id === view ? 'page' : undefined} onClick={run(() => onNavigate(id))}>
                  <Icon size={21} aria-hidden="true" />
                  <span>{label}</span>
                </button>
              ))}
              <button type="button" onClick={run(onYearbook)}><BookHeart size={21} aria-hidden="true" /><span>年鉴</span></button>
              <button type="button" onClick={run(onShareCard)}><ImageDown size={21} aria-hidden="true" /><span>纪念卡片</span></button>
            </div>
            <div className="mobile-sheet-actions">
              <button type="button" className="ghost-button" onClick={run(onSwapPerspective)}><ArrowLeftRight size={15} aria-hidden="true" /> {perspective}</button>
              {sync ? <button type="button" className="ghost-button" disabled={sync.busy} onClick={run(sync.onSync)}><RefreshCw size={15} aria-hidden="true" /> {sync.busy ? '正在同步…' : '同步最新消息'}</button> : null}
            </div>
          </div>
        </div>
      ) : null}
      <nav className="mobile-tabs" aria-label="主要页面">
        {tabs.map(({ id, icon: Icon }) => (
          <button key={id} type="button" className={id === view ? 'active' : ''} aria-current={id === view ? 'page' : undefined} onClick={() => { setOpen(false); onNavigate(id) }}>
            <Icon size={21} aria-hidden="true" />
            <span>{TAB_LABELS[id]}</span>
          </button>
        ))}
        <button type="button" className={open || inMore ? 'active' : ''} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen((value) => !value)}>
          <Ellipsis size={21} aria-hidden="true" />
          <span>更多</span>
        </button>
      </nav>
    </div>
  )
}
