import type { ArchiveExtras, ChatMessage, MetricSettings, Profile } from '../types'
import type { ArchiveOrigin } from './snapshot'

/**
 * Everything stays on this device. Archives live in IndexedDB (they can be tens of MB):
 * the messages in one store, and the small part that changes often (names, bookmarks,
 * notes, words) in another, so saving a bookmark doesn't rewrite the whole chat.
 */

const DB_NAME = 'visual-chat-analysis'
const DB_VERSION = 2
const MESSAGES = 'messages'
const META = 'meta'
/** version 1 kept a single archive here under the key 'current' */
const LEGACY_STORE = 'archive'
const LEGACY_PROFILE_KEY = 'vca.profile'
const ACTIVE_KEY = 'vca.activeArchive'
const METRICS_KEY = 'vca.metrics'
const PERSPECTIVE_KEY = 'vca.perspective'

export const emptyExtras = (): ArchiveExtras => ({ bookmarks: [], notes: {}, dictionary: { phrases: [], firsts: [], stopwords: [] }, wishes: [], dismissedWishes: [] })

/** Fills in fields older archives and snapshots don't have. */
export function normalizeExtras(extras?: Partial<ArchiveExtras> | null): ArchiveExtras {
  const base = emptyExtras()
  return {
    bookmarks: Array.isArray(extras?.bookmarks) ? extras.bookmarks : base.bookmarks,
    notes: extras?.notes && typeof extras.notes === 'object' ? extras.notes : base.notes,
    dictionary: {
      phrases: extras?.dictionary?.phrases ?? [],
      firsts: extras?.dictionary?.firsts ?? [],
      stopwords: extras?.dictionary?.stopwords ?? [],
    },
    wishes: Array.isArray(extras?.wishes) ? extras.wishes : base.wishes,
    dismissedWishes: Array.isArray(extras?.dismissedWishes) ? extras.dismissedWishes : base.dismissedWishes,
  }
}

/** The light part of an imported archive: listed without loading any messages. */
export interface ArchiveMeta {
  id: string
  sourceName: string
  savedAt: string
  /** set when the chat was extracted from this computer's WeChat, so it can be synced */
  origin?: ArchiveOrigin
  profile: Profile
  extras: ArchiveExtras
  messageCount: number
  firstDate: string
  lastDate: string
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('当前浏览器不支持 IndexedDB'))
      return
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = (event) => {
      const db = request.result
      if (!db.objectStoreNames.contains(MESSAGES)) db.createObjectStore(MESSAGES)
      if (!db.objectStoreNames.contains(META)) db.createObjectStore(META)
      // move the single archive of version 1 over, with the names that were saved for it
      if (event.oldVersion >= 1 && db.objectStoreNames.contains(LEGACY_STORE)) {
        const transaction = request.transaction
        if (!transaction) return
        const legacy = transaction.objectStore(LEGACY_STORE).get('current')
        legacy.onsuccess = () => {
          const value = legacy.result as { messages?: ChatMessage[]; sourceName?: string; savedAt?: string; origin?: ArchiveOrigin } | undefined
          if (value?.messages?.length) {
            const id = newArchiveId()
            const messages = value.messages
            transaction.objectStore(MESSAGES).put(messages, id)
            transaction.objectStore(META).put(
              {
                id,
                sourceName: value.sourceName ?? '导入的聊天',
                savedAt: value.savedAt ?? new Date().toISOString(),
                origin: value.origin,
                profile: readLegacyProfile(),
                extras: emptyExtras(),
                messageCount: messages.length,
                firstDate: messages[0].date,
                lastDate: messages[messages.length - 1].date,
              } satisfies ArchiveMeta,
              id,
            )
            try {
              localStorage.setItem(ACTIVE_KEY, id)
            } catch {
              /* the archive just won't be preselected */
            }
          }
          db.deleteObjectStore(LEGACY_STORE)
        }
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function readLegacyProfile(): Profile {
  try {
    const parsed = JSON.parse(localStorage.getItem(LEGACY_PROFILE_KEY) ?? '{}') as Partial<Profile>
    return { myName: parsed.myName?.trim() || '我', partnerName: parsed.partnerName?.trim() || 'TA', anniversary: parsed.anniversary ?? '' }
  } catch {
    return { myName: '我', partnerName: 'TA', anniversary: '' }
  }
}

export function newArchiveId() {
  return `a-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`
}

async function run<T>(stores: string[], mode: IDBTransactionMode, work: (transaction: IDBTransaction) => IDBRequest<T> | void): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const transaction = db.transaction(stores, mode)
      let result: T
      const request = work(transaction)
      if (request) request.onsuccess = () => { result = request.result }
      transaction.oncomplete = () => resolve(result)
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
    })
  } finally {
    db.close()
  }
}

export async function listArchives(): Promise<ArchiveMeta[]> {
  try {
    const metas = await run<ArchiveMeta[]>([META], 'readonly', (transaction) => transaction.objectStore(META).getAll())
    return (metas ?? [])
      .map((meta) => ({ ...meta, extras: normalizeExtras(meta.extras) }))
      .sort((a, b) => b.savedAt.localeCompare(a.savedAt))
  } catch {
    return []
  }
}

export async function loadArchiveMessages(id: string): Promise<ChatMessage[] | null> {
  try {
    const messages = await run<ChatMessage[] | undefined>([MESSAGES], 'readonly', (transaction) => transaction.objectStore(MESSAGES).get(id))
    return messages?.length ? messages : null
  } catch {
    return null
  }
}

/** Saves the messages and their meta together. */
export async function saveArchive(meta: ArchiveMeta, messages: ChatMessage[]) {
  await run([MESSAGES, META], 'readwrite', (transaction) => {
    transaction.objectStore(MESSAGES).put(messages, meta.id)
    transaction.objectStore(META).put(meta, meta.id)
  })
}

/** Saves names, bookmarks, notes and words without touching the messages. */
export async function saveMeta(meta: ArchiveMeta) {
  await run([META], 'readwrite', (transaction) => {
    transaction.objectStore(META).put(meta, meta.id)
  })
}

export async function deleteArchive(id: string) {
  await run([MESSAGES, META], 'readwrite', (transaction) => {
    transaction.objectStore(MESSAGES).delete(id)
    transaction.objectStore(META).delete(id)
  })
}

/* ---------------------------- small preferences --------------------------- */

function readJson<T>(key: string): T | null {
  try {
    const raw = localStorage.getItem(key)
    return raw ? (JSON.parse(raw) as T) : null
  } catch {
    return null
  }
}

function writeValue(key: string, value: string | null) {
  try {
    if (value === null) localStorage.removeItem(key)
    else localStorage.setItem(key, value)
  } catch {
    /* storage may be full or disabled; the preference simply won't persist */
  }
}

/** 'default' (this machine's default archive), 'demo', or an imported archive's id. */
export function loadActiveId() {
  try {
    return localStorage.getItem(ACTIVE_KEY) ?? ''
  } catch {
    return ''
  }
}

export function saveActiveId(id: string) {
  writeValue(ACTIVE_KEY, id || null)
}

export function loadMetrics(fallback: MetricSettings): MetricSettings {
  const saved = readJson<Partial<MetricSettings>>(METRICS_KEY)
  return { ...fallback, ...(saved ?? {}) }
}

export function saveMetrics(metrics: MetricSettings) {
  writeValue(METRICS_KEY, JSON.stringify(metrics))
}

/** Whether "我" is shown as the other person (for when they open the archive). */
export function loadPerspective() {
  return readJson<boolean>(PERSPECTIVE_KEY) === true
}

export function savePerspective(swapped: boolean) {
  writeValue(PERSPECTIVE_KEY, swapped ? 'true' : null)
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
