import { Download, ImageDown, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { togetherWord } from '../lib/analytics'
import { formatMinutes, formatNumber } from '../lib/format'
import { formatDuration } from '../lib/media'
import { downloadBlob } from '../lib/storage'
import type { ChatAnalytics, LanguageAnalytics, Profile } from '../types'

const WIDTH = 1080
const HEIGHT = 1440
const FONT = '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans SC", system-ui, sans-serif'

const palette = {
  canvas: '#f4f5f1',
  ink: '#1f2925',
  muted: '#7a847d',
  teal: '#277469',
  tealSoft: '#dcebe6',
  coral: '#d97962',
  coralSoft: '#f3ded8',
  gold: '#d8a24e',
  line: '#dfe5de',
}

export interface CardData {
  analytics: ChatAnalytics
  language: LanguageAnalytics
  profile: Profile
  togetherDays: number
  /** total connected call time in seconds, 0 when unknown */
  callSeconds?: number
  /** set when the range is one calendar year: the year card is about that year */
  year?: number | null
  /** messages in the same stretch of the year before, for the year card */
  previousTotal?: number | null
}

type Template = 'classic' | 'story' | 'year'

const templates: Array<{ id: Template; label: string; hint: string; size: [number, number] }> = [
  { id: 'classic', label: '经典', hint: '3:4，信息最全', size: [1080, 1440] },
  { id: 'story', label: '竖版', hint: '9:16，适合朋友圈和小红书', size: [1080, 1920] },
  { id: 'year', label: '年度', hint: '9:16，一年的回顾', size: [1080, 1920] },
]

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, radius: number) {
  ctx.beginPath()
  ctx.moveTo(x + radius, y)
  ctx.arcTo(x + width, y, x + width, y + height, radius)
  ctx.arcTo(x + width, y + height, x, y + height, radius)
  ctx.arcTo(x, y + height, x, y, radius)
  ctx.arcTo(x, y, x + width, y, radius)
  ctx.closePath()
}

function text(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, size: number, color: string, weight = 500, align: CanvasTextAlign = 'left') {
  ctx.font = `${weight} ${size}px ${FONT}`
  ctx.fillStyle = color
  ctx.textAlign = align
  ctx.fillText(value, x, y)
}

/** Draws lines of text that wrap at `width`; returns the y below the last line. */
function wrapText(ctx: CanvasRenderingContext2D, value: string, x: number, y: number, width: number, size: number, color: string, weight = 500, lineHeight = 1.5) {
  ctx.font = `${weight} ${size}px ${FONT}`
  ctx.fillStyle = color
  ctx.textAlign = 'left'
  let line = ''
  for (const char of [...value]) {
    if (ctx.measureText(line + char).width > width && line) {
      ctx.fillText(line, x, y)
      y += size * lineHeight
      line = char
    } else {
      line += char
    }
  }
  if (line) ctx.fillText(line, x, y)
  return y + size * lineHeight
}

function gradientBackground(ctx: CanvasRenderingContext2D, width: number, height: number, stops: string[]) {
  const gradient = ctx.createLinearGradient(0, 0, width * 0.4, height)
  stops.forEach((color, index) => gradient.addColorStop(index / (stops.length - 1), color))
  ctx.fillStyle = gradient
  ctx.fillRect(0, 0, width, height)
  const glow = (x: number, y: number, r: number, color: string) => {
    const radial = ctx.createRadialGradient(x, y, 0, x, y, r)
    radial.addColorStop(0, color)
    radial.addColorStop(1, 'rgba(0,0,0,0)')
    ctx.fillStyle = radial
    ctx.fillRect(0, 0, width, height)
  }
  glow(width * 0.85, height * 0.1, 620, 'rgba(255,190,160,0.28)')
  glow(width * 0.1, height * 0.85, 700, 'rgba(120,220,190,0.18)')
}

const rangeText = (analytics: ChatAnalytics) => `${analytics.rangeStart.replace(/-/g, '.')} — ${analytics.rangeEnd.replace(/-/g, '.')}`

/** 9:16: big numbers stacked for a phone screen. */
function drawStory(ctx: CanvasRenderingContext2D, { analytics, language, profile, togetherDays, callSeconds = 0 }: CardData) {
  const [width, height] = [1080, 1920]
  gradientBackground(ctx, width, height, ['#123c36', '#1d5c53', '#2b6f63'])
  const pad = 96
  const white = '#ffffff'
  const soft = 'rgba(255,255,255,0.68)'
  text(ctx, '关系档案 · WECHAT LOVE STORY', pad, 170, 26, 'rgba(255,255,255,0.75)', 700)
  text(ctx, profile.myName, pad, 330, 108, white, 800)
  text(ctx, `& ${profile.partnerName}`, pad, 460, 108, '#ffcdbd', 800)
  text(ctx, `${profile.anniversary ? togetherWord(profile) : '认识'}的第 ${formatNumber(togetherDays)} 天 · ${rangeText(analytics)}`, pad, 540, 30, soft, 600)

  const rows: Array<[string, string, string]> = [
    ['一共说了', formatNumber(analytics.totalMessages), '句话'],
    ['有聊天的日子', formatNumber(analytics.activeDays), '天'],
    ['最长连着聊了', formatNumber(analytics.longestStreak.days), '天'],
    callSeconds > 0 ? ['一起打了', formatDuration(callSeconds), '电话'] : ['回一条消息只要', formatMinutes((analytics.replyMedian.me + analytics.replyMedian.partner) / 2), ''],
  ]
  let y = 700
  rows.forEach(([label, value, unit]) => {
    text(ctx, label, pad, y, 32, soft, 600)
    text(ctx, value, pad, y + 112, value.length > 8 ? 88 : 112, white, 800)
    ctx.font = `800 ${value.length > 8 ? 88 : 112}px ${FONT}`
    if (unit) text(ctx, unit, pad + ctx.measureText(value).width + 18, y + 112, 36, soft, 700)
    y += 230
  })

  const sweet = [...language.phrases].sort((a, b) => b.mine + b.partner - (a.mine + a.partner))[0]
  y = 1660
  if (sweet && sweet.mine + sweet.partner > 0) {
    text(ctx, `说得最多的一句：「${sweet.label}」 ${formatNumber(sweet.mine + sweet.partner)} 次`, pad, y, 34, '#ffcdbd', 700)
    y += 64
  }
  const words = language.topWords.slice(0, 5).map((word) => word.word).join(' · ')
  if (words) text(ctx, words, pad, y, 30, soft, 600)
  text(ctx, '数据只在本地生成', width - pad, height - 70, 22, 'rgba(255,255,255,0.5)', 500, 'right')
}

/** 9:16: one year, compared with the year before when there is one. */
function drawYear(ctx: CanvasRenderingContext2D, { analytics, language, profile, callSeconds = 0, year, previousTotal }: CardData) {
  const [width, height] = [1080, 1920]
  gradientBackground(ctx, width, height, ['#3b2330', '#7a3f45', '#c26c56'])
  const pad = 96
  const white = '#ffffff'
  const soft = 'rgba(255,255,255,0.72)'
  const label = year ? String(year) : `${analytics.rangeStart.slice(0, 4)}`
  text(ctx, `${profile.myName} & ${profile.partnerName}`, pad, 180, 40, soft, 700)
  text(ctx, label, pad, 400, 230, white, 800)
  text(ctx, year ? '我们的年度回顾' : `${rangeText(analytics)} 的回顾`, pad, 480, 48, '#ffd9c7', 800)

  let y = 640
  const stat = (title: string, value: string, note?: string) => {
    text(ctx, title, pad, y, 30, soft, 600)
    text(ctx, value, pad, y + 86, 84, white, 800)
    if (note) text(ctx, note, pad, y + 136, 28, '#ffd9c7', 600)
    y += note ? 200 : 170
  }
  const change = previousTotal ? Math.round(((analytics.totalMessages - previousTotal) / previousTotal) * 100) : null
  stat(
    year ? '这一年说了' : '这段时间说了',
    `${formatNumber(analytics.totalMessages)} 句`,
    change === null ? undefined : analytics.totalMessages >= (previousTotal ?? 0) * 3
      ? `是去年同期的 ${Math.round(analytics.totalMessages / (previousTotal ?? 1))} 倍`
      : `${change >= 0 ? '比去年同期多' : '比去年同期少'} ${Math.abs(change)}%`,
  )
  stat('有聊天的日子', `${formatNumber(analytics.activeDays)} 天`, analytics.longestStreak.days >= 3 ? `最长连着聊了 ${analytics.longestStreak.days} 天` : undefined)
  if (analytics.peakDay) stat('话最多的一天', analytics.peakDay.date.slice(5).replace('-', ' 月 ') + ' 日', `那天说了 ${formatNumber(analytics.peakDay.total)} 句`)
  if (callSeconds > 0) stat('一起打电话', formatDuration(callSeconds))

  const sweet = [...language.phrases].sort((a, b) => b.mine + b.partner - (a.mine + a.partner)).filter((phrase) => phrase.mine + phrase.partner > 0).slice(0, 3)
  if (sweet.length) {
    text(ctx, '说得最多的话', pad, y + 10, 30, soft, 600)
    let x = pad
    sweet.forEach((phrase) => {
      const chip = `${phrase.label} ×${formatNumber(phrase.mine + phrase.partner)}`
      ctx.font = `700 32px ${FONT}`
      const chipWidth = ctx.measureText(chip).width + 44
      ctx.fillStyle = 'rgba(255,255,255,0.16)'
      roundRect(ctx, x, y + 34, chipWidth, 60, 30)
      ctx.fill()
      text(ctx, chip, x + 22, y + 75, 32, white, 700)
      x += chipWidth + 14
    })
    y += 150
  }
  const words = language.topWords.slice(0, 6).map((word) => word.word)
  if (words.length) {
    text(ctx, '最常挂在嘴边的词', pad, y + 10, 30, soft, 600)
    wrapText(ctx, words.join('  ·  '), pad, y + 64, width - pad * 2, 38, white, 700)
  }
  wrapText(ctx, `${analytics.activeHourLabel} 是你们最常聊天的时候。谢谢这一年的每一句话。`, pad, height - 170, width - pad * 2, 30, soft, 600)
  text(ctx, '数据只在本地生成', width - pad, height - 70, 22, 'rgba(255,255,255,0.5)', 500, 'right')
}

function drawCard(canvas: HTMLCanvasElement, data: CardData, template: Template = 'classic') {
  const ctx = canvas.getContext('2d')
  if (!ctx) return
  const [width, height] = templates.find((item) => item.id === template)?.size ?? [WIDTH, HEIGHT]
  canvas.width = width
  canvas.height = height
  ctx.textBaseline = 'alphabetic'
  if (template === 'story') return drawStory(ctx, data)
  if (template === 'year') return drawYear(ctx, data)
  const { analytics, language, profile, togetherDays, callSeconds = 0 } = data
  ctx.textBaseline = 'alphabetic'

  // background with soft color blobs
  ctx.fillStyle = palette.canvas
  ctx.fillRect(0, 0, WIDTH, HEIGHT)
  const blob = (x: number, y: number, r: number, color: string) => {
    const gradient = ctx.createRadialGradient(x, y, 0, x, y, r)
    gradient.addColorStop(0, color)
    gradient.addColorStop(1, 'rgba(244,245,241,0)')
    ctx.fillStyle = gradient
    ctx.fillRect(0, 0, WIDTH, HEIGHT)
  }
  blob(920, 120, 520, 'rgba(217,121,98,0.20)')
  blob(80, 1320, 560, 'rgba(39,116,105,0.16)')

  const pad = 84
  text(ctx, '关系档案 · WECHAT LOVE STORY', pad, 132, 24, palette.teal, 700)
  text(ctx, `${profile.myName} & ${profile.partnerName}`, pad, 236, 84, palette.ink, 800)
  text(ctx, profile.anniversary ? `${togetherWord(profile)}的第 ${formatNumber(togetherDays)} 天` : `认识的第 ${formatNumber(togetherDays)} 天`, pad, 300, 36, palette.coral, 700)
  text(ctx, `${analytics.rangeStart.replace(/-/g, '.')} — ${analytics.rangeEnd.replace(/-/g, '.')}`, pad, 350, 26, palette.muted, 500)

  // stat cards
  const stats: Array<[string, string, string]> = [
    ['一共说了', formatNumber(analytics.totalMessages), '条消息'],
    ['有聊天的日子', formatNumber(analytics.activeDays), '天'],
    ['最长连续聊天', formatNumber(analytics.longestStreak.days), '天'],
    callSeconds > 0
      ? ['一共通话', formatDuration(callSeconds), '']
      : ['回复中位时长', formatMinutes((analytics.replyMedian.me + analytics.replyMedian.partner) / 2), ''],
  ]
  const cardWidth = (WIDTH - pad * 2 - 28) / 2
  stats.forEach(([label, value, unit], index) => {
    const x = pad + (index % 2) * (cardWidth + 28)
    const y = 404 + Math.floor(index / 2) * 178
    ctx.fillStyle = 'rgba(255,255,255,0.86)'
    roundRect(ctx, x, y, cardWidth, 150, 22)
    ctx.fill()
    ctx.strokeStyle = palette.line
    ctx.lineWidth = 2
    ctx.stroke()
    text(ctx, label, x + 32, y + 50, 24, palette.muted, 600)
    text(ctx, value, x + 32, y + 118, 54, palette.ink, 800)
    ctx.font = `800 54px ${FONT}`
    const valueWidth = ctx.measureText(value).width
    if (unit) text(ctx, unit, x + 40 + valueWidth, y + 118, 24, palette.muted, 600)
  })

  // balance bar
  let y = 800
  text(ctx, '谁说得更多', pad, y, 26, palette.ink, 700)
  y += 30
  const barWidth = WIDTH - pad * 2
  const mineWidth = Math.max(12, (barWidth * analytics.mineRatio) / 100)
  ctx.fillStyle = palette.teal
  roundRect(ctx, pad, y, mineWidth, 26, 13)
  ctx.fill()
  ctx.fillStyle = palette.coral
  roundRect(ctx, pad + mineWidth + 6, y, barWidth - mineWidth - 6, 26, 13)
  ctx.fill()
  text(ctx, `${profile.myName} ${analytics.mineRatio}%`, pad, y + 66, 24, palette.teal, 700)
  text(ctx, `${profile.partnerName} ${analytics.partnerRatio}%`, WIDTH - pad, y + 66, 24, palette.coral, 700, 'right')

  // hourly bars
  y = 960
  text(ctx, `最常在 ${analytics.activeHourLabel} 聊天`, pad, y, 26, palette.ink, 700)
  const chartTop = y + 28
  const chartHeight = 130
  const maxHour = Math.max(1, ...analytics.hourly.map((hour) => hour.total))
  const slot = barWidth / 24
  analytics.hourly.forEach((hour, index) => {
    const height = Math.max(4, (hour.total / maxHour) * chartHeight)
    ctx.fillStyle = hour.hour === analytics.activeHour?.hour ? palette.coral : 'rgba(39,116,105,0.72)'
    roundRect(ctx, pad + index * slot + 4, chartTop + chartHeight - height, slot - 8, height, 5)
    ctx.fill()
  })
  ;[0, 6, 12, 18, 23].forEach((hour) => text(ctx, `${hour}时`, pad + hour * slot + slot / 2, chartTop + chartHeight + 34, 20, palette.muted, 500, 'center'))

  // top words
  y = 1250
  text(ctx, '你们最常说', pad, y, 26, palette.ink, 700)
  let x = pad
  const chipY = y + 24
  language.topWords.slice(0, 7).forEach((word, index) => {
    ctx.font = `700 28px ${FONT}`
    const width = ctx.measureText(word.word).width + 40
    if (x + width > WIDTH - pad) return
    ctx.fillStyle = index % 2 ? palette.coralSoft : palette.tealSoft
    roundRect(ctx, x, chipY, width, 54, 27)
    ctx.fill()
    text(ctx, word.word, x + 20, chipY + 37, 28, index % 2 ? '#aa5e4d' : palette.teal, 700)
    x += width + 14
  })

  text(ctx, '数据只在本地浏览器生成', WIDTH - pad, HEIGHT - 44, 20, palette.muted, 500, 'right')
}

export default function ShareCardDialog({
  data,
  onClose,
  onDownloaded,
}: {
  data: CardData
  onClose: () => void
  onDownloaded: () => void
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [preview, setPreview] = useState('')
  const [template, setTemplate] = useState<Template>(data.year ? 'year' : 'classic')

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    drawCard(canvas, data, template)
    setPreview(canvas.toDataURL('image/png'))
  }, [data, template])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const download = () => {
    canvasRef.current?.toBlob((blob) => {
      if (!blob) return
      downloadBlob(blob, `我们的聊天档案-${template === 'year' && data.year ? `${data.year}年度` : data.analytics.rangeEnd || 'card'}.png`)
      onDownloaded()
    }, 'image/png')
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div className="dialog share-dialog" role="dialog" aria-modal="true" aria-labelledby="share-title">
        <div className="dialog-head">
          <div>
            <div className="panel-eyebrow"><ImageDown size={12} /> 纪念卡片</div>
            <h2 id="share-title">把这段时间，存成一张图</h2>
            <p>基于当前的分析区间生成，图片只在本地绘制。</p>
          </div>
          <button type="button" className="icon-button" aria-label="关闭" onClick={onClose}><X size={16} /></button>
        </div>
        <div className="card-templates" role="radiogroup" aria-label="卡片样式">
          {templates.map((item) => (
            <button key={item.id} type="button" role="radio" aria-checked={template === item.id} className={`choice ${template === item.id ? 'active' : ''}`} onClick={() => setTemplate(item.id)} title={item.hint}>
              {item.label}
            </button>
          ))}
          <span className="form-hint">{templates.find((item) => item.id === template)?.hint}</span>
        </div>
        <canvas ref={canvasRef} className="visually-hidden" aria-hidden="true" />
        <div className="share-preview">
          {preview ? <img src={preview} alt="纪念卡片预览" /> : null}
        </div>
        <div className="dialog-actions">
          <button type="button" className="ghost-button" onClick={onClose}>关闭</button>
          <button type="button" className="primary-button" onClick={download}><Download size={15} /> 下载 PNG</button>
        </div>
      </div>
    </div>
  )
}
