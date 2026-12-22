import type { ChatMessage, Speaker, Wish, WishCategory } from '../types'
import { messageKey } from './archive'

/**
 * The wish list: things the two of you said you'd like to do. Rules can't tell a real wish
 * from a passing remark ("想你", "想下班"), so they only *suggest*: a sentence has to name
 * something concrete to do and be about the future, and the people decide what goes on the list.
 */

export const wishCategoryLabels: Record<WishCategory, string> = {
  place: '想去的地方',
  food: '想吃想喝的',
  watch: '想看的',
  buy: '想买的',
  do: '想一起做的',
}

export interface WishSuggestion {
  /** the message it was said in (see messageKey) */
  key: string
  message: ChatMessage
  category: WishCategory
  /** what to do, shortened for a list: 去舟山, 吃粤菜 */
  text: string
  /** how many messages said it */
  count: number
  speakers: Speaker[]
  /** keys of every message that said it, so dismissing one hides them all */
  keys: string[]
  score: number
}

const FUTURE = /下次|下回|以后|改天|有空|有机会|到时候|等你|等我|等咱|周末|放假|假期|过年|明年|将来|下个月|下周|夏天|冬天|春天|秋天|总有一天|这辈子|结婚/
/** Open-ended enough to be a wish on its own; "这周末要去…" is only somebody's plan. */
const SOMEDAY = /下次|下回|以后|改天|有机会|明年|将来|夏天|冬天|春天|秋天|总有一天|这辈子/
const PROPOSAL = /要不要|要不|能不能|可不可以|好不好|好嘛|行不行/
const TOGETHER = /一起|一块|我们|咱|带你|带我|陪你|陪我|跟你|和你/
const JOINTLY = /一起|一块|带你|带我|陪你|陪我/
const LONGING = /好想|真想|特别想|超想|一直想|一直都想|早就想/
const WANT = /想(?=去|吃|喝|看|玩|逛|买|养|学|住|拍|爬|滑|坐|做)/

/** Not a wish: refused, already done, about someone else, about right now, or a question. */
const REJECT = /不想|不去|不吃|不看|不买|不要|不用|没想|别去|别买|不能去|不敢|如果不|昨天|前天|上次|上周|当时|那时|刚才|刚刚|已经|之前|以前|今天|今晚|现在|马上|待会|等下|等会|早知道|他们|她们|人家|领导|同事|老板|客户|哪里|哪儿|什么|啥|怎么|为什么|多少|几点|是不是|谁/
const DONE = /过了|完了|到了|(?:去|吃|看|玩|逛|买|喝|学)(?:了|过)(?!吧)/

const ACTIONS: Array<{ category: WishCategory; verb: string }> = [
  { category: 'food', verb: '吃|喝|尝' },
  { category: 'watch', verb: '看' },
  { category: 'buy', verb: '买' },
  { category: 'do', verb: '玩|(?<![大同放上中小])学(?!校|生|期|院)|养|拍|爬|滑|坐|做|逛|住|骑|泡|暴走' },
  { category: 'place', verb: '(?<![出回进过上下])去' },
]

/** What may not follow the verb: it would be grammar, a person or a filler, not a thing. */
const NOT_OBJECT = /^(?:你|我|他|她|它|这|那|哪|谁|了|过|着|的|得|吧|嘛|吗|呢|啊|呀|到|见|起来|看|一下|一看|一眼|一次|一趟|一个人|不|也|就|都|还|找|上班|下班|睡觉|洗澡|厕所|公司|上厕所|开会|干嘛|完|掉|下|上|里|点|饱|死|多|少|太|很|好|完|出来|出去|过来|回来|回去|回家|接|送|拿|取|东西|饭|年|一起|一会|一天|情况|来|在|再|以后|周末|带|浪费|恶心|单位|老师|学校|办公室|会议室|车站|医院|外面|别的地方|慢慢|闲|礼拜|比|玩|吃|买|开心)/
/** Where the thing ends and the sentence goes on: 去南站|方便一些. */
const OBJECT_END = /我|你|她|他|也|就|可以|方便|那个|这件|舒服|的话|的理由|的季节|的标配|好不好|能不能/
const TAIL = /(?:好不好|行不行|可不可以|要不要|怎么样|好吗|好嘛|好吧|可以吗|行吗|的话|就好了|就好|才行|吧|嘛|吗|呢|啊|呀|哦|噢|喽|啦|哈+|呜+|了|的|哇|诶|哎|呗|咯)+$/

const clean = (text: string) => text
  .replace(/\[[^\]]{1,12}\]/g, ' ')
  .replace(/\p{Extended_Pictographic}/gu, ' ')

/** The thing done in a clause: 有机会了咱一块去舟山 → 去舟山. */
function actionOf(clause: string): { category: WishCategory; text: string; object: string } | null {
  for (const { category, verb } of ACTIONS) {
    const match = clause.match(new RegExp(`(${verb})([\\u4e00-\\u9fffA-Za-z0-9]{2,14})`, 'u'))
    if (!match) continue
    const object = match[2].split(OBJECT_END)[0].replace(TAIL, '')
    if ([...object].length < 2 || NOT_OBJECT.test(object)) continue
    // 去吃火锅 is about the food; 去看海 about the sight — the inner verb was tried first
    return { category, text: `${match[1]}${object}`, object }
  }
  return null
}

function scoreOf(clause: string) {
  const future = FUTURE.test(clause)
  const together = TOGETHER.test(clause)
  if (future && together) return 4
  if (LONGING.test(clause)) return together ? 4 : 3
  if (together && WANT.test(clause)) return 3
  if (SOMEDAY.test(clause)) return 2
  if (PROPOSAL.test(clause) && JOINTLY.test(clause)) return 2
  return 0
}

/** Finds things you said you'd like to do, best first; the same thing said again is one entry. */
export function suggestWishes(messages: ChatMessage[]): WishSuggestion[] {
  const found: Array<WishSuggestion & { object: string }> = []
  messages.forEach((message) => {
    if (message.type !== 'text' || message.content.length > 80) return
    for (const clause of clean(message.content).split(/[，。！？!?,.;；、~～\s]+/)) {
      // "要不要一起看港片" is an invitation, not a refusal: judge it without the question words
      if (clause.length < 4 || REJECT.test(clause.replace(PROPOSAL, '')) || DONE.test(clause)) continue
      const score = scoreOf(clause)
      if (!score) continue
      const action = actionOf(clause)
      if (!action) continue
      const key = messageKey(message)
      const same = found.find((item) => item.category === action.category && (item.object === action.object
        || (Math.min(item.object.length, action.object.length) >= 2 && (item.object.startsWith(action.object) || action.object.startsWith(item.object)))))
      if (same) {
        if (!same.keys.includes(key)) {
          same.count += 1
          same.keys.push(key)
        }
        if (!same.speakers.includes(message.speaker)) same.speakers.push(message.speaker)
        same.score = Math.max(same.score, score)
        // the shorter wording is the thing itself
        if (action.object.length < same.object.length) Object.assign(same, { object: action.object, text: action.text })
      } else {
        found.push({ key, message, ...action, count: 1, speakers: [message.speaker], keys: [key], score })
      }
      break
    }
  })
  const weight = (item: WishSuggestion) => item.score + Math.min(3, item.count - 1) + (item.speakers.length > 1 ? 1 : 0)
  return found.sort((a, b) => weight(b) - weight(a) || b.message.ts - a.message.ts).map(({ object: _object, ...item }) => item)
}

export function newWishId() {
  return `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

/** Any message can go on the list; a recognised action gives a shorter text and a category. */
export function wishFromMessage(message: ChatMessage): Wish {
  const text = clean(message.content).replace(/\s+/g, ' ').trim()
  const action = text.split(/[，。！？!?,.;；、~～\s]+/).map(actionOf).find(Boolean)
  return {
    id: newWishId(),
    text: action?.text ?? ([...text].slice(0, 40).join('') || '一个愿望'),
    category: action?.category ?? 'do',
    createdAt: new Date().toISOString(),
    messageKey: messageKey(message),
  }
}

/** Open wishes first (newest on top), then the ones that came true, latest first. */
export function sortWishes(wishes: Wish[]) {
  return [...wishes].sort((a, b) => Number(Boolean(a.doneOn)) - Number(Boolean(b.doneOn))
    || (b.doneOn ?? '').localeCompare(a.doneOn ?? '') || b.createdAt.localeCompare(a.createdAt))
}
