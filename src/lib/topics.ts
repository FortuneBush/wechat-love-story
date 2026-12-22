import type { MonthTopics } from '../types'

/** Words of one month: in how many messages, by whom, on how many days. */
export interface MonthWords {
  messages: number
  words: Map<string, { count: number; mine: number; days: Set<string>; firstMessageId: string }>
}

const PER_MONTH = 8
/** Said in at least this many messages, on at least two days, and clearly more than usual. */
const MIN_COUNT = 5
const MIN_LIFT = 2.5

/** Laughter, sighs and calendar words go up and down without being about anything. */
const NOT_TOPICS = /^(?:[哈呵嘿嘻呜嗯啊哦噢额呃哎唉诶欸哇喔嘛呀啦咯哼嘤]+|[ha]+|时间|时候|办法|不行|当时|别急|啥事|好不好|事嘛|他妈|卧槽|我操|中心|更新|努力|今天|明天|昨天|后天|前天|今晚|明早|早上|上午|中午|下午|晚上|凌晨|周[一二三四五六日末]|星期.|礼拜.|这周|下周|上周|[一二三四五六七八九十百两几]+[点个月号年天次块分]|\d.*|[a-z]{1,2})$/

/**
 * What a month was about: not its most frequent words (those are the same every month) but the
 * ones said far more than in the other months. Ranked by how surprising the count is.
 */
export function monthlyTopics(months: Map<string, MonthWords>): MonthTopics[] {
  const list = [...months.entries()].sort(([a], [b]) => a.localeCompare(b))
  const total = list.reduce((sum, [, month]) => sum + month.messages, 0)
  const everywhere = new Map<string, number>()
  list.forEach(([, month]) => month.words.forEach((stat, word) => everywhere.set(word, (everywhere.get(word) ?? 0) + stat.count)))
  // with one month there is nothing to compare it to
  if (list.length < 2) return []
  return list.map(([month, { messages, words }]) => {
    const ranked = [...words.entries()].flatMap(([word, stat]) => {
      if (stat.count < MIN_COUNT || stat.days.size < 2 || NOT_TOPICS.test(word)) return []
      const others = Math.max(1, total - messages)
      const elsewhere = (everywhere.get(word) ?? 0) - stat.count
      const expected = ((elsewhere + 0.5) / others) * messages
      const lift = stat.count / Math.max(expected, 0.2)
      if (lift < MIN_LIFT) return []
      return [{ word, count: stat.count, mine: stat.mine, partner: stat.count - stat.mine, lift, firstMessageId: stat.firstMessageId, score: stat.count * Math.log(lift) }]
    }).sort((a, b) => b.score - a.score)
    // 演唱会 and 演唱 are one topic: keep whichever ranks higher
    const kept: typeof ranked = []
    for (const topic of ranked) {
      if (kept.length >= PER_MONTH) break
      if (!kept.some((other) => other.word.includes(topic.word) || topic.word.includes(other.word))) kept.push(topic)
    }
    return { month, messages, topics: kept.map(({ score: _score, ...topic }) => topic) }
  })
}
