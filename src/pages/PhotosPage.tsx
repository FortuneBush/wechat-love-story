import { ChevronLeft, ChevronRight, Images, KeyRound, MessagesSquare, X } from 'lucide-react'
import { useCallback, useEffect, useMemo, useState } from 'react'
import { EmptyState, PageIntro } from '../components/ui'
import { formatNumber } from '../lib/format'
import { toDateString } from '../lib/time'
import { fetchPhotoKeyStatus, fetchPhotos, photoUrl, type PhotoMonth } from '../lib/wechatBridge'
import type { ArchiveOrigin } from '../lib/snapshot'
import type { Profile } from '../types'

type State =
  | { kind: 'loading' }
  | { kind: 'key' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; months: PhotoMonth[] }

const monthLabel = (month: string) => `${month.slice(0, 4)} 年 ${Number(month.slice(5))} 月`

/** Every picture the two of you sent each other, month by month, straight from this computer's WeChat. */
export default function PhotosPage({
  origin,
  profile,
  onOpenReplay,
}: {
  /** the WeChat contact of this archive; null when photos can't be read here */
  origin: ArchiveOrigin | null
  profile: Profile
  onOpenReplay: (target: { date: string }) => void
}) {
  const [state, setState] = useState<State>({ kind: 'loading' })
  const [open, setOpen] = useState<number | null>(null)

  useEffect(() => {
    if (!origin) return
    let cancelled = false
    let timer = 0
    const load = async () => {
      try {
        // the first visit works out the image keys in the background; check back until they're ready
        if ((await fetchPhotoKeyStatus()) !== 'ready') {
          if (!cancelled) {
            setState({ kind: 'key' })
            timer = window.setTimeout(() => void load(), 3000)
          }
          return
        }
        const months = await fetchPhotos(origin.username)
        if (!cancelled) setState({ kind: 'ready', months: [...months].reverse() })
      } catch (error) {
        if (!cancelled) setState({ kind: 'error', message: error instanceof Error ? error.message : '读取照片失败' })
      }
    }
    setState({ kind: 'loading' })
    void load()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [origin])

  const flat = useMemo(() => (state.kind === 'ready' ? state.months.flatMap((month) => month.photos.slice().reverse()) : []), [state])
  const total = flat.length
  const step = useCallback((delta: number) => setOpen((index) => (index === null ? null : Math.min(total - 1, Math.max(0, index + delta)))), [total])

  useEffect(() => {
    if (open === null) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setOpen(null)
      if (event.key === 'ArrowLeft') step(-1)
      if (event.key === 'ArrowRight') step(1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, step])

  const intro = (
    <PageIntro
      eyebrow="照片墙"
      icon={Images}
      title="你们一起看过的画面。"
      description={`${profile.myName}和${profile.partnerName}互相发过的照片，按月份排列。照片直接从本机微信读取，只在这台电脑上解密显示。`}
    />
  )

  if (!origin) {
    return (
      <div className="page-content">
        {intro}
        <EmptyState label="照片墙需要从本机微信提取的档案，并且要在这台电脑上用 npm run dev 或 npm run preview 打开。文件导入的档案和离线快照里没有照片。" />
      </div>
    )
  }

  let indexBase = 0
  return (
    <div className="page-content">
      {intro}
      {state.kind === 'loading' ? <div className="panel photos-status">正在读取照片…</div> : null}
      {state.kind === 'key' ? (
        <div className="panel photos-status">
          <KeyRound size={18} className="photos-spin" aria-hidden="true" />
          <div>
            <strong>第一次打开，正在算出图片密钥</strong>
            <p>微信的图片是加密保存的，密钥要从你的账号信息推算出来，大约需要两三分钟，只算这一次。完成后照片会自动出现。</p>
          </div>
        </div>
      ) : null}
      {state.kind === 'error' ? <EmptyState label={state.message} /> : null}
      {state.kind === 'ready' && !total ? <EmptyState label="在本机微信里没有找到你们之间的照片（可能还没下载到这台电脑上）" /> : null}
      {state.kind === 'ready' && total ? (
        <>
          <p className="photos-summary">一共 <b>{formatNumber(total)}</b> 张，{state.months.length} 个月有照片。时间按照片保存到这台电脑的时间计算。</p>
          {state.months.map((month) => {
            const photos = month.photos.slice().reverse()
            const base = indexBase
            indexBase += photos.length
            return (
              <section key={month.month} className="photo-month">
                <header>
                  <h2>{monthLabel(month.month)}</h2>
                  <span>{formatNumber(photos.length)} 张</span>
                  <button type="button" className="text-button" onClick={() => onOpenReplay({ date: `${month.month}-01` })}>
                    <MessagesSquare size={13} /> 这个月的聊天
                  </button>
                </header>
                <div className="photo-grid">
                  {photos.map((photo, index) => (
                    <button key={photo.id} type="button" className="photo-tile" onClick={() => setOpen(base + index)} aria-label={`查看 ${toDateString(new Date(photo.time))} 的照片`}>
                      <img src={photoUrl(origin.username, photo.id, 'thumb')} alt="" loading="lazy" decoding="async" />
                    </button>
                  ))}
                </div>
              </section>
            )
          })}
        </>
      ) : null}

      {open !== null && flat[open] ? (
        <div className="lightbox" role="dialog" aria-modal="true" aria-label="查看照片" onClick={() => setOpen(null)}>
          <img src={photoUrl(origin.username, flat[open].id, 'full')} alt="" onClick={(event) => event.stopPropagation()} />
          <div className="lightbox-bar" onClick={(event) => event.stopPropagation()}>
            <span>{toDateString(new Date(flat[open].time))} · {open + 1} / {formatNumber(total)}</span>
            <button type="button" className="text-button" onClick={() => { const date = toDateString(new Date(flat[open].time)); setOpen(null); onOpenReplay({ date }) }}>
              <MessagesSquare size={13} /> 回到那天的聊天
            </button>
          </div>
          <button type="button" className="lightbox-nav prev" aria-label="上一张" disabled={open === 0} onClick={(event) => { event.stopPropagation(); step(-1) }}><ChevronLeft size={22} /></button>
          <button type="button" className="lightbox-nav next" aria-label="下一张" disabled={open === total - 1} onClick={(event) => { event.stopPropagation(); step(1) }}><ChevronRight size={22} /></button>
          <button type="button" className="lightbox-close" aria-label="关闭" onClick={() => setOpen(null)}><X size={20} /></button>
        </div>
      ) : null}
    </div>
  )
}
