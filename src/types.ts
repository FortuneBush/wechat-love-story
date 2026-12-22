export type Speaker = 'me' | 'partner'

export type MessageType = 'text' | 'sticker' | 'image' | 'voice' | 'video' | 'call' | 'link' | 'system'

export type SourceFormat = 'wechat-text' | 'json' | 'csv' | 'unknown'

export type DiagnosticSeverity = 'info' | 'warning' | 'error'

export interface ChatMessage {
  id: string
  /** epoch milliseconds, local time */
  ts: number
  date: string
  time: string
  speaker: Speaker
  content: string
  type: MessageType
  senderName?: string
  sourceLine?: number
  rawText?: string
}

/** Who the other person is; changes some wording (在一起 / 认识, pet names). */
export type Relation = 'lover' | 'family' | 'friend'

export interface Profile {
  myName: string
  partnerName: string
  /** YYYY-MM-DD, optional */
  anniversary: string
  /** MM-DD, optional */
  myBirthday?: string
  /** MM-DD, optional */
  partnerBirthday?: string
  /** defaults to 'lover' */
  relation?: Relation
}

/** Words that belong to this pair: extra sweet-talk phrases, "first time" triggers and ignored words. */
export interface Dictionary {
  /** one entry per line in the settings: `label` or `label = word1 / word2` */
  phrases: string[]
  /** words whose first appearance becomes a milestone */
  firsts: string[]
  /** extra words left out of the frequent-word lists */
  stopwords: string[]
}

export type WishCategory = 'place' | 'food' | 'watch' | 'buy' | 'do'

/** Something the two of you want to do together. */
export interface Wish {
  id: string
  text: string
  category: WishCategory
  /** ISO time it was put on the list */
  createdAt: string
  /** YYYY-MM-DD it came true */
  doneOn?: string
  /** who put it on the list / ticked it off; missing on the oldest ones, which are "me" */
  by?: Speaker
  doneBy?: Speaker
  /** the message it came from (see messageKey) */
  messageKey?: string
}

/** Something one of them wrote about a message or a day, for the other to find. */
export interface ArchiveComment {
  id: string
  /** a message key (see messageKey), or `day:YYYY-MM-DD` */
  on: string
  text: string
  by: Speaker
  /** ISO time */
  at: string
}

/** What the people add to an archive themselves; travels with it into snapshots. */
export interface ArchiveExtras {
  /** message keys (see messageKey) */
  bookmarks: string[]
  /** YYYY-MM-DD → a note about that day */
  notes: Record<string, string>
  /** who last wrote each note; missing on the oldest ones */
  noteBy: Record<string, Speaker>
  comments: ArchiveComment[]
  dictionary: Dictionary
  wishes: Wish[]
  /** keys of messages that were suggested as wishes and turned down */
  dismissedWishes: string[]
}

/** How some numbers are counted; a preference of this browser. */
export interface MetricSettings {
  /** messages before this hour count towards the previous day (0 = midnight) */
  dayStartHour: number
  /** a message after this much silence opens a new conversation */
  sessionGapMinutes: number
  /** "late night" runs from midnight up to this hour */
  lateNightEndHour: number
}

export interface SourceParticipant {
  name: string
  messageCount: number
  firstSeen: string
  lastSeen: string
  suggestedRole: Speaker | 'unknown'
}

export interface ParseDiagnostic {
  severity: DiagnosticSeverity
  message: string
  line?: number
  detail?: string
}

export interface SourceRecord extends ChatMessage {
  rawSender: string
  timestamp: string
}

export interface ChatImportResult {
  fileName: string
  format: SourceFormat
  rawText: string
  totalLines: number
  detectedRows: number
  skippedRows: number
  messages: SourceRecord[]
  participants: SourceParticipant[]
  diagnostics: ParseDiagnostic[]
  status: 'ready' | 'warning' | 'error'
}

export interface PerSpeaker<T> {
  me: T
  partner: T
}

export interface TrendPoint {
  key: string
  label: string
  mine: number
  partner: number
  total: number
}

export interface DailyStat extends TrendPoint {
  date: string
}

export interface HourlyStat {
  hour: number
  label: string
  total: number
  mine: number
  partner: number
}

export interface KeywordStat {
  word: string
  count: number
  mine: number
  partner: number
}

export interface PhraseStat {
  label: string
  mine: number
  partner: number
  firstDate: string
  firstMessageId: string
}

export interface ReplyBucket {
  label: string
  mine: number
  partner: number
}

export interface SessionInfo {
  startId: string
  startTs: number
  endTs: number
  count: number
  starter: Speaker
  ender: Speaker
}

export type MilestoneKind =
  | 'first'
  | 'count'
  | 'anniversary'
  | 'peak'
  | 'streak'
  | 'silence'
  | 'session'
  | 'latenight'
  | 'phrase'
  | 'call'
  | 'bookmark'
  | 'note'
  | 'wish'

export interface Milestone {
  id: string
  kind: MilestoneKind
  date: string
  title: string
  detail: string
  quote?: string
  speaker?: Speaker
  messageId?: string
}

export interface ChatAnalytics {
  totalMessages: number
  mine: number
  partner: number
  mineRatio: number
  partnerRatio: number
  activeDays: number
  spanDays: number
  averagePerDay: number
  rangeStart: string
  rangeEnd: string
  daily: DailyStat[]
  hourly: HourlyStat[]
  weekHour: number[][]
  weekday: Array<{ label: string; mine: number; partner: number; total: number }>
  peakDay: DailyStat | null
  activeHour: HourlyStat | null
  activeHourLabel: string
  longestStreak: { days: number; start: string; end: string }
  longestSilence: { days: number; start: string; end: string }
  lateNight: PerSpeaker<number>
  replyMedian: PerSpeaker<number>
  replyBuckets: ReplyBucket[]
  sessions: number
  sessionStarters: PerSpeaker<number>
  sessionEnders: PerSpeaker<number>
  longestSession: SessionInfo | null
  avgLength: PerSpeaker<number>
  chars: PerSpeaker<number>
  types: Record<MessageType, PerSpeaker<number>>
  recentMessages: ChatMessage[]
}

export interface MonthTopics {
  /** YYYY-MM */
  month: string
  messages: number
  topics: Array<{ word: string; count: number; mine: number; partner: number; /** times its usual rate */ lift: number; firstMessageId: string }>
}

export interface LanguageAnalytics {
  topWords: KeywordStat[]
  myWords: KeywordStat[]
  partnerWords: KeywordStat[]
  phrases: PhraseStat[]
  emojis: KeywordStat[]
  longest: PerSpeaker<ChatMessage | null>
  /** what each month was about, oldest first */
  months: MonthTopics[]
}
