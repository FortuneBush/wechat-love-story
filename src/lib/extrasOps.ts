import type { ArchiveComment, ArchiveExtras, Dictionary, Speaker, Wish, WishCategory } from '../types'

/**
 * Changes to what the people add to an archive (bookmarks, notes, wishes, words), as small
 * operations. Both of them can have the archive open and change it at the same time, so a page
 * never sends its whole copy back: it sends what it changed, and the server applies that to the
 * newest file. The page applies the same operations to its own copy, so both use this module.
 *
 * No browser APIs here: the servers import it too.
 */

export type ExtrasOp =
  | { op: 'wish.add'; wish: Wish }
  | { op: 'wish.edit'; id: string; change: { text?: string; category?: WishCategory; doneOn?: string | null } }
  | { op: 'wish.remove'; id: string }
  | { op: 'wish.dismiss'; keys: string[] }
  | { op: 'bookmark'; key: string; on: boolean }
  /** `was` is the note the writer saw, to notice that the other one changed it meanwhile */
  | { op: 'note'; date: string; text: string; was: string }
  | { op: 'comment.add'; comment: ArchiveComment }
  | { op: 'comment.remove'; id: string }
  | { op: 'dictionary'; dictionary: Dictionary }

export const emptyExtras = (): ArchiveExtras => ({ bookmarks: [], notes: {}, noteBy: {}, comments: [], dictionary: { phrases: [], firsts: [], stopwords: [] }, wishes: [], dismissedWishes: [] })

/** Fills in fields older archives and snapshots don't have. */
export function normalizeExtras(extras?: Partial<ArchiveExtras> | null): ArchiveExtras {
  const base = emptyExtras()
  return {
    bookmarks: Array.isArray(extras?.bookmarks) ? extras.bookmarks : base.bookmarks,
    notes: extras?.notes && typeof extras.notes === 'object' ? extras.notes : base.notes,
    noteBy: extras?.noteBy && typeof extras.noteBy === 'object' ? extras.noteBy : base.noteBy,
    comments: Array.isArray(extras?.comments) ? extras.comments : base.comments,
    dictionary: {
      phrases: extras?.dictionary?.phrases ?? [],
      firsts: extras?.dictionary?.firsts ?? [],
      stopwords: extras?.dictionary?.stopwords ?? [],
    },
    wishes: Array.isArray(extras?.wishes) ? extras.wishes : base.wishes,
    dismissedWishes: Array.isArray(extras?.dismissedWishes) ? extras.dismissedWishes : base.dismissedWishes,
  }
}

const union = (list: string[], more: string[]) => [...new Set([...list, ...more])]

/** The person the archive belongs to can remove anything; the other one, what they added. */
export function mayRemoveWish(wish: Wish, by: Speaker) {
  return by === 'me' || wish.by === 'partner'
}

function applyOne(extras: ArchiveExtras, change: ExtrasOp, by: Speaker): ArchiveExtras {
  switch (change.op) {
    case 'wish.add':
      // sent twice after a lost reply, or both picked the same message
      if (extras.wishes.some((wish) => wish.id === change.wish.id || (wish.messageKey && wish.messageKey === change.wish.messageKey))) return extras
      return { ...extras, wishes: [...extras.wishes, { ...change.wish, by }] }
    case 'wish.edit':
      return {
        ...extras,
        wishes: extras.wishes.map((wish) => {
          if (wish.id !== change.id) return wish
          const { doneOn, ...rest } = change.change
          const next: Wish = { ...wish, ...rest }
          if (doneOn === null) {
            delete next.doneOn
            delete next.doneBy
          } else if (doneOn) {
            next.doneOn = doneOn
            next.doneBy = wish.doneBy ?? by
          }
          return next
        }),
      }
    case 'wish.remove': {
      const wish = extras.wishes.find((item) => item.id === change.id)
      if (!wish || !mayRemoveWish(wish, by)) return extras
      return {
        ...extras,
        wishes: extras.wishes.filter((item) => item !== wish),
        // a deleted wish shouldn't come straight back as a suggestion
        dismissedWishes: wish.messageKey ? union(extras.dismissedWishes, [wish.messageKey]) : extras.dismissedWishes,
      }
    }
    case 'wish.dismiss':
      return { ...extras, dismissedWishes: union(extras.dismissedWishes, change.keys) }
    case 'bookmark':
      return { ...extras, bookmarks: change.on ? union(extras.bookmarks, [change.key]) : extras.bookmarks.filter((key) => key !== change.key) }
    case 'note': {
      const current = extras.notes[change.date] ?? ''
      if (current === change.text) return extras
      const notes = { ...extras.notes }
      // the other one wrote something since: keep both rather than lose theirs
      const text = current && current !== change.was ? (change.text ? `${current}\n${change.text}` : current) : change.text
      const noteBy = { ...extras.noteBy }
      if (text) {
        notes[change.date] = text
        noteBy[change.date] = by
      } else {
        delete notes[change.date]
        delete noteBy[change.date]
      }
      return { ...extras, notes, noteBy }
    }
    case 'comment.add':
      if (extras.comments.some((comment) => comment.id === change.comment.id)) return extras
      return { ...extras, comments: [...extras.comments, { ...change.comment, by }] }
    case 'comment.remove':
      // everyone only takes back their own words
      return { ...extras, comments: extras.comments.filter((comment) => comment.id !== change.id || comment.by !== by) }
    case 'dictionary':
      return { ...extras, dictionary: change.dictionary }
  }
}

export function applyExtrasOps(extras: ArchiveExtras, ops: ExtrasOp[], by: Speaker): ArchiveExtras {
  return ops.reduce((current, change) => applyOne(current, change, by), extras)
}

/* --------------------------- checking what came in -------------------------- */

/** A change that was refused; its message can be shown to the person. */
export class ChangeError extends Error {}

const CATEGORIES: WishCategory[] = ['place', 'food', 'watch', 'buy', 'do']
const MAX_OPS = 50
const LIMITS = { wishes: 1000, bookmarks: 5000, notes: 5000, comments: 5000 }

type Raw = Record<string, unknown>
const isObject = (value: unknown): value is Raw => typeof value === 'object' && value !== null && !Array.isArray(value)

function text(value: unknown, max: number, what: string) {
  if (typeof value !== 'string') throw new ChangeError(`${what}不对`)
  // no control characters except line breaks
  const clean = value.replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '').trim()
  if (clean.length > max) throw new ChangeError(`${what}太长了`)
  return clean
}

function filled(value: unknown, max: number, what: string) {
  const clean = text(value, max, what)
  if (!clean) throw new ChangeError(`${what}不能是空的`)
  return clean
}

/** Message keys are compared exactly, so they are checked but not trimmed. */
function messageKeyOf(value: unknown) {
  if (typeof value !== 'string' || !/^\d{1,16}\|/.test(value) || value.length > 80) throw new ChangeError('消息标识不对')
  return value
}

function day(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || Number.isNaN(Date.parse(value))) throw new ChangeError('日期不对')
  return value
}

function commentId(value: unknown) {
  if (typeof value !== 'string' || !/^c-[a-z0-9-]{3,40}$/.test(value)) throw new ChangeError('留言标识不对')
  return value
}

/** What a comment hangs on: a day, or a message. */
function commentTarget(value: unknown) {
  return typeof value === 'string' && value.startsWith('day:') ? `day:${day(value.slice(4))}` : messageKeyOf(value)
}

function wishId(value: unknown) {
  if (typeof value !== 'string' || !/^w-[a-z0-9-]{3,40}$/.test(value)) throw new ChangeError('愿望标识不对')
  return value
}

function categoryOf(value: unknown) {
  if (!CATEGORIES.includes(value as WishCategory)) throw new ChangeError('分类不对')
  return value as WishCategory
}

function words(value: unknown) {
  if (!Array.isArray(value) || value.length > 500) throw new ChangeError('词典不对')
  return value.map((word) => text(word, 200, '词条')).filter(Boolean)
}

/**
 * Rebuilds operations from untrusted JSON, field by field: whatever isn't expected is dropped,
 * whatever is malformed is refused. `by` limits what the person looking in from outside may do.
 */
export function parseExtrasOps(value: unknown, by: Speaker): ExtrasOp[] {
  if (!Array.isArray(value) || !value.length || value.length > MAX_OPS) throw new ChangeError('没有要保存的内容')
  return value.map((raw): ExtrasOp => {
    if (!isObject(raw)) throw new ChangeError('没有要保存的内容')
    switch (raw.op) {
      case 'wish.add': {
        if (!isObject(raw.wish)) throw new ChangeError('愿望不对')
        const { wish } = raw
        return {
          op: 'wish.add',
          wish: {
            id: wishId(wish.id),
            text: filled(wish.text, 60, '愿望'),
            category: categoryOf(wish.category),
            createdAt: new Date().toISOString(),
            ...(wish.messageKey === undefined ? {} : { messageKey: messageKeyOf(wish.messageKey) }),
          },
        }
      }
      case 'wish.edit': {
        if (!isObject(raw.change)) throw new ChangeError('愿望不对')
        const { change } = raw
        return {
          op: 'wish.edit',
          id: wishId(raw.id),
          change: {
            ...(change.text === undefined ? {} : { text: filled(change.text, 60, '愿望') }),
            ...(change.category === undefined ? {} : { category: categoryOf(change.category) }),
            ...(change.doneOn === undefined ? {} : { doneOn: change.doneOn === null ? null : day(change.doneOn) }),
          },
        }
      }
      case 'wish.remove':
        return { op: 'wish.remove', id: wishId(raw.id) }
      case 'bookmark':
        return { op: 'bookmark', key: messageKeyOf(raw.key), on: raw.on === true }
      case 'note':
        return { op: 'note', date: day(raw.date), text: text(raw.text, 500, '备注'), was: typeof raw.was === 'string' ? raw.was : '' }
      case 'comment.add':
        if (!isObject(raw.comment)) throw new ChangeError('留言不对')
        return { op: 'comment.add', comment: { id: commentId(raw.comment.id), on: commentTarget(raw.comment.on), text: filled(raw.comment.text, 300, '留言'), by, at: new Date().toISOString() } }
      case 'comment.remove':
        return { op: 'comment.remove', id: commentId(raw.id) }
      case 'wish.dismiss':
        if (by !== 'me' || !Array.isArray(raw.keys) || raw.keys.length > 200) break
        return { op: 'wish.dismiss', keys: raw.keys.map(messageKeyOf) }
      case 'dictionary':
        if (by !== 'me' || !isObject(raw.dictionary)) break
        return { op: 'dictionary', dictionary: { phrases: words(raw.dictionary.phrases), firsts: words(raw.dictionary.firsts), stopwords: words(raw.dictionary.stopwords) } }
    }
    throw new ChangeError('这里不能做这项修改')
  })
}

/** Keeps the file from growing without end, whoever is writing. */
export function checkExtrasSize(extras: ArchiveExtras) {
  if (extras.wishes.length > LIMITS.wishes) throw new ChangeError('愿望太多了，先清理一些吧')
  if (extras.bookmarks.length > LIMITS.bookmarks) throw new ChangeError('收藏太多了，先清理一些吧')
  if (extras.comments.length > LIMITS.comments) throw new ChangeError('留言太多了')
  if (Object.keys(extras.notes).length > LIMITS.notes) throw new ChangeError('备注太多了')
  if (Object.values(extras.notes).some((note) => note.length > 4000)) throw new ChangeError('这一天的备注太长了')
}
