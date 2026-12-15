import type { ChatMessage, Profile } from '../types'
import type { ArchiveOrigin } from './snapshot'

/**
 * Everything stays on this device: the archive lives in IndexedDB (it can be tens of MB),
 * the small profile in localStorage.
 */

const DB_NAME = 'visual-chat-analysis'
const STORE = 'archive'
const KEY = 'current'
const PROFILE_KEY = 'vca.profile'

export interface StoredArchive {
  messages: ChatMessage[]
  sourceName: string
  savedAt: string
  /** set when the chat was extracted from this computer's WeChat, so it can be synced */
  origin?: ArchiveOrigin
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (!('indexedDB' in window)) {
      reject(new Error('当前浏览器不支持 IndexedDB'))
      return
    }
    const request = indexedDB.open(DB_NAME, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

async function withStore<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>) {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = run(db.transaction(STORE, mode).objectStore(STORE))
      request.onsuccess = () => resolve(request.result)
      request.onerror = () => reject(request.error)
    })
  } finally {
    db.close()
  }
}

export async function loadArchive(): Promise<StoredArchive | null> {
  try {
    const value = await withStore<StoredArchive | undefined>('readonly', (store) => store.get(KEY))
    return value?.messages?.length ? value : null
  } catch {
    return null
  }
}

export async function saveArchive(archive: StoredArchive) {
  await withStore('readwrite', (store) => store.put(archive, KEY))
}

export async function clearArchive() {
  await withStore('readwrite', (store) => store.delete(KEY))
}

export function loadProfile(fallback: Profile): Profile {
  try {
    const raw = localStorage.getItem(PROFILE_KEY)
    if (!raw) return fallback
    const parsed = JSON.parse(raw) as Partial<Profile>
    return {
      myName: parsed.myName?.trim() || fallback.myName,
      partnerName: parsed.partnerName?.trim() || fallback.partnerName,
      anniversary: parsed.anniversary ?? fallback.anniversary,
    }
  } catch {
    return fallback
  }
}

export function saveProfile(profile: Profile) {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile))
  } catch {
    /* storage may be full or disabled; the profile simply won't persist */
  }
}

export function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}
