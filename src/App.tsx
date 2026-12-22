import {
  Activity,
  BedDouble,
  BookHeart,
  ArrowLeftRight,
  ChevronsUpDown,
  AudioLines,
  Clapperboard,
  LineChart,
  ListChecks,
  CalendarDays,
  ChevronDown,
  Download,
  Heart,
  ImageDown,
  Images,
  LayoutDashboard,
  MessageCircle,
  MessageSquareQuote,
  MessagesSquare,
  RefreshCw,
  Settings2,
  Share2,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ImportWorkspace from './components/ImportWorkspace'
import MobileNav from './components/MobileNav'
import NewsPanel from './components/NewsPanel'
import ShareCardDialog from './components/ShareCardDialog'
import { usePointerGlow, useScrollReveal, useScrolled } from './components/motion'
import { demoProfile, getDemoMessages } from './data/demo'
import {
  applyDayStart,
  archiveYears,
  buildAnalytics,
  DEFAULT_METRICS,
  setMetricSettings,
  buildLanguage,
  buildMilestones,
  filterByWindow,
  previousWindow,
  rangeLabels,
  rangeYear,
  resolveRange,
  togetherWord,
  sortMessages,
  type RangeOption,
  type RangeWindow,
} from './lib/analytics'
import { formatNumber, formatShortDate } from './lib/format'
import { applyParticipantRoles, parseChatFile } from './lib/importer'
import { buildInsights } from './lib/insights'
import { useNews } from './lib/news'
import { buildMedia } from './lib/media'
import { buildTrends } from './lib/trends'
import { wishFromMessage } from './lib/wishes'
import { archiveSpan, messageKey, personalMilestones, swapProfile, swapSpeakers } from './lib/archive'
import { buildFestivalTable, buildOnThisDay } from './lib/calendar'
import {
  deleteArchive,
  downloadBlob,
  listArchives,
  loadActiveId,
  loadArchiveMessages,
  loadMetrics,
  loadPerspective,
  newArchiveId,
  normalizeExtras,
  saveActiveId,
  saveArchive,
  saveMeta,
  saveMetrics,
  savePerspective,
  type ArchiveMeta,
} from './lib/storage'
import { loadDefaultArchive, snapshot, type ArchiveOrigin, type Snapshot } from './lib/snapshot'
import { applyExtrasOps, type ExtrasOp } from './lib/extrasOps'
import { canSyncWeChat, RefusedError, sendExtrasOps, fetchDefaultStatus, fetchLatest, mergeLatest, patchDefaultArchive, resolveOrigin, syncDefaultOnServer, type DefaultSyncStatus } from './lib/sync'
import { voiceUrl } from './lib/wechatBridge'
import { daysBetween, toDateString } from './lib/time'
import OverviewPage from './pages/OverviewPage'
import ReplayPage, { type ReplayTarget } from './pages/ReplayPage'
import LanguagePage from './pages/LanguagePage'
import MediaPage from './pages/MediaPage'
import MomentsPage from './pages/MomentsPage'
import PhotosPage from './pages/PhotosPage'
import SharesPage from './pages/SharesPage'
import SleepPage from './pages/SleepPage'
import PrintReport from './pages/PrintReport'
import WishesPage from './pages/WishesPage'
import YearbookPage from './pages/YearbookPage'
import RhythmPage from './pages/RhythmPage'
import StoryPage from './pages/StoryPage'
import TrendsPage from './pages/TrendsPage'
import SettingsPage, { type ArchiveEntry } from './pages/SettingsPage'
import type { ArchiveExtras, ChatImportResult, ChatMessage, Dictionary, LanguageAnalytics, MetricSettings, Profile, Speaker } from './types'

export type AppView = 'overview' | 'story' | 'trends' | 'rhythm' | 'language' | 'media' | 'sleep' | 'shares' | 'photos' | 'moments' | 'wishes' | 'replay' | 'import' | 'settings' | 'print' | 'yearbook'

const allNavItems: Array<{ id: AppView; label: string; icon: LucideIcon; group: 'analysis' | 'manage' }> = [
  { id: 'overview', label: '消息总览', icon: LayoutDashboard, group: 'analysis' },
  { id: 'story', label: '回顾故事', icon: Clapperboard, group: 'analysis' },
  { id: 'trends', label: '变化趋势', icon: LineChart, group: 'analysis' },
  { id: 'rhythm', label: '互动节奏', icon: Activity, group: 'analysis' },
  { id: 'language', label: '语言线索', icon: MessageSquareQuote, group: 'analysis' },
  { id: 'sleep', label: '晚安与作息', icon: BedDouble, group: 'analysis' },
  { id: 'media', label: '声音与画面', icon: AudioLines, group: 'analysis' },
  { id: 'shares', label: '一起看的内容', icon: Share2, group: 'analysis' },
  { id: 'photos', label: '照片墙', icon: Images, group: 'analysis' },
  { id: 'moments', label: '关键时刻', icon: Sparkles, group: 'analysis' },
  { id: 'wishes', label: '愿望清单', icon: ListChecks, group: 'analysis' },
  { id: 'replay', label: '聊天回放', icon: MessagesSquare, group: 'analysis' },
  { id: 'import', label: '导入聊天', icon: Upload, group: 'manage' },
  { id: 'settings', label: '设置', icon: Settings2, group: 'manage' },
]

// An offline snapshot is read-only: no importing, no settings, no browser storage.
// Evaluated on use, not at module load: an encrypted snapshot only exists after it is unlocked.
// The photo wall reads this computer's WeChat, which a snapshot doesn't have.
const visibleNav = () => (snapshot ? allNavItems.filter((item) => item.group === 'analysis' && item.id !== 'photos') : allNavItems)

const viewTitles: Record<AppView, string> = {
  overview: '消息总览',
  story: '回顾故事',
  trends: '变化趋势',
  rhythm: '互动节奏',
  language: '语言线索',
  media: '声音与画面',
  shares: '一起看的内容',
  sleep: '晚安与作息',
  photos: '照片墙',
  moments: '关键时刻',
  wishes: '愿望清单',
  replay: '聊天回放',
  import: '导入聊天',
  settings: '设置',
  print: '打印版',
  yearbook: '年鉴',
}

function formatSyncTime(iso: string) {
  const date = new Date(iso)
  return Number.isNaN(date.valueOf()) ? '' : `${toDateString(date)} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function viewFromHash(): AppView {
  const id = window.location.hash.replace(/^#\/?/, '').split('?')[0]
  if (id === 'print' || id === 'yearbook') return id
  return visibleNav().some((item) => item.id === id) ? (id as AppView) : 'overview'
}

function App() {
  // Outside a snapshot the data source is decided at startup: an archive imported in this
  // browser, else this machine's default archive, else the fictional demo.
  const [booting, setBooting] = useState(!snapshot)
  const [messages, setMessages] = useState<ChatMessage[]>(() => snapshot?.messages ?? [])
  const [sourceName, setSourceName] = useState(snapshot?.sourceName ?? '')
  /** 'default' (this machine's default archive), 'demo', 'snapshot' or an imported archive's id */
  const [activeId, setActiveId] = useState(snapshot ? 'snapshot' : '')
  const isDemo = activeId === 'demo'
  const isDefault = activeId === 'default'
  const [archives, setArchives] = useState<ArchiveMeta[]>([])
  const defaultArchive = useRef<Snapshot | null>(null)
  const [hasDefault, setHasDefault] = useState(false)
  const [profile, setProfile] = useState<Profile>(() => snapshot?.profile ?? demoProfile)
  const [extras, setExtras] = useState<ArchiveExtras>(() => normalizeExtras(snapshot?.extras))
  const [metrics, setMetrics] = useState<MetricSettings>(() => snapshot?.metrics ?? loadMetrics(DEFAULT_METRICS))
  /** Show the archive from the other person's side: their messages become "mine". */
  const [swapped, setSwapped] = useState(() => !snapshot && loadPerspective())
  const [view, setViewState] = useState<AppView>(viewFromHash)
  const [range, setRange] = useState<RangeOption>(snapshot ? (snapshot.defaultRange ? 'custom' : 'all') : '90')
  const [customRange, setCustomRange] = useState<RangeWindow>(snapshot?.defaultRange ?? { start: '', end: '' })
  const [replayTarget, setReplayTarget] = useState<ReplayTarget | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
  const [switcherOpen, setSwitcherOpen] = useState(false)
  /** The WeChat contact the imported archive came from (the default archive keeps its own). */
  const [archiveOrigin, setArchiveOrigin] = useState<ArchiveOrigin | undefined>(undefined)
  /** Set once the current archive is known to be syncable from this computer's WeChat. */
  const [syncTarget, setSyncTarget] = useState<ArchiveOrigin | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [syncedAt, setSyncedAt] = useState('')
  const [importOrigin, setImportOrigin] = useState<ArchiveOrigin | undefined>(undefined)

  const [draftText, setDraftText] = useState('')
  const [importResult, setImportResult] = useState<ChatImportResult | null>(null)
  const [roleMap, setRoleMap] = useState<Record<string, Speaker>>({})
  const [isParsing, setIsParsing] = useState(false)

  const showToast = useCallback((message: string) => {
    setToast(message)
    window.setTimeout(() => setToast((current) => (current === message ? null : current)), 3200)
  }, [])

  const setView = useCallback((next: AppView) => {
    setViewState(next)
    if (window.location.hash !== `#/${next}`) window.history.pushState(null, '', `#/${next}`)
    window.scrollTo({ top: 0 })
  }, [])

  useEffect(() => {
    const onHashChange = () => setViewState(viewFromHash())
    window.addEventListener('popstate', onHashChange)
    window.addEventListener('hashchange', onHashChange)
    return () => {
      window.removeEventListener('popstate', onHashChange)
      window.removeEventListener('hashchange', onHashChange)
    }
  }, [])

  const showDemo = useCallback(() => {
    setMessages(getDemoMessages())
    setSourceName('演示数据')
    setActiveId('demo')
    setProfile(demoProfile)
    setExtras(normalizeExtras(null))
    setArchiveOrigin(undefined)
    setSyncedAt('')
    setRange('90')
  }, [])

  const showDefault = useCallback((archive: Snapshot) => {
    setMessages(archive.messages)
    setSourceName(archive.sourceName)
    setActiveId('default')
    setProfile(archive.profile)
    setExtras(normalizeExtras(archive.extras))
    setArchiveOrigin(undefined)
    setSyncedAt(archive.syncedAt ?? '')
    setRange(archive.defaultRange ? 'custom' : 'all')
    setCustomRange(archive.defaultRange ?? { start: '', end: '' })
  }, [])

  const showImported = useCallback((meta: ArchiveMeta, archiveMessages: ChatMessage[]) => {
    setMessages(sortMessages(archiveMessages))
    setSourceName(meta.sourceName)
    setActiveId(meta.id)
    setProfile(meta.profile)
    setExtras(normalizeExtras(meta.extras))
    setArchiveOrigin(meta.origin)
    setSyncedAt(meta.origin ? meta.savedAt : '')
    setRange('all')
  }, [])

  /** Opens another saved archive ('default', 'demo' or an imported id) and remembers the choice. */
  const switchArchive = useCallback(async (id: string, list?: ArchiveMeta[]) => {
    const metas = list ?? archives
    const meta = metas.find((item) => item.id === id)
    if (meta) {
      const archiveMessages = await loadArchiveMessages(id)
      if (archiveMessages) {
        showImported(meta, archiveMessages)
        saveActiveId(id)
        return true
      }
    }
    if (id === 'default' && defaultArchive.current) {
      showDefault(defaultArchive.current)
      saveActiveId('default')
      return true
    }
    if (id === 'demo') {
      showDemo()
      saveActiveId('demo')
      return true
    }
    return false
  }, [archives, showDefault, showDemo, showImported])

  // Outside a snapshot: reopen the archive used last time, else the newest imported one,
  // else this machine's default archive, else the fictional demo.
  useEffect(() => {
    if (snapshot) return
    let cancelled = false
    void Promise.all([listArchives(), loadDefaultArchive()]).then(async ([metas, fallback]) => {
      if (cancelled) return
      defaultArchive.current = fallback
      setHasDefault(Boolean(fallback))
      setArchives(metas)
      const wanted = loadActiveId()
      const order = [wanted, ...metas.map((meta) => meta.id), 'default', 'demo'].filter(Boolean)
      for (const id of order) {
        if (cancelled) return
        if (await switchArchive(id, metas)) break
      }
      setBooting(false)
    })
    return () => { cancelled = true }
    // run once: switchArchive is passed the list it needs
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (!snapshot) saveMetrics(metrics)
  }, [metrics])
  useEffect(() => {
    if (!snapshot) savePerspective(swapped)
  }, [swapped])

  /* ---------------------- names, bookmarks, notes, words ---------------------- */

  const activeIdRef = useRef(activeId)
  activeIdRef.current = activeId
  /** The default archive's file time as this page last saw it. */
  const knownMtime = useRef(0)
  /** What the background sync last did for the default archive (null where no local server answers). */
  const [autoStatus, setAutoStatus] = useState<DefaultSyncStatus | null>(null)
  /** This page is open through the share link: whoever is here is the other person. */
  const visitor = isDefault && Boolean(autoStatus?.visitor)
  const self: Speaker = visitor ? 'partner' : 'me'
  /** Known to be the person the archive belongs to (or a page with no server behind it). */
  const owner = !isDefault || (autoStatus !== null && !visitor)
  // through the share link there is nothing to import, no settings to save and no photos to read
  const navItems = visibleNav().filter((item) => owner || (item.group === 'analysis' && item.id !== 'photos'))

  const saveProfile = useCallback((next: Profile) => {
    if (activeId === 'default' && defaultArchive.current) {
      setProfile(next)
      defaultArchive.current = { ...defaultArchive.current, profile: next }
      void patchDefaultArchive({ profile: next }).catch(() => showToast('没能写回默认档案，修改只在这次打开时有效'))
      return
    }
    setProfile(next)
    const meta = archives.find((item) => item.id === activeId)
    if (!meta) return
    const changed = { ...meta, profile: next }
    setArchives((current) => current.map((item) => (item.id === changed.id ? changed : item)))
    void saveMeta(changed).catch(() => showToast('浏览器没能保存这次修改'))
  }, [activeId, archives, showToast])

  // Both people can have the default archive open. Changes show here at once, wait in line, and
  // are merged into the newest file by the server; its answer includes what the other one did.
  const pendingOps = useRef<ExtrasOp[]>([])
  const sending = useRef(false)
  const retryTimer = useRef(0)
  const selfRef = useRef(self)
  selfRef.current = self

  /** Takes the server's version, with whatever is still waiting to be sent on top. */
  const adoptExtras = useCallback((saved: ArchiveExtras) => {
    const merged = applyExtrasOps(saved, pendingOps.current, selfRef.current)
    if (defaultArchive.current) defaultArchive.current = { ...defaultArchive.current, extras: merged }
    if (activeIdRef.current === 'default') setExtras(merged)
  }, [])

  const sendPending = useCallback(async () => {
    if (sending.current) return
    sending.current = true
    window.clearTimeout(retryTimer.current)
    try {
      while (pendingOps.current.length) {
        const batch = pendingOps.current.slice(0, 50)
        try {
          const saved = await sendExtrasOps(batch)
          pendingOps.current = pendingOps.current.slice(batch.length)
          // nothing else changed in between, so this page has seen everything in the file
          if (saved.previousMtime === knownMtime.current) knownMtime.current = saved.archiveMtime
          adoptExtras(saved.extras)
        } catch (error) {
          if (!(error instanceof RefusedError)) {
            showToast('还没有存上，会自动重试，先别关掉页面')
            retryTimer.current = window.setTimeout(() => void sendPending(), 8000)
            return
          }
          // it will never be accepted: drop it and show what is really saved
          pendingOps.current = pendingOps.current.slice(batch.length)
          showToast(`没有保存：${error.message}`)
          const archive = await loadDefaultArchive()
          if (archive) adoptExtras(normalizeExtras(archive.extras))
        }
      }
    } finally {
      sending.current = false
    }
  }, [adoptExtras, showToast])

  /** Changes bookmarks, notes, wishes or words of the open archive and saves them where it lives. */
  const changeExtras = useCallback((ops: ExtrasOp[]) => {
    if (activeId === 'default' && defaultArchive.current) {
      const next = applyExtrasOps(normalizeExtras(defaultArchive.current.extras), ops, self)
      defaultArchive.current = { ...defaultArchive.current, extras: next }
      setExtras(next)
      pendingOps.current.push(...ops)
      void sendPending()
      return
    }
    const meta = archives.find((item) => item.id === activeId)
    const next = applyExtrasOps(meta?.extras ?? extras, ops, 'me')
    setExtras(next)
    if (!meta) return
    const changed = { ...meta, extras: next }
    setArchives((current) => current.map((item) => (item.id === changed.id ? changed : item)))
    void saveMeta(changed).catch(() => showToast('浏览器没能保存这次修改'))
  }, [activeId, archives, extras, self, sendPending, showToast])

  // closing the tab with something unsent would lose it without a word
  useEffect(() => {
    const warn = (event: BeforeUnloadEvent) => { if (pendingOps.current.length) event.preventDefault() }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [])

  /* --------------------------------- sync --------------------------------- */

  const messagesRef = useRef(messages)
  messagesRef.current = messages

  /** Loads the default archive file again after a sync or the other person changed it. */
  const reloadDefault = useCallback(async () => {
    const archive = await loadDefaultArchive()
    if (!archive) return null
    const previous = defaultArchive.current
    const saved = normalizeExtras(archive.extras)
    // the same chat with only a wish added: keep the messages, so nothing is counted again
    const sameChat = Boolean(previous) && previous?.syncedAt === archive.syncedAt && previous?.messages.length === archive.messages.length
    defaultArchive.current = { ...archive, messages: sameChat && previous ? previous.messages : archive.messages }
    if (activeIdRef.current === 'default') {
      if (!sameChat) setMessages(archive.messages)
      setSyncedAt(archive.syncedAt ?? '')
      setProfile(archive.profile)
    }
    adoptExtras(saved)
    const known = new Set(previous?.extras?.wishes?.map((wish) => wish.id))
    const newWishes = saved.wishes.filter((wish) => !known.has(wish.id) && (wish.by ?? 'me') !== selfRef.current)
    return { archive, newWishes }
  }, [adoptExtras])

  /** Pulls the chat again from this computer's WeChat and saves what's new where the archive lives. */
  const runSync = useCallback(async (target: ArchiveOrigin, quiet: boolean) => {
    const before = messagesRef.current
    const intoDefault = isDefault
    const meta = archives.find((item) => item.id === activeId)
    setSyncing(true)
    try {
      // the default archive is a file: the local server updates it (the same job its timer runs)
      if (intoDefault) {
        const { result, status } = await syncDefaultOnServer()
        if (status) {
          setAutoStatus(status)
          // only when the file is read again below: otherwise the other person's change since the
          // last look would count as seen, and never show up here
          if (result.status === 'updated') knownMtime.current = status.archiveMtime
        }
        if (result.status === 'updated') await reloadDefault()
        if (result.status === 'updated' && result.added > 0) showToast(`已从微信同步 ${formatNumber(result.added)} 条新消息`)
        else if (!quiet) showToast(result.status === 'unchanged' ? '已经是最新的聊天记录' : result.message)
        return
      }
      const fresh = await fetchLatest(target)
      // the user switched to another archive while WeChat was being read
      if (messagesRef.current !== before) return
      const { messages: merged, added, rewritten } = mergeLatest(before, fresh)
      const changed = added > 0 || merged.length !== before.length || rewritten
      const now = new Date().toISOString()
      if (meta && (changed || !meta.origin)) {
        const next = { ...meta, savedAt: now, origin: target, ...archiveSpan(merged) }
        await saveArchive(next, merged)
        setArchives((current) => current.map((item) => (item.id === next.id ? next : item)))
        setArchiveOrigin(target)
      }
      if (changed) setMessages(merged)
      setSyncedAt(now)
      if (added > 0) showToast(`已从微信同步 ${formatNumber(added)} 条新消息`)
      else if (!quiet) showToast('已经是最新的聊天记录')
    } catch (error) {
      if (!quiet) showToast(error instanceof Error ? `同步失败：${error.message}` : '同步失败')
    } finally {
      setSyncing(false)
    }
  }, [activeId, archives, isDefault, reloadDefault, showToast])

  // Find out whether this archive came from this computer's WeChat; if so, bring it up to date once.
  const autoSynced = useRef(new Set<string>())
  const runSyncRef = useRef(runSync)
  runSyncRef.current = runSync
  const archiveOriginRef = useRef(archiveOrigin)
  archiveOriginRef.current = archiveOrigin
  useEffect(() => {
    setSyncTarget(null)
    if (snapshot || booting || isDemo || !sourceName) return
    let cancelled = false
    const known = isDefault ? defaultArchive.current?.origin : archiveOriginRef.current
    void (async () => {
      if (!(await canSyncWeChat())) return
      const target = await resolveOrigin(known, sourceName).catch(() => null)
      if (cancelled || !target) return
      setSyncTarget(target)
      const key = `${activeId}:${target.username}`
      if (autoSynced.current.has(key)) return
      autoSynced.current.add(key)
      if (isDefault) {
        // the server syncs on its own; only ask now if it hasn't checked in a while
        const status = await fetchDefaultStatus()
        if (status?.checkedAt && Date.now() - Date.parse(status.checkedAt) < 10 * 60_000) return
      }
      void runSyncRef.current(target, true)
    })()
    return () => { cancelled = true }
  }, [booting, isDemo, isDefault, activeId, sourceName])

  // Keep an open page current: the default archive is updated in the background by the local
  // (or share) server, so look for a newer file every few minutes and when the tab comes back.
  useEffect(() => {
    if (snapshot || booting || activeId !== 'default') return
    let cancelled = false
    const check = async () => {
      if (document.visibilityState === 'hidden') return
      const status = await fetchDefaultStatus()
      if (cancelled || !status) return
      setAutoStatus(status)
      if (!knownMtime.current) {
        knownMtime.current = status.archiveMtime
        return
      }
      // changed on disk, by a sync or by the other person; our own saves already moved knownMtime
      if (status.archiveMtime !== knownMtime.current && !sending.current) {
        knownMtime.current = status.archiveMtime
        const before = messagesRef.current.length
        const loaded = await reloadDefault()
        if (!loaded) return
        const added = loaded.archive.messages.length - before
        const other = status.visitor ? loaded.archive.profile.myName : loaded.archive.profile.partnerName
        if (loaded.newWishes.length) showToast(`${other} 加了新愿望：${loaded.newWishes[loaded.newWishes.length - 1].text}`)
        else if (added > 0) showToast(`聊天记录已自动更新：新增 ${formatNumber(added)} 条消息`)
      }
    }
    void check()
    const timer = window.setInterval(() => void check(), 2 * 60_000)
    const onVisible = () => { if (document.visibilityState === 'visible') void check() }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [booting, activeId, reloadDefault, showToast])

  // Archives imported in this browser have no server keeping them current: sync them from the
  // page every half hour while it is open and visible.
  useEffect(() => {
    if (!syncTarget || isDefault) return
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') void runSyncRef.current(syncTarget, true)
    }, 30 * 60_000)
    return () => window.clearInterval(timer)
  }, [syncTarget, isDefault])
  useEffect(() => {
    setShareOpen(false)
    setSwitcherOpen(false)
  }, [view])

  /* ------------------------------ derived data ----------------------------- */

  // the counting rules every computation below reads; set before any of them runs
  setMetricSettings(metrics)
  /** From the other person's side when the perspective is swapped; used for replay too. */
  const viewMessages = useMemo(() => (swapped ? swapSpeakers(messages) : messages), [messages, swapped])
  const viewProfile = useMemo(() => (swapped ? swapProfile(profile) : profile), [profile, swapped])
  /** Messages with their "logical day": a chat past midnight stays on the evening it began. */
  const dayMessages = useMemo(() => applyDayStart(viewMessages, metrics.dayStartHour), [viewMessages, metrics.dayStartHour])
  const window_ = useMemo(() => resolveRange(dayMessages, range, customRange), [dayMessages, range, customRange])
  const filtered = useMemo(() => filterByWindow(dayMessages, window_), [dayMessages, window_])
  // metrics is a dependency: it changes how sessions, late night and days are counted
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const analytics = useMemo(() => buildAnalytics(filtered, window_), [filtered, window_, metrics])
  const previous = useMemo(() => {
    if (range === 'all' || !window_) return null
    const prevWindow = previousWindow(window_, range)
    const prevMessages = filterByWindow(dayMessages, prevWindow)
    if (!prevMessages.length || !prevWindow || prevWindow.start < dayMessages[0].date) return null
    const activeDays = new Set(prevMessages.map((message) => message.date)).size
    return {
      total: prevMessages.length,
      activeDays,
      averagePerDay: Math.round(prevMessages.length / Math.max(1, activeDays)),
      label: rangeYear(range) ? '去年同期' : '上一段时间',
    }
  }, [dayMessages, range, window_])
  const storyYear = rangeYear(range)
  const [yearbookYear, setYearbookYear] = useState(() => Number(new URLSearchParams(window.location.hash.split('?')[1] ?? '').get('year')) || 0)
  const years = useMemo(() => archiveYears(dayMessages), [dayMessages])
  // word segmentation is the slowest step, so only run it when a page needs it
  const needsLanguage = view === 'language' || view === 'story' || view === 'print' || shareOpen
  // It blocks for a couple of seconds on large archives, so let the loading state paint first.
  const dictionary = extras.dictionary
  const [languageResult, setLanguageResult] = useState<{ source: ChatMessage[]; dictionary: Dictionary; value: LanguageAnalytics } | null>(null)
  const languageFresh = languageResult?.source === filtered && languageResult.dictionary === dictionary
  const language = languageFresh ? languageResult.value : null
  useEffect(() => {
    if (!needsLanguage || languageFresh) return
    let cancelled = false
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        if (!cancelled) setLanguageResult({ source: filtered, dictionary, value: buildLanguage(filtered, dictionary) })
      })
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [needsLanguage, filtered, dictionary, languageFresh])
  const media = useMemo(
    () => (view === 'media' || view === 'story' || view === 'print' ? buildMedia(filtered, analytics.spanDays) : null),
    [view, filtered, analytics.spanDays],
  )
  const milestones = useMemo(() => {
    if (view !== 'moments' && view !== 'story' && view !== 'print' && view !== 'overview' && view !== 'yearbook') return []
    const found = buildMilestones(dayMessages, buildAnalytics(dayMessages, resolveRange(dayMessages, 'all', { start: '', end: '' })), viewProfile, dictionary)
    return [...found, ...personalMilestones(viewMessages, extras, viewProfile)]
      .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, dayMessages, viewMessages, viewProfile, dictionary, extras, metrics])
  const today = toDateString(new Date())
  const onThisDay = useMemo(() => (view === 'overview' ? buildOnThisDay(viewMessages, today) : []), [view, viewMessages, today])
  // on the default archive, wait until it's known which of the two is looking
  const { news, dismiss: dismissNews } = useNews(isDefault && !autoStatus ? '' : activeId, messages, extras, self, view === 'overview' && !booting)
  const festivals = useMemo(
    () => (view === 'moments' ? buildFestivalTable(viewMessages, viewProfile) : undefined),
    [view, viewMessages, viewProfile],
  )

  const toggleBookmark = useCallback((message: ChatMessage) => {
    const key = messageKey(message)
    const has = extras.bookmarks.includes(key)
    changeExtras([{ op: 'bookmark', key, on: !has }])
    showToast(has ? '已取消收藏' : '已收藏，会出现在「关键时刻」里')
  }, [extras, changeExtras, showToast])

  /** Offline snapshots show what was saved but can't change it. */
  const readOnly = Boolean(snapshot)

  const addWish = useCallback((message: ChatMessage) => {
    const key = messageKey(message)
    if (extras.wishes.some((wish) => wish.messageKey === key)) {
      showToast('这句话已经在愿望清单里了')
      return
    }
    changeExtras([{ op: 'wish.add', wish: wishFromMessage(message) }])
    showToast('已加入愿望清单，可以在那里改文字和分类')
  }, [extras, changeExtras, showToast])

  const addComment = useCallback((on: string, text: string) => {
    const id = `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    changeExtras([{ op: 'comment.add', comment: { id, on, text, by: self, at: new Date().toISOString() } }])
    showToast(isDefault ? `留言已保存，${self === 'me' ? profile.partnerName : profile.myName} 打开时会看到` : '留言已保存')
  }, [changeExtras, isDefault, profile.myName, profile.partnerName, self, showToast])

  const saveNote = useCallback((date: string, text: string, was: string) => {
    changeExtras([{ op: 'note', date, text, was }])
    showToast(text ? '备注已保存' : '备注已删除')
  }, [changeExtras, showToast])
  // per-month changes and the time spent on each other; one cheap pass, used by several pages
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const trends = useMemo(() => buildTrends(filtered, analytics.spanDays), [filtered, analytics.spanDays, metrics])
  const companion = trends.companion
  const insights = useMemo(
    () => buildInsights(analytics, viewProfile, previous?.total ?? null, companion, previous?.label),
    [analytics, viewProfile, previous, companion],
  )

  const togetherDays = useMemo(() => {
    const start = profile.anniversary || messages[0]?.date
    return start ? daysBetween(start, toDateString(new Date())) + 1 : 0
  }, [profile.anniversary, messages])

  const shareData = useMemo(
    () => (language ? { analytics, language, profile: viewProfile, togetherDays, callSeconds: companion.callSeconds, year: storyYear, previousTotal: previous?.total ?? null } : null),
    [analytics, language, viewProfile, togetherDays, companion.callSeconds, storyYear, previous],
  )

  /* -------------------------------- actions -------------------------------- */

  const openReplay = useCallback((target: { messageId?: string; date?: string; query?: string }) => {
    setReplayTarget({ ...target, nonce: Date.now() })
    setView('replay')
  }, [setView])

  const handleImportText = (text: string, fileName: string, origin?: ArchiveOrigin) => {
    try {
      const parsed = parseChatFile(text, fileName)
      setImportOrigin(origin)
      const inferredRoles = Object.fromEntries(
        parsed.participants
          .filter((participant) => participant.suggestedRole !== 'unknown')
          .map((participant) => [participant.name, participant.suggestedRole as Speaker]),
      )
      setDraftText(text.length > 200_000 ? '' : text)
      setImportResult(parsed)
      setRoleMap(inferredRoles)
      if (parsed.status === 'error') {
        showToast(parsed.diagnostics.find((diagnostic) => diagnostic.severity === 'error')?.message ?? '源数据解析失败')
      } else {
        showToast(`已识别 ${formatNumber(parsed.detectedRows)} 条源记录`)
      }
      return { parsed, roles: inferredRoles }
    } catch (error) {
      showToast(error instanceof Error ? error.message : '文件读取失败，请换一个文件重试')
      return null
    }
  }

  const handleFileSelected = async (file: File) => {
    setIsParsing(true)
    try {
      handleImportText(await file.text(), file.name)
    } finally {
      setIsParsing(false)
    }
  }

  const handleParseDraft = () => {
    if (!draftText.trim()) return
    setIsParsing(true)
    window.setTimeout(() => {
      handleImportText(draftText, '粘贴内容.txt')
      setIsParsing(false)
    }, 0)
  }

  const handleLoadDemoSource = () => {
    const sample = [
      '2025-02-14 20:31:02 我',
      '今晚想吃什么？',
      '2025-02-14 20:31:20 小满',
      '都可以，听你的',
      '2025-02-14 21:08:44 我: 那去吃上次说的那家吧',
      '2025-02-14 21:10:05 小满: 好呀，周末一起去。',
      '小满 2025-02-14 23:02:11',
      '晚安～',
    ].join('\n')
    setDraftText(sample)
    handleImportText(sample, '微信聊天样例.txt')
  }

  const handleRoleChange = (sender: string, role: Speaker | '') => {
    setRoleMap((current) => {
      const next = { ...current }
      if (role) next[sender] = role
      else delete next[sender]
      return next
    })
  }

  const loadIntoWorkbench = (result: ChatImportResult, roles: Record<string, Speaker>, origin?: ArchiveOrigin) => {
    if (!result.messages.length) return
    const mapped = sortMessages(applyParticipantRoles(result.messages, roles))
    // the same chat imported again replaces its archive (and keeps its names, bookmarks and notes)
    const existing = archives.find((meta) => (origin && meta.origin?.username === origin.username) || meta.sourceName === result.fileName)
    const partner = result.participants
      .filter((participant) => roles[participant.name] === 'partner')
      .sort((a, b) => b.messageCount - a.messageCount)[0]?.name
    const meta: ArchiveMeta = {
      id: existing?.id ?? newArchiveId(),
      sourceName: result.fileName,
      savedAt: new Date().toISOString(),
      origin: origin ?? existing?.origin,
      profile: existing?.profile ?? {
        // "me" is the same person in every archive; the other side comes from the chat
        myName: isDemo ? demoProfile.myName : profile.myName,
        partnerName: (origin?.name ?? partner ?? 'TA').slice(0, 8),
        anniversary: '',
        relation: 'lover',
      },
      extras: existing?.extras ?? normalizeExtras(null),
      ...archiveSpan(mapped),
    }
    showImported(meta, mapped)
    setArchives((current) => [meta, ...current.filter((item) => item.id !== meta.id)])
    saveActiveId(meta.id)
    setView('overview')
    void saveArchive(meta, mapped)
      .then(() => showToast(existing ? `已更新这份档案：${formatNumber(mapped.length)} 条消息` : `已载入并在本地保存 ${formatNumber(mapped.length)} 条消息`))
      .catch(() => showToast(`已载入 ${formatNumber(mapped.length)} 条消息（浏览器未能保存，刷新后需重新导入）`))
  }

  const handleLoadAnalysis = () => {
    if (importResult) loadIntoWorkbench(importResult, roleMap, importOrigin)
  }

  /** One-click path: go straight to the workbench when both sides were identified, otherwise stay to review. */
  const handleWeChatExtracted = (text: string, fileName: string, origin: ArchiveOrigin) => {
    const outcome = handleImportText(text, fileName, origin)
    if (!outcome || outcome.parsed.status === 'error') return
    const assigned = Object.values(outcome.roles)
    if (assigned.includes('me') && assigned.includes('partner')) loadIntoWorkbench(outcome.parsed, outcome.roles, origin)
  }

  const handleExport = () => {
    const report = {
      source: sourceName,
      profile: viewProfile,
      range: window_,
      generatedAt: new Date().toISOString(),
      overview: {
        totalMessages: analytics.totalMessages,
        mine: analytics.mine,
        partner: analytics.partner,
        activeDays: analytics.activeDays,
        averagePerActiveDay: analytics.averagePerDay,
        replyMedianMinutes: analytics.replyMedian,
        sessions: analytics.sessions,
        sessionStarters: analytics.sessionStarters,
        peakDay: analytics.peakDay,
        activeHour: analytics.activeHourLabel,
        longestStreak: analytics.longestStreak,
      },
      insights,
      ...(() => {
        const text = language ?? buildLanguage(filtered, dictionary)
        return { topWords: text.topWords.slice(0, 20), phrases: text.phrases }
      })(),
      milestones: buildMilestones(dayMessages, buildAnalytics(dayMessages, resolveRange(dayMessages, 'all', customRange)), viewProfile, dictionary),
    }
    downloadBlob(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }), `chat-report-${toDateString(new Date())}.json`)
    showToast('分析报告已导出为 JSON')
  }

  const handleExportData = () => {
    const rows = messages.map((message) => ({
      timestamp: `${message.date} ${message.time}`,
      sender: message.speaker === 'me' ? profile.myName : profile.partnerName,
      isMe: message.speaker === 'me',
      type: message.type,
      content: message.content,
    }))
    downloadBlob(new Blob([JSON.stringify({ source: sourceName, exportedAt: new Date().toISOString(), messages: rows }, null, 2)], { type: 'application/json' }), `chat-archive-${toDateString(new Date())}.json`)
    showToast(`已导出 ${formatNumber(rows.length)} 条标准化消息`)
  }

  /** Deletes an imported archive from this browser; if it was open, opens the next one. */
  const handleDeleteArchive = (id: string) => {
    void deleteArchive(id).finally(() => {
      const rest = archives.filter((meta) => meta.id !== id)
      setArchives(rest)
      if (id !== activeId) {
        showToast('档案已删除')
        return
      }
      setImportResult(null)
      setDraftText('')
      const next = rest[0]?.id ?? (defaultArchive.current ? 'default' : 'demo')
      void switchArchive(next, rest).then(() => {
        showToast(next === 'default' ? '档案已删除，已切回本机默认档案' : next === 'demo' ? '档案已删除，已切回演示数据' : '档案已删除，已打开另一份档案')
      })
    })
  }

  /* --------------------------------- render -------------------------------- */

  const rangeControls = (
    <>
      <div className="source-badge">
        <span className={`source-badge-dot ${isDemo ? 'demo' : ''}`} />
        <span className="source-name">{sourceName}</span>
      </div>
      <div className="range-row">
        <label className="range-control">
          <CalendarDays size={16} aria-hidden="true" />
          <span className="range-label">分析区间</span>
          <select value={range} onChange={(event) => setRange(event.target.value as RangeOption)}>
            {Object.entries(rangeLabels).map(([value, label]) => (
              <option key={value} value={value}>{label}</option>
            ))}
            {years.length > 1 || (years.length === 1 && range === `y${years[0]}`) ? (
              <optgroup label="按年">
                {years.map((year) => <option key={year} value={`y${year}`}>{year} 年</option>)}
              </optgroup>
            ) : null}
          </select>
          <ChevronDown size={15} aria-hidden="true" />
        </label>
        {range === 'custom' ? (
          <div className="custom-range">
            <input type="date" aria-label="开始日期" value={customRange.start || window_?.start || ''} min={messages[0]?.date} max={messages[messages.length - 1]?.date} onChange={(event) => setCustomRange((current) => ({ ...current, start: event.target.value }))} />
            <span>—</span>
            <input type="date" aria-label="结束日期" value={customRange.end || window_?.end || ''} min={messages[0]?.date} max={messages[messages.length - 1]?.date} onChange={(event) => setCustomRange((current) => ({ ...current, end: event.target.value }))} />
          </div>
        ) : null}
      </div>
      {window_ ? <span className="range-caption">{formatShortDate(window_.start)} — {formatShortDate(window_.end)}，{window_.start.slice(0, 4)}{window_.end.slice(0, 4) !== window_.start.slice(0, 4) ? `–${window_.end.slice(0, 4)}` : ''}</span> : null}
    </>
  )

  const autoSyncNote = isDefault && autoStatus
    ? autoStatus.autoMinutes
      ? `自动更新已开启：本机服务（npm run dev / preview / share）运行时，每 ${autoStatus.autoMinutes} 分钟从微信同步一次，打开的页面会自动刷新。${autoStatus.checkedAt ? `上次检查 ${formatSyncTime(autoStatus.checkedAt)}` : ''}${autoStatus.updatedAt ? `，上次有新消息 ${formatSyncTime(autoStatus.updatedAt)}` : ''}${autoStatus.result?.status === 'error' || autoStatus.result?.status === 'skipped' ? `。最近一次：${autoStatus.result.message}` : ''}`
      : '自动更新已关闭（WECHAT_AUTOSYNC_MINUTES=0）；可以点侧栏的同步按钮手动更新。'
    : syncTarget
      ? '这份档案在网页打开期间每 30 分钟自动从微信同步一次。'
      : undefined

  const archiveEntries = useMemo<ArchiveEntry[]>(() => {
    const entries: ArchiveEntry[] = archives.map((meta) => ({
      id: meta.id,
      title: `${meta.profile.myName} & ${meta.profile.partnerName}`,
      detail: `${formatNumber(meta.messageCount)} 条 · ${meta.firstDate} 起 · ${meta.sourceName}`,
      deletable: true,
    }))
    if (hasDefault && defaultArchive.current) {
      const archive = defaultArchive.current
      entries.unshift({
        id: 'default',
        title: `${archive.profile.myName} & ${archive.profile.partnerName}（本机默认）`,
        detail: `${formatNumber(archive.messages.length)} 条 · ${archive.sourceName}`,
        deletable: false,
      })
    }
    entries.push({ id: 'demo', title: '演示数据', detail: '虚构的示例聊天，随时可以回来看看', deletable: false })
    return entries
    // the default archive lives in a ref; profile changes re-render through `profile`
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [archives, hasDefault, profile, messages])

  const renderView = () => {
    switch (view) {
      case 'import':
        return (
          <ImportWorkspace
            draftText={draftText}
            result={importResult}
            roleMap={roleMap}
            isParsing={isParsing}
            names={{ me: profile.myName, partner: profile.partnerName }}
            onDraftTextChange={setDraftText}
            onFileSelected={handleFileSelected}
            onWeChatExtracted={handleWeChatExtracted}
            onParseDraft={handleParseDraft}
            onLoadDemo={handleLoadDemoSource}
            onRoleChange={handleRoleChange}
            onLoadAnalysis={handleLoadAnalysis}
            onBackToDashboard={() => setView('overview')}
          />
        )
      case 'trends':
        return <TrendsPage trends={trends} profile={viewProfile} controls={rangeControls} onOpenReplay={openReplay} />
      case 'rhythm':
        return <RhythmPage analytics={analytics} profile={viewProfile} controls={rangeControls} onOpenReplay={openReplay} />
      case 'language':
        return language ? (
          <LanguagePage
            analytics={analytics}
            language={language}
            profile={viewProfile}
            controls={rangeControls}
            onSearch={(query) => openReplay({ query })}
            onOpenReplay={openReplay}
          />
        ) : <LanguageSkeleton count={filtered.length} />
      case 'media':
        return media ? <MediaPage media={media} profile={viewProfile} controls={rangeControls} onOpenReplay={openReplay} /> : null
      case 'sleep':
        return <SleepPage messages={filtered} profile={viewProfile} controls={rangeControls} onOpenReplay={openReplay} />
      case 'shares':
        return <SharesPage messages={filtered} profile={viewProfile} controls={rangeControls} onOpenReplay={openReplay} onSearch={(query) => openReplay({ query })} />
      case 'wishes':
        return (
          <WishesPage
            messages={viewMessages}
            wishes={extras.wishes}
            dismissed={extras.dismissedWishes}
            profile={viewProfile}
            readOnly={readOnly}
            people={{ me: profile.myName, partner: profile.partnerName }}
            self={self}
            canSuggest={!readOnly && (!isDefault || autoStatus !== null) && !visitor}
            onChange={changeExtras}
            onOpenReplay={openReplay}
          />
        )
      case 'photos':
        return <PhotosPage origin={syncTarget} profile={viewProfile} onOpenReplay={openReplay} />
      case 'moments':
        return (
          <MomentsPage
            milestones={milestones}
            profile={viewProfile}
            firstDate={messages[0]?.date ?? ''}
            totalMessages={messages.length}
            onOpenReplay={openReplay}
            onEditProfile={snapshot || !owner ? undefined : () => setView('settings')}
            festivals={festivals}
            lastDate={messages[messages.length - 1]?.date}
          />
        )
      case 'settings':
        return (
          <SettingsPage
            profile={profile}
            dictionary={extras.dictionary}
            metrics={metrics}
            archives={archiveEntries}
            activeId={activeId}
            readOnly={isDemo}
            autoSyncNote={autoSyncNote}
            sourceName={sourceName}
            messageCount={messages.length}
            firstDate={messages[0]?.date ?? ''}
            lastDate={messages[messages.length - 1]?.date ?? ''}
            onSaveProfile={(next) => {
              if (visitor) {
                showToast(`称呼和日子要在 ${profile.myName} 的电脑上改`)
                return
              }
              saveProfile(next)
              showToast('称呼和日子已保存')
            }}
            onSaveDictionary={(next) => {
              if (visitor) {
                showToast(`词典要在 ${profile.myName} 的电脑上改`)
                return
              }
              changeExtras([{ op: 'dictionary', dictionary: next }])
              showToast('词典已保存，正在重新统计')
            }}
            onChangeMetrics={setMetrics}
            onSwitchArchive={(id) => void switchArchive(id)}
            onDeleteArchive={handleDeleteArchive}
            onExportData={handleExportData}
            onGoImport={() => setView('import')}
          />
        )
      case 'yearbook': {
        const year = yearbookYear || storyYear || years[0] || new Date().getFullYear()
        const yearMessages = dayMessages.filter((message) => message.date.startsWith(String(year)))
        const before = previousWindow(resolveRange(dayMessages, `y${year}`, customRange), `y${year}`)
        const previousTotal = before && dayMessages.length && before.start >= dayMessages[0].date ? filterByWindow(dayMessages, before).length : null
        return (
          <YearbookPage
            year={year}
            years={years}
            messages={yearMessages}
            previousTotal={previousTotal || null}
            profile={viewProfile}
            extras={extras}
            milestones={milestones}
            photosOrigin={syncTarget}
            onChangeYear={(next) => {
              window.history.replaceState(null, '', `#/yearbook?year=${next}`)
              setYearbookYear(next)
            }}
            onBack={() => setView('overview')}
          />
        )
      }
      case 'print':
        return language ? (
          <PrintReport
            analytics={analytics}
            previous={previous}
            language={language}
            media={media}
            trends={trends}
            milestones={milestones}
            insights={insights}
            profile={viewProfile}
            firstDate={messages[0]?.date ?? ''}
            lastDate={messages[messages.length - 1]?.date ?? ''}
            totalMessages={messages.length}
          />
        ) : null
      case 'replay':
        return (
          <ReplayPage
            messages={viewMessages}
            profile={viewProfile}
            target={replayTarget}
            bookmarks={extras.bookmarks}
            notes={extras.notes}
            readOnly={readOnly}
            onToggleBookmark={readOnly ? undefined : toggleBookmark}
            onSaveNote={readOnly ? undefined : saveNote}
            onAddWish={readOnly ? undefined : addWish}
            comments={extras.comments}
            people={{ me: profile.myName, partner: profile.partnerName }}
            self={self}
            noteBy={extras.noteBy}
            onAddComment={readOnly ? undefined : addComment}
            onRemoveComment={readOnly ? undefined : (id) => changeExtras([{ op: 'comment.remove', id }])}
            voiceSource={syncTarget ? (message) => voiceUrl(syncTarget.username, message.ts) : undefined}
          />
        )
      default:
        return (
          <OverviewPage
            analytics={analytics}
            previous={previous}
            profile={viewProfile}
            insights={insights}
            controls={rangeControls}
            togetherDays={togetherDays}
            companion={companion}
            onOpenReplay={openReplay}
            onPlayStory={() => setView('story')}
            onThisDay={onThisDay}
            news={news ? (
              <NewsPanel
                news={news}
                messages={messages}
                people={{ me: profile.myName, partner: profile.partnerName }}
                self={self}
                onOpenReplay={openReplay}
                onOpenWishes={() => setView('wishes')}
                onDismiss={dismissNews}
              />
            ) : null}
            storyLabel={storyYear ? `播放 ${storyYear} 年度回顾` : undefined}
          />
        )
    }
  }

  const openYearbook = () => {
    const year = storyYear ?? years[0]
    if (!year) return
    setYearbookYear(year)
    setView('yearbook')
    window.history.replaceState(null, '', `#/yearbook?year=${year}`)
  }
  const exitStory = useCallback(() => setView('overview'), [setView])
  const openShare = useCallback(() => setShareOpen(true), [])

  const mainRef = useRef<HTMLElement>(null)
  const scrolled = useScrolled()
  useScrollReveal(mainRef, view !== 'print' && view !== 'yearbook')
  usePointerGlow(view !== 'print' && view !== 'yearbook')

  return (
    <div className={`app-shell ${view === 'print' || view === 'yearbook' ? 'print-mode' : ''} ${snapshot ? 'snapshot-mode' : ''}`}>
      <aside className="sidebar">
        <div className="brand-lockup">
          <div className="brand-mark">
            <Heart size={18} fill="currentColor" aria-hidden="true" />
          </div>
          <div>
            <div className="brand-name">关系档案</div>
            <div className="brand-caption">WECHAT LOVE STORY</div>
          </div>
        </div>

        <div className="couple-switcher">
          <button
            type="button"
            className={`couple-card ${snapshot || !owner ? 'static' : ''}`}
            aria-haspopup={snapshot || !owner ? undefined : 'menu'}
            aria-expanded={snapshot || !owner ? undefined : switcherOpen}
            onClick={() => { if (!snapshot && owner) setSwitcherOpen((open) => !open) }}
          >
            <div className="couple-avatars" aria-hidden="true">
              <span className="avatar-me">{viewProfile.myName.slice(0, 1)}</span>
              <span className="avatar-partner">{viewProfile.partnerName.slice(0, 1)}</span>
            </div>
            <div className="couple-copy">
              <strong>{viewProfile.myName} & {viewProfile.partnerName}</strong>
              <small>{profile.anniversary ? `${togetherWord(profile)}第 ${formatNumber(togetherDays)} 天` : `认识第 ${formatNumber(togetherDays)} 天`}</small>
            </div>
            {snapshot || !owner ? null : <ChevronsUpDown size={15} className="couple-caret" aria-hidden="true" />}
          </button>
          <button
            type="button"
            className={`perspective-button ${swapped ? 'active' : ''}`}
            onClick={() => setSwapped((value) => !value)}
            title={swapped ? `换回 ${profile.myName} 的视角` : `换成 ${profile.partnerName} 的视角：TA 的消息会显示为「我」`}
            aria-pressed={swapped}
          >
            <ArrowLeftRight size={13} aria-hidden="true" />
            {swapped ? `正在以 ${profile.partnerName} 的视角查看` : `换成 ${profile.partnerName} 的视角`}
          </button>
          {switcherOpen && !snapshot ? (
            <div className="archive-menu" role="menu">
              {archiveEntries.map((entry) => (
                <button
                  key={entry.id}
                  type="button"
                  role="menuitem"
                  className={entry.id === activeId ? 'active' : ''}
                  onClick={() => {
                    setSwitcherOpen(false)
                    if (entry.id !== activeId) void switchArchive(entry.id)
                  }}
                >
                  <strong>{entry.title}</strong>
                  <span>{entry.detail}</span>
                </button>
              ))}
              <button type="button" role="menuitem" className="archive-menu-add" onClick={() => { setSwitcherOpen(false); setView('import') }}>
                <Upload size={14} aria-hidden="true" /> 导入新的聊天
              </button>
            </div>
          ) : null}
        </div>

        <nav className="sidebar-nav" aria-label="分析导航">
          <div className="nav-group-label">工作台</div>
          {navItems.filter((item) => item.group === 'analysis').map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${view === id ? 'active' : ''}`} type="button" aria-current={view === id ? 'page' : undefined} onClick={() => setView(id)}>
              <Icon size={17} strokeWidth={2.1} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
          {navItems.some((item) => item.group === 'manage') ? <div className="nav-group-label nav-group-spaced">管理</div> : null}
          {navItems.filter((item) => item.group === 'manage').map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${view === id ? 'active' : ''}`} type="button" aria-current={view === id ? 'page' : undefined} onClick={() => setView(id)}>
              <Icon size={17} strokeWidth={2.1} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </nav>

        <div className="sidebar-bottom">
          <div className="privacy-note">
            <ShieldCheck size={17} aria-hidden="true" />
            <div>
              <strong>{snapshot ? '离线快照' : '本地优先'}</strong>
              <span>{snapshot ? `生成于 ${formatShortDate(snapshot.generatedAt.slice(0, 10))}，所有内容都在这个文件里，无需联网` : '聊天内容只在浏览器中解析和保存，不会上传'}</span>
            </div>
          </div>
          <div className="sidebar-user">
            <span className="user-avatar"><MessageCircle size={14} aria-hidden="true" /></span>
            <div>
              <strong>{formatNumber(messages.length)} 条消息</strong>
              <span>{messages.length ? `${messages[0].date} 起` : '还没有数据'}</span>
            </div>
            {syncTarget ? (
              <button
                type="button"
                className={`sync-button ${syncing ? 'syncing' : ''}`}
                onClick={() => void runSync(syncTarget, false)}
                disabled={syncing}
                aria-label="从本机微信同步最新消息"
                title={syncing ? '正在从本机微信读取最新消息…' : [
                  '从本机微信同步最新消息',
                  isDefault && autoStatus?.autoMinutes ? `已开启自动同步：每 ${autoStatus.autoMinutes} 分钟检查一次` : '',
                  isDefault && autoStatus?.checkedAt ? `上次检查：${formatSyncTime(autoStatus.checkedAt)}` : '',
                  syncedAt ? `上次有新消息：${formatSyncTime(syncedAt)}` : '',
                ].filter(Boolean).join('\n')}
              >
                <RefreshCw size={14} aria-hidden="true" />
              </button>
            ) : null}
          </div>
        </div>
      </aside>

      <main className="main-content" id="top" ref={mainRef}>
        <header className={`topbar ${scrolled ? 'scrolled' : ''}`}>
          <div className="breadcrumbs">
            <span>关系档案</span>
            <span className="breadcrumb-slash">/</span>
            <strong>{viewTitles[view]}</strong>
          </div>
          <div className="topbar-actions">
            <div className="sync-status">
              <span className={`status-dot ${isDemo ? 'demo' : ''}`} />
              <span>{snapshot ? '离线快照 · 只读' : booting ? '正在打开档案' : isDemo ? '演示数据模式' : visitor ? '两个人的档案' : isDefault ? '本机默认档案' : '本地档案已载入'}</span>
            </div>
            {view !== 'import' && view !== 'settings' ? (
              <>
                <button className="secondary-button" type="button" onClick={() => setShareOpen(true)} disabled={!analytics.totalMessages}>
                  <ImageDown size={15} aria-hidden="true" />
                  <span className="hide-narrow">纪念卡片</span>
                </button>
                <button
                  className="icon-button"
                  type="button"
                  onClick={openYearbook}
                  disabled={!years.length}
                  aria-label="生成年鉴"
                  data-tooltip={`生成 ${storyYear ?? years[0] ?? ''} 年鉴（可打印 / 存为 PDF）`}
                >
                  <BookHeart size={17} aria-hidden="true" />
                </button>
                <button className="icon-button" type="button" onClick={handleExport} aria-label="导出分析报告" data-tooltip="导出分析报告 JSON">
                  <Download size={17} aria-hidden="true" />
                </button>
                {snapshot || !owner ? null : (
                  <button className="primary-button topbar-import" type="button" onClick={() => setView('import')}>
                    <Upload size={16} aria-hidden="true" />
                    导入聊天
                  </button>
                )}
              </>
            ) : (
              <button className="ghost-button topbar-back-button" type="button" onClick={() => setView('overview')}>
                <LayoutDashboard size={15} aria-hidden="true" />
                回到总览
              </button>
            )}
          </div>
        </header>

        {booting ? (
          <div className="boot-splash" role="status" aria-live="polite">
            <Heart size={30} fill="currentColor" aria-hidden="true" />
            <span>正在打开你们的档案…</span>
          </div>
        ) : renderView()}

        <footer className="page-footer">
          <span><ShieldCheck size={14} /> 数据只在本地浏览器处理</span>
          <span>关系档案 · v0.2.0</span>
        </footer>
      </main>

      {view === 'print' || view === 'yearbook' || view === 'story' ? null : (
        <MobileNav
          items={navItems}
          view={view}
          names={`${viewProfile.myName} & ${viewProfile.partnerName}`}
          caption={`${profile.anniversary ? togetherWord(profile) : '认识'}第 ${formatNumber(togetherDays)} 天 · ${formatNumber(messages.length)} 条消息`}
          perspective={swapped ? `换回 ${profile.myName} 的视角` : `换成 ${profile.partnerName} 的视角`}
          onNavigate={setView}
          onSwapPerspective={() => setSwapped((value) => !value)}
          onShareCard={openShare}
          onYearbook={openYearbook}
          sync={syncTarget ? { busy: syncing, onSync: () => void runSync(syncTarget, false) } : undefined}
        />
      )}

      {view === 'story' ? (
        <StoryPage
          analytics={analytics}
          language={language}
          media={media}
          companion={companion}
          milestones={milestones}
          profile={viewProfile}
          togetherDays={togetherDays}
          year={storyYear}
          previous={previous}
          suspended={shareOpen}
          onExit={exitStory}
          onOpenShare={openShare}
        />
      ) : null}

      {shareOpen && shareData ? (
        <ShareCardDialog data={shareData} onClose={() => setShareOpen(false)} onDownloaded={() => showToast('纪念卡片已保存')} />
      ) : null}

      {toast ? <div className="toast" role="status"><ShieldCheck size={16} /> {toast}</div> : null}
    </div>
  )
}

function LanguageSkeleton({ count }: { count: number }) {
  return (
    <div className="page-content language-skeleton" role="status" aria-live="polite">
      <div className="skeleton-title">
        <span className="skeleton-spinner" aria-hidden="true" />
        <div>
          <strong>正在读你们说过的每一句话…</strong>
          <span>为 {formatNumber(count)} 条消息做分词和统计，只在本机计算</span>
        </div>
      </div>
      <div className="skeleton-grid four">{[0, 1, 2, 3].map((item) => <div key={item} className="skeleton-block" style={{ height: 132 }} />)}</div>
      <div className="skeleton-block" style={{ height: 240 }} />
      <div className="skeleton-grid two">{[0, 1].map((item) => <div key={item} className="skeleton-block" style={{ height: 320 }} />)}</div>
    </div>
  )
}

export default App
