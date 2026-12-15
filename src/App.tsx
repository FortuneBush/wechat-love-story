import {
  Activity,
  AudioLines,
  Clapperboard,
  LineChart,
  CalendarDays,
  ChevronDown,
  Download,
  Heart,
  ImageDown,
  LayoutDashboard,
  MessageCircle,
  MessageSquareQuote,
  MessagesSquare,
  RefreshCw,
  Settings2,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import ImportWorkspace from './components/ImportWorkspace'
import ShareCardDialog from './components/ShareCardDialog'
import { usePointerGlow, useScrollReveal, useScrolled } from './components/motion'
import { demoProfile, getDemoMessages } from './data/demo'
import {
  archiveYears,
  buildAnalytics,
  buildLanguage,
  buildMilestones,
  filterByWindow,
  previousWindow,
  rangeLabels,
  rangeYear,
  resolveRange,
  sortMessages,
  type RangeOption,
  type RangeWindow,
} from './lib/analytics'
import { formatNumber, formatShortDate } from './lib/format'
import { applyParticipantRoles, parseChatFile } from './lib/importer'
import { buildInsights } from './lib/insights'
import { buildMedia } from './lib/media'
import { buildTrends } from './lib/trends'
import { clearArchive, downloadBlob, loadArchive, loadProfile, saveArchive, saveProfile } from './lib/storage'
import { loadDefaultArchive, snapshot, type ArchiveOrigin, type Snapshot } from './lib/snapshot'
import { canSyncWeChat, fetchLatest, mergeLatest, resolveOrigin, saveDefaultArchive } from './lib/sync'
import { daysBetween, toDateString } from './lib/time'
import OverviewPage from './pages/OverviewPage'
import ReplayPage, { type ReplayTarget } from './pages/ReplayPage'
import LanguagePage from './pages/LanguagePage'
import MediaPage from './pages/MediaPage'
import MomentsPage from './pages/MomentsPage'
import PrintReport from './pages/PrintReport'
import RhythmPage from './pages/RhythmPage'
import StoryPage from './pages/StoryPage'
import TrendsPage from './pages/TrendsPage'
import SettingsPage from './pages/SettingsPage'
import type { ChatImportResult, ChatMessage, LanguageAnalytics, Profile, Speaker } from './types'

export type AppView = 'overview' | 'story' | 'trends' | 'rhythm' | 'language' | 'media' | 'moments' | 'replay' | 'import' | 'settings' | 'print'

const allNavItems: Array<{ id: AppView; label: string; icon: LucideIcon; group: 'analysis' | 'manage' }> = [
  { id: 'overview', label: '消息总览', icon: LayoutDashboard, group: 'analysis' },
  { id: 'story', label: '回顾故事', icon: Clapperboard, group: 'analysis' },
  { id: 'trends', label: '变化趋势', icon: LineChart, group: 'analysis' },
  { id: 'rhythm', label: '互动节奏', icon: Activity, group: 'analysis' },
  { id: 'language', label: '语言线索', icon: MessageSquareQuote, group: 'analysis' },
  { id: 'media', label: '声音与画面', icon: AudioLines, group: 'analysis' },
  { id: 'moments', label: '关键时刻', icon: Sparkles, group: 'analysis' },
  { id: 'replay', label: '聊天回放', icon: MessagesSquare, group: 'analysis' },
  { id: 'import', label: '导入聊天', icon: Upload, group: 'manage' },
  { id: 'settings', label: '设置', icon: Settings2, group: 'manage' },
]

// An offline snapshot is read-only: no importing, no settings, no browser storage.
// Evaluated on use, not at module load: an encrypted snapshot only exists after it is unlocked.
const visibleNav = () => (snapshot ? allNavItems.filter((item) => item.group === 'analysis') : allNavItems)

const viewTitles: Record<AppView, string> = {
  overview: '消息总览',
  story: '回顾故事',
  trends: '变化趋势',
  rhythm: '互动节奏',
  language: '语言线索',
  media: '声音与画面',
  moments: '关键时刻',
  replay: '聊天回放',
  import: '导入聊天',
  settings: '设置',
  print: '打印版',
}

function formatSyncTime(iso: string) {
  const date = new Date(iso)
  return Number.isNaN(date.valueOf()) ? '' : `${toDateString(date)} ${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

function viewFromHash(): AppView {
  const id = window.location.hash.replace(/^#\/?/, '').split('?')[0]
  if (id === 'print') return 'print'
  return visibleNav().some((item) => item.id === id) ? (id as AppView) : 'overview'
}

function App() {
  // Outside a snapshot the data source is decided at startup: an archive imported in this
  // browser, else this machine's default archive, else the fictional demo.
  const [booting, setBooting] = useState(!snapshot)
  const [messages, setMessages] = useState<ChatMessage[]>(() => snapshot?.messages ?? [])
  const [sourceName, setSourceName] = useState(snapshot?.sourceName ?? '')
  const [isDemo, setIsDemo] = useState(false)
  const [isDefault, setIsDefault] = useState(false)
  const defaultArchive = useRef<Snapshot | null>(null)
  const [profile, setProfile] = useState<Profile>(() => snapshot?.profile ?? loadProfile(demoProfile))
  const [view, setViewState] = useState<AppView>(viewFromHash)
  const [range, setRange] = useState<RangeOption>(snapshot ? (snapshot.defaultRange ? 'custom' : 'all') : '90')
  const [customRange, setCustomRange] = useState<RangeWindow>(snapshot?.defaultRange ?? { start: '', end: '' })
  const [replayTarget, setReplayTarget] = useState<ReplayTarget | null>(null)
  const [toast, setToast] = useState<string | null>(null)
  const [shareOpen, setShareOpen] = useState(false)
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
    setIsDemo(true)
    setIsDefault(false)
    setArchiveOrigin(undefined)
    setSyncedAt('')
    setRange('90')
  }, [])

  const showDefault = useCallback((archive: Snapshot) => {
    setMessages(archive.messages)
    setSourceName(archive.sourceName)
    setIsDemo(false)
    setIsDefault(true)
    setArchiveOrigin(undefined)
    setSyncedAt(archive.syncedAt ?? '')
    setRange(archive.defaultRange ? 'custom' : 'all')
    setCustomRange(archive.defaultRange ?? { start: '', end: '' })
    // adopt its names unless the user already chose their own in Settings
    setProfile((current) => {
      const untouched = current.myName === demoProfile.myName && current.partnerName === demoProfile.partnerName
      const anniversary = current.anniversary === demoProfile.anniversary ? archive.profile.anniversary : current.anniversary
      return untouched ? { ...archive.profile, anniversary: archive.profile.anniversary || anniversary } : { ...current, anniversary }
    })
  }, [])

  useEffect(() => {
    if (snapshot) return
    let cancelled = false
    void Promise.all([loadArchive(), loadDefaultArchive()]).then(([imported, fallback]) => {
      if (cancelled) return
      defaultArchive.current = fallback
      if (imported) {
        setMessages(sortMessages(imported.messages))
        setSourceName(imported.sourceName)
        setArchiveOrigin(imported.origin)
        setSyncedAt(imported.origin ? imported.savedAt : '')
        setRange('all')
      } else if (fallback) {
        showDefault(fallback)
      } else {
        showDemo()
      }
      setBooting(false)
    })
    return () => { cancelled = true }
  }, [showDefault, showDemo])

  useEffect(() => {
    if (!snapshot) saveProfile(profile)
  }, [profile])

  /* --------------------------------- sync --------------------------------- */

  const messagesRef = useRef(messages)
  messagesRef.current = messages

  /** Pulls the chat again from this computer's WeChat and saves what's new where the archive lives. */
  const runSync = useCallback(async (target: ArchiveOrigin, quiet: boolean) => {
    const before = messagesRef.current
    const intoDefault = isDefault
    const name = sourceName
    setSyncing(true)
    try {
      const fresh = await fetchLatest(target)
      // the user switched to another archive while WeChat was being read
      if (messagesRef.current !== before) return
      const { messages: merged, added } = mergeLatest(before, fresh)
      const changed = added > 0 || merged.length !== before.length
      const now = new Date().toISOString()
      if (intoDefault && defaultArchive.current) {
        if (changed || !defaultArchive.current.origin) await saveDefaultArchive(defaultArchive.current, merged, target)
        defaultArchive.current = { ...defaultArchive.current, messages: merged, origin: target, syncedAt: now }
      } else if (changed || !archiveOrigin) {
        await saveArchive({ messages: merged, sourceName: name, savedAt: now, origin: target })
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
  }, [archiveOrigin, isDefault, showToast, sourceName])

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
      const key = `${isDefault ? 'default' : 'imported'}:${target.username}`
      if (autoSynced.current.has(key)) return
      autoSynced.current.add(key)
      void runSyncRef.current(target, true)
    })()
    return () => { cancelled = true }
  }, [booting, isDemo, isDefault, sourceName])
  useEffect(() => setShareOpen(false), [view])

  /* ------------------------------ derived data ----------------------------- */

  const window_ = useMemo(() => resolveRange(messages, range, customRange), [messages, range, customRange])
  const filtered = useMemo(() => filterByWindow(messages, window_), [messages, window_])
  const analytics = useMemo(() => buildAnalytics(filtered, window_), [filtered, window_])
  const previous = useMemo(() => {
    if (range === 'all' || !window_) return null
    const prevWindow = previousWindow(window_, range)
    const prevMessages = filterByWindow(messages, prevWindow)
    if (!prevMessages.length || !prevWindow || prevWindow.start < messages[0].date) return null
    const activeDays = new Set(prevMessages.map((message) => message.date)).size
    return {
      total: prevMessages.length,
      activeDays,
      averagePerDay: Math.round(prevMessages.length / Math.max(1, activeDays)),
      label: rangeYear(range) ? '去年同期' : '上一段时间',
    }
  }, [messages, range, window_])
  const storyYear = rangeYear(range)
  const years = useMemo(() => archiveYears(messages), [messages])
  // word segmentation is the slowest step, so only run it when a page needs it
  const needsLanguage = view === 'language' || view === 'story' || view === 'print' || shareOpen
  // It blocks for a couple of seconds on large archives, so let the loading state paint first.
  const [languageResult, setLanguageResult] = useState<{ source: ChatMessage[]; value: LanguageAnalytics } | null>(null)
  const language = languageResult?.source === filtered ? languageResult.value : null
  useEffect(() => {
    if (!needsLanguage || languageResult?.source === filtered) return
    let cancelled = false
    let second = 0
    const first = requestAnimationFrame(() => {
      second = requestAnimationFrame(() => {
        if (!cancelled) setLanguageResult({ source: filtered, value: buildLanguage(filtered) })
      })
    })
    return () => {
      cancelled = true
      cancelAnimationFrame(first)
      cancelAnimationFrame(second)
    }
  }, [needsLanguage, filtered, languageResult])
  const media = useMemo(
    () => (view === 'media' || view === 'story' || view === 'print' ? buildMedia(filtered, analytics.spanDays) : null),
    [view, filtered, analytics.spanDays],
  )
  const milestones = useMemo(() => {
    if (view !== 'moments' && view !== 'story' && view !== 'print') return []
    return buildMilestones(messages, buildAnalytics(messages, resolveRange(messages, 'all', { start: '', end: '' })), profile)
  }, [view, messages, profile])
  // per-month changes and the time spent on each other; one cheap pass, used by several pages
  const trends = useMemo(() => buildTrends(filtered, analytics.spanDays), [filtered, analytics.spanDays])
  const companion = trends.companion
  const insights = useMemo(
    () => buildInsights(analytics, profile, previous?.total ?? null, companion, previous?.label),
    [analytics, profile, previous, companion],
  )

  const togetherDays = useMemo(() => {
    const start = profile.anniversary || messages[0]?.date
    return start ? daysBetween(start, toDateString(new Date())) + 1 : 0
  }, [profile.anniversary, messages])

  const shareData = useMemo(
    () => (language ? { analytics, language, profile, togetherDays, callSeconds: companion.callSeconds } : null),
    [analytics, language, profile, togetherDays, companion.callSeconds],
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
    setMessages(mapped)
    if (isDemo && profile.anniversary === demoProfile.anniversary) setProfile((current) => ({ ...current, anniversary: '' }))
    setSourceName(result.fileName)
    setIsDemo(false)
    setIsDefault(false)
    setArchiveOrigin(origin)
    const savedAt = new Date().toISOString()
    setSyncedAt(origin ? savedAt : '')
    setRange('all')
    setView('overview')
    void saveArchive({ messages: mapped, sourceName: result.fileName, savedAt, origin })
      .then(() => showToast(`已载入并在本地保存 ${formatNumber(mapped.length)} 条消息`))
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
      profile,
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
        const text = language ?? buildLanguage(filtered)
        return { topWords: text.topWords.slice(0, 20), phrases: text.phrases }
      })(),
      milestones: buildMilestones(messages, buildAnalytics(messages, resolveRange(messages, 'all', customRange)), profile),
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

  const handleClearData = () => {
    void clearArchive().finally(() => {
      setImportResult(null)
      setDraftText('')
      if (defaultArchive.current) {
        showDefault(defaultArchive.current)
        showToast('导入的档案已删除，已切回本机默认档案')
      } else {
        showDemo()
        showToast('本地档案已删除，已切回演示数据')
      }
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
        return <TrendsPage trends={trends} profile={profile} controls={rangeControls} onOpenReplay={openReplay} />
      case 'rhythm':
        return <RhythmPage analytics={analytics} profile={profile} controls={rangeControls} onOpenReplay={openReplay} />
      case 'language':
        return language ? (
          <LanguagePage
            analytics={analytics}
            language={language}
            profile={profile}
            controls={rangeControls}
            onSearch={(query) => openReplay({ query })}
            onOpenReplay={openReplay}
          />
        ) : <LanguageSkeleton count={filtered.length} />
      case 'media':
        return media ? <MediaPage media={media} profile={profile} controls={rangeControls} onOpenReplay={openReplay} /> : null
      case 'moments':
        return (
          <MomentsPage
            milestones={milestones}
            profile={profile}
            firstDate={messages[0]?.date ?? ''}
            totalMessages={messages.length}
            onOpenReplay={openReplay}
            onEditProfile={snapshot ? undefined : () => setView('settings')}
            lastDate={messages[messages.length - 1]?.date}
          />
        )
      case 'settings':
        return (
          <SettingsPage
            profile={profile}
            isDemo={isDemo}
            isDefault={isDefault}
            sourceName={sourceName}
            messageCount={messages.length}
            firstDate={messages[0]?.date ?? ''}
            lastDate={messages[messages.length - 1]?.date ?? ''}
            onSaveProfile={(next) => {
              setProfile(next)
              showToast('称呼和纪念日已保存')
            }}
            onExportData={handleExportData}
            onClearData={handleClearData}
            onGoImport={() => setView('import')}
          />
        )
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
            profile={profile}
            firstDate={messages[0]?.date ?? ''}
            lastDate={messages[messages.length - 1]?.date ?? ''}
            totalMessages={messages.length}
          />
        ) : null
      case 'replay':
        return <ReplayPage messages={messages} profile={profile} target={replayTarget} />
      default:
        return (
          <OverviewPage
            analytics={analytics}
            previous={previous}
            profile={profile}
            insights={insights}
            controls={rangeControls}
            togetherDays={togetherDays}
            companion={companion}
            onOpenReplay={openReplay}
            onPlayStory={() => setView('story')}
            storyLabel={storyYear ? `播放 ${storyYear} 年度回顾` : undefined}
          />
        )
    }
  }

  const exitStory = useCallback(() => setView('overview'), [setView])
  const openShare = useCallback(() => setShareOpen(true), [])

  const mainRef = useRef<HTMLElement>(null)
  const scrolled = useScrolled()
  useScrollReveal(mainRef, view !== 'print')
  usePointerGlow(view !== 'print')

  return (
    <div className={`app-shell ${view === 'print' ? 'print-mode' : ''} ${snapshot ? 'snapshot-mode' : ''}`}>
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

        <div className="couple-card">
          <div className="couple-avatars" aria-hidden="true">
            <span className="avatar-me">{profile.myName.slice(0, 1)}</span>
            <span className="avatar-partner">{profile.partnerName.slice(0, 1)}</span>
          </div>
          <div className="couple-copy">
            <strong>{profile.myName} & {profile.partnerName}</strong>
            <small>{profile.anniversary ? `在一起第 ${formatNumber(togetherDays)} 天` : `认识第 ${formatNumber(togetherDays)} 天`}</small>
          </div>
        </div>

        <nav className="sidebar-nav" aria-label="分析导航">
          <div className="nav-group-label">工作台</div>
          {visibleNav().filter((item) => item.group === 'analysis').map(({ id, label, icon: Icon }) => (
            <button key={id} className={`nav-item ${view === id ? 'active' : ''}`} type="button" aria-current={view === id ? 'page' : undefined} onClick={() => setView(id)}>
              <Icon size={17} strokeWidth={2.1} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
          {snapshot ? null : <div className="nav-group-label nav-group-spaced">管理</div>}
          {visibleNav().filter((item) => item.group === 'manage').map(({ id, label, icon: Icon }) => (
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
                title={syncing ? '正在从本机微信读取最新消息…' : `从本机微信同步最新消息${syncedAt ? `\n上次同步：${formatSyncTime(syncedAt)}` : ''}`}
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
              <span>{snapshot ? '离线快照 · 只读' : booting ? '正在打开档案' : isDemo ? '演示数据模式' : isDefault ? '本机默认档案' : '本地档案已载入'}</span>
            </div>
            {view !== 'import' && view !== 'settings' ? (
              <>
                <button className="secondary-button" type="button" onClick={() => setShareOpen(true)} disabled={!analytics.totalMessages}>
                  <ImageDown size={15} aria-hidden="true" />
                  <span className="hide-narrow">纪念卡片</span>
                </button>
                <button className="icon-button" type="button" onClick={handleExport} aria-label="导出分析报告" data-tooltip="导出分析报告 JSON">
                  <Download size={17} aria-hidden="true" />
                </button>
                {snapshot ? null : (
                  <button className="primary-button" type="button" onClick={() => setView('import')}>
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

      {view === 'story' ? (
        <StoryPage
          analytics={analytics}
          language={language}
          media={media}
          companion={companion}
          milestones={milestones}
          profile={profile}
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
