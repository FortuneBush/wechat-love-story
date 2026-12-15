import type { ChatAnalytics, Profile } from '../types'
import { gapLabel, lateNightLabel } from './analytics'
import { formatMinutes, formatNumber } from './format'
import { formatDuration } from './media'
import type { Companion } from './trends'

export interface Insight {
  id: string
  tone: 'mint' | 'coral' | 'gold' | 'lilac'
  title: string
  body: string
}

/** Turns the raw numbers into a handful of plain-language observations. */
export function buildInsights(
  analytics: ChatAnalytics,
  profile: Profile,
  previousTotal: number | null,
  companion?: Companion,
  /** what the previous window is called, e.g. 上一段时间 or 去年同期 */
  previousLabel = '上一段时间',
): Insight[] {
  const insights: Insight[] = []
  const { myName, partnerName } = profile
  if (!analytics.totalMessages) return insights

  const starters = analytics.sessionStarters
  const totalStarts = starters.me + starters.partner
  if (totalStarts >= 3) {
    const leader = starters.me >= starters.partner ? myName : partnerName
    const share = Math.round((Math.max(starters.me, starters.partner) / totalStarts) * 100)
    insights.push({
      id: 'starter',
      tone: 'mint',
      title: share <= 55 ? '主动开口几乎一样多' : `${leader} 更常先开口`,
      body: `沉默 ${gapLabel()}以上后的第一句话，${leader} 说了 ${share}%（共 ${formatNumber(totalStarts)} 次对话）。`,
    })
  }

  const { me, partner } = analytics.replyMedian
  if (me && partner) {
    const faster = me <= partner ? myName : partnerName
    const ratio = Math.max(me, partner) / Math.max(0.1, Math.min(me, partner))
    insights.push({
      id: 'reply',
      tone: 'coral',
      title: ratio < 1.25 ? '回复速度很同步' : `${faster} 回得更快`,
      body: `回复的中位时长：${myName} ${formatMinutes(me)}，${partnerName} ${formatMinutes(partner)}。`,
    })
  }

  if (companion && companion.callSeconds > 0) {
    const videoShare = Math.round((companion.videoCallSeconds / companion.callSeconds) * 100)
    insights.push({
      id: 'call',
      tone: 'lilac',
      title: `平均每周通话 ${formatDuration(companion.callSecondsPerWeek)}`,
      body: `从第一通电话算起：接通 ${formatNumber(companion.connectedCalls)} 次，一共 ${formatDuration(companion.callSeconds)}，其中视频通话占 ${videoShare}%。`,
    })
  }

  if (analytics.activeHour) {
    const busiestWeekday = [...analytics.weekday].sort((a, b) => b.total - a.total)[0]
    insights.push({
      id: 'hour',
      tone: 'gold',
      title: `${analytics.activeHourLabel} 是你们的黄金时段`,
      body: `这个小时里留下了 ${formatNumber(analytics.activeHour.total)} 条消息；一周里${busiestWeekday.label}最热闹。`,
    })
  }

  const lateNight = analytics.lateNight.me + analytics.lateNight.partner
  if (lateNight > 0) {
    insights.push({
      id: 'late',
      tone: 'lilac',
      title: '凌晨也在聊',
      body: `${lateNightLabel()}之间有 ${formatNumber(lateNight)} 条消息，其中 ${analytics.lateNight.me >= analytics.lateNight.partner ? myName : partnerName} 更常熬夜。`,
    })
  }

  if (analytics.longestStreak.days >= 3) {
    insights.push({
      id: 'streak',
      tone: 'mint',
      title: `最长连续聊了 ${analytics.longestStreak.days} 天`,
      body: analytics.activeDays / Math.max(1, analytics.spanDays) >= 0.85
        ? `这段时间有 ${analytics.activeDays} / ${analytics.spanDays} 天都在聊天，几乎没有断档。`
        : `从 ${analytics.longestStreak.start} 到 ${analytics.longestStreak.end} 每天都有对话；整段区间里 ${analytics.activeDays} / ${analytics.spanDays} 天有聊天。`,
    })
  }

  if (previousTotal) {
    const change = Math.round(((analytics.totalMessages - previousTotal) / previousTotal) * 100)
    if (Math.abs(change) >= 5) {
      insights.push({
        id: 'trend',
        tone: change > 0 ? 'coral' : 'gold',
        title: analytics.totalMessages >= previousTotal * 3
          ? `是${previousLabel}的 ${Math.round(analytics.totalMessages / previousTotal)} 倍`
          : change > 0 ? `比${previousLabel}多聊了 ${change}%` : `比${previousLabel}少了 ${Math.abs(change)}%`,
        body: change > 0 ? '最近的话变多了，关系的热度在往上走。' : '也许是一起相处的时间多了，也许只是忙，记得多问一句近况。',
      })
    }
  }

  return insights.slice(0, 6)
}
