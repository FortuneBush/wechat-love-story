import { ArrowDownRight, ArrowUpRight, MessageCircle } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import type { CSSProperties, ReactNode } from 'react'

export const COLORS = {
  teal: '#277469',
  coral: '#d97962',
  gold: '#d8a24e',
  lilac: '#747eb3',
  ink: '#1f2925',
  muted: '#7a847d',
  grid: '#e4e8e2',
}

export const tooltipStyle: { contentStyle: CSSProperties; labelStyle: CSSProperties } = {
  contentStyle: {
    border: '1px solid #dfe5de',
    borderRadius: 8,
    boxShadow: '0 8px 24px rgba(31, 41, 37, 0.08)',
    fontSize: 12,
  },
  labelStyle: { color: COLORS.ink, fontWeight: 700, marginBottom: 4 },
}

export const axisTick = { fill: COLORS.muted, fontSize: 11 }

export function MetricCard({
  accent,
  context,
  icon: Icon,
  label,
  value,
  delta,
  deltaTitle,
}: {
  accent: 'mint' | 'coral' | 'gold' | 'lilac'
  context: ReactNode
  icon: LucideIcon
  label: string
  value: ReactNode
  delta?: { value: number; label: string } | null
  deltaTitle?: string
}) {
  return (
    <article className={`metric-card accent-${accent}`}>
      <div className="metric-topline">
        <span className={`metric-icon ${accent}`}>
          <Icon size={17} strokeWidth={2.2} aria-hidden="true" />
        </span>
        <span className="metric-label">{label}</span>
        {delta ? (
          <span className={`metric-delta ${delta.value >= 0 ? 'up' : 'down'}`} title={deltaTitle ?? '与上一个同等长度的区间相比'}>
            {delta.value >= 0 ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
            {delta.label}
          </span>
        ) : null}
      </div>
      <div className="metric-value">{value}</div>
      <div className="metric-context">{context}</div>
    </article>
  )
}

/** Two-person share ring. The arcs sweep in when the surrounding panel is revealed. */
export function RingChart({ mine, children }: { mine: number; children: ReactNode }) {
  const mineShare = Math.min(100, Math.max(0, mine))
  const gap = mineShare > 0 && mineShare < 100 ? 0.9 : 0
  return (
    <div className="ring-chart">
      <svg viewBox="0 0 168 168" aria-hidden="true">
        <defs>
          <linearGradient id="ringMine" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#2f8a7c" />
            <stop offset="100%" stopColor="#1f6259" />
          </linearGradient>
          <linearGradient id="ringPartner" x1="1" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#e89179" />
            <stop offset="100%" stopColor="#cf6a54" />
          </linearGradient>
        </defs>
        <circle className="ring-track" cx="84" cy="84" r="70" pathLength={100} />
        <circle
          className="ring-arc"
          cx="84" cy="84" r="70" pathLength={100}
          stroke="url(#ringMine)"
          style={{ ['--arc' as string]: Math.max(0, mineShare - gap) }}
        />
        <circle
          className="ring-arc"
          cx="84" cy="84" r="70" pathLength={100}
          stroke="url(#ringPartner)"
          strokeDashoffset={-mineShare}
          style={{ ['--arc' as string]: Math.max(0, 100 - mineShare - gap) }}
        />
      </svg>
      <div className="ring-center">{children}</div>
    </div>
  )
}

export function PanelHeading({
  eyebrow,
  title,
  description,
  action,
}: {
  eyebrow: string
  title: string
  description?: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="panel-heading">
      <div>
        <div className="panel-eyebrow">{eyebrow}</div>
        <h2>{title}</h2>
        {description ? <p>{description}</p> : null}
      </div>
      {action ? <div className="panel-action">{action}</div> : null}
    </div>
  )
}

export function EmptyState({ label = '这段范围里还没有足够的数据' }: { label?: string }) {
  return (
    <div className="empty-state">
      <MessageCircle size={19} aria-hidden="true" />
      <span>{label}</span>
    </div>
  )
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T
  options: Array<{ value: T; label: string }>
  onChange: (value: T) => void
  label: string
}) {
  return (
    <div className="chart-switcher" role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={value === option.value}
          className={value === option.value ? 'selected' : ''}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  )
}

export function SplitBar({
  mine,
  partner,
  height = 8,
  tone = 'people',
}: {
  mine: number
  partner: number
  height?: number
  /** `calls` colours the two halves as voice / video instead of me / partner. */
  tone?: 'people' | 'calls'
}) {
  const total = mine + partner
  const mineShare = total ? (mine / total) * 100 : 50
  return (
    <div className={`split-bar ${tone === 'calls' ? 'calls' : ''}`} style={{ height }} aria-hidden="true">
      <span className="split-mine" style={{ width: `${mineShare}%` }} />
      <span className="split-partner" style={{ width: `${100 - mineShare}%` }} />
    </div>
  )
}

export function PageIntro({
  eyebrow,
  icon: Icon,
  title,
  description,
  controls,
}: {
  eyebrow: string
  icon: LucideIcon
  title: string
  description: string
  controls?: ReactNode
}) {
  return (
    <section className="hero-section">
      <div className="hero-copy">
        <div className="eyebrow"><Icon size={14} aria-hidden="true" /> {eyebrow}</div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {controls ? <div className="hero-controls">{controls}</div> : null}
    </section>
  )
}
