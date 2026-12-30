import type { Grant, Snapshot, Task } from '@poke-life/contracts'
import { dateKey } from '@poke-life/game-core'
import { todayGrowth } from './todayGrowth'

// Calendar arithmetic uses local noon, not UTC parsing or fixed 24-hour offsets.
function calendarDate(day: string) {
  const [year, month, date] = day.split('-').map(Number)
  return new Date(year, month - 1, date, 12)
}
export function shiftDay(day: string, amount: number) {
  const date = calendarDate(day)
  date.setDate(date.getDate() + amount)
  return dateKey(date)
}
export function shiftMonth(day: string, amount: number) {
  const date = calendarDate(day)
  date.setDate(1)
  date.setMonth(date.getMonth() + amount)
  return dateKey(date)
}
export function weekDays(day: string) {
  const monday = shiftDay(day, -((calendarDate(day).getDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, i) => shiftDay(monday, i))
}
export function monthDays(day: string) {
  const first = day.slice(0, 7) + '-01'
  const start = weekDays(first)[0]
  const end = shiftDay(shiftMonth(first, 1), -1)
  const count = Math.ceil((((calendarDate(first).getDay() + 6) % 7) + Number(end.slice(8))) / 7) * 7
  return Array.from({ length: count }, (_, i) => shiftDay(start, i))
}

export function growthDays(state: Snapshot) {
  // Native event identity survives replay; source alone would erase corrections.
  const grants = [...new Map((state.grants ?? []).map((g) => [g.event, g])).values()]
  const tasks = [...new Map(state.tasks.map((t) => [t.id, t])).values()]
  const groups = new Map<string, { grants: Grant[]; tasks: Task[] }>()
  function group(day: string) {
    let result = groups.get(day)
    if (!result) {
      result = { grants: [], tasks: [] }
      groups.set(day, result)
    }
    return result
  }
  for (const day of Object.keys(state.days)) group(day)
  for (const g of grants) if (g.rule !== 'v0.2') group(g.day).grants.push(g)
  for (const t of tasks) {
    if (t.done) group(t.exercise?.day ?? t.done).tasks.push(t)
  }
  return new Map(
    [...groups].map(([day, records]) => {
      const detail = todayGrowth({ ...state, ...records }, day)
      const completed = records.tasks.filter((t) => !t.exercise).length
      const cups = state.days[day]?.cups ?? 0
      const xp = records.grants.reduce((sum, g) => sum + (g.xp.life ?? 0), 0)
      const xpKnown = !!(records.grants.length || (!completed && !cups))
      return [day, { day, completed, cups, xp, xpKnown, ...detail }]
    }),
  )
}
export function emptyGrowthDay(day: string) {
  return {
    day,
    completed: 0,
    cups: 0,
    xp: 0,
    xpKnown: true,
    fields: {},
    footprint: [],
    exercise: { count: 0, duration: 0 },
  }
}
export function growthWeek(days: ReturnType<typeof growthDays>, day: string) {
  const rows = weekDays(day).map((key) => days.get(key) ?? emptyGrowthDay(key))
  return {
    rows,
    completed: rows.reduce((sum, row) => sum + row.completed, 0),
    cups: rows.reduce((sum, row) => sum + row.cups, 0),
    xp: rows.reduce((sum, row) => sum + row.xp, 0),
    partialXP: rows.some((row) => !row.xpKnown),
    count: rows.reduce((sum, row) => sum + row.exercise.count, 0),
    duration: rows.reduce((sum, row) => sum + row.exercise.duration, 0),
  }
}
export function hasGrowth(
  day:
    | { completed: number; cups: number; exercise: { count: number }; footprint: readonly unknown[] }
    | undefined,
) {
  return !!day && !!(day.completed || day.cups || day.exercise.count || day.footprint.length)
}
export function durationLabel(ms: number) {
  const seconds = Math.floor(ms / 1000)
  return `${Math.floor(seconds / 60)}分${seconds % 60}秒`
}
