import { attributes, type Snapshot } from '@poke-life/contracts'
import { exerciseHistory } from '@poke-life/game-core'

export function todayGrowth(state: Snapshot, day: string) {
  const entries = (state.grants ?? []).filter((g) => g.day === day && g.rule !== 'v0.2')
  const fields = Object.fromEntries(
    attributes.map((name) => [name, entries.reduce((sum, g) => sum + (g.xp[name] ?? 0), 0)]),
  )
  const exercise = exerciseHistory(state.tasks).find((item) => item.day === day)
  const footprint = entries.map((g) => ({
    id: `${g.seq}/${g.source}`,
    at: g.at,
    label: (g.reverses ? '更正 · ' : '') + g.label,
    xp: g.xp,
  }))
  const sessions = new Set<string>()
  for (const task of state.tasks) {
    const record = task.exercise
    if (!record || !task.done || record.day !== day || sessions.has(record.session)) continue
    sessions.add(record.session)
    if (entries.some((g) => g.source === 'exercise/' + record.session)) continue
    footprint.push({
      id: record.session,
      at: task.exerciseReward?.at ?? '',
      label: '运动 · ' + record.label,
      xp: { life: 0 },
    })
  }
  footprint.sort((a, b) => (Date.parse(b.at) || 0) - (Date.parse(a.at) || 0) || b.id.localeCompare(a.id))
  return { fields, footprint, exercise: exercise ?? { count: 0, duration: 0 } }
}

export function localTime(at: string) {
  if (!at.includes('T')) return '时间未记录'
  const date = new Date(at)
  return Number.isNaN(date.getTime())
    ? '时间未记录'
    : date.toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit', hour12: false })
}
