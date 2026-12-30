import { expect, test } from 'vitest'
import type { Grant, Task } from '@poke-life/contracts'
import { newLife } from '@poke-life/game-core'
import {
  durationLabel,
  growthDays,
  growthWeek,
  hasGrowth,
  monthDays,
  shiftDay,
  shiftMonth,
  weekDays,
} from './growthCalendar'

function grant(event: string, day: string, xp: number, extra: Partial<Grant> = {}): Grant {
  return {
    event,
    day,
    xp: { life: xp },
    source: 'task/a',
    seq: 1,
    at: day + 'T08:00:00Z',
    label: '读书',
    rule: 'task/1',
    reverses: null,
    ...extra,
  }
}
function exercise(id: string, day: string, session = id): Task {
  return {
    id,
    title: '运动',
    created: day,
    done: day,
    exercise: { session, day, action: 'toe-taps', label: '轻点脚尖', duration: 20500 },
  }
}
test('Monday to Sunday spans months, years and leap day without UTC day shifts', () => {
  expect(weekDays('2027-01-03')).toEqual([
    '2026-12-28',
    '2026-12-29',
    '2026-12-30',
    '2026-12-31',
    '2027-01-01',
    '2027-01-02',
    '2027-01-03',
  ])
  expect(weekDays('2027-01-04')[0]).toBe('2027-01-04')
  expect(shiftDay('2028-02-28', 1)).toBe('2028-02-29')
  expect(shiftDay('2028-02-29', 1)).toBe('2028-03-01')
  expect(shiftMonth('2026-12-31', 1)).toBe('2027-01-01')
  expect(shiftMonth('2027-01-31', -1)).toBe('2026-12-01')
  // Local calendar arithmetic must also work over DST transitions.
  expect(shiftDay('2027-03-14', 1)).toBe('2027-03-15')
  expect(shiftDay('2027-11-07', 1)).toBe('2027-11-08')
  const month = monthDays('2028-02-01')
  expect(month[0]).toBe('2028-01-31')
  expect(month.at(-1)).toBe('2028-03-05')
  expect(month).toContain('2028-02-29')
  expect(monthDays('2027-02-01')).toHaveLength(28)
  expect(monthDays('2027-05-01')).toHaveLength(42)
})
test('empty data has seven zero rows and no invented activity or migration rewards', () => {
  const state = newLife()
  state.grants = [grant('legacy', '2026-12-31', 999, { rule: 'v0.2' })]
  const days = growthDays(state),
    week = growthWeek(days, '2026-12-31')
  expect(days.size).toBe(0)
  expect(week).toMatchObject({ completed: 0, cups: 0, xp: 0, count: 0, duration: 0 })
  expect(week.rows).toHaveLength(7)
  expect(week.rows.some(hasGrowth)).toBe(false)
  expect(durationLabel(59999)).toBe('0分59秒')
  expect(durationLabel(60000)).toBe('1分0秒')
  state.days['2026-12-31'] = { cups: 2 }
  const legacyDays = growthDays(state)
  expect(legacyDays.get('2026-12-31')).toMatchObject({ cups: 2, xp: 0, xpKnown: false })
  expect(growthWeek(legacyDays, '2026-12-31').partialXP).toBe(true)
})
test('read-only reports retain signed corrections, native day ownership and replay identity', () => {
  const state = newLife()
  state.days = { '2026-12-31': { cups: 10 }, '2027-01-01': { cups: 0 } }
  const original = grant('original', '2026-12-31', 15)
  state.grants = [
    original,
    { ...original, seq: 99 },
    grant('undo', '2027-01-01', -15, { reverses: 'original' }),
    grant('new', '2027-01-01', 5, { source: 'water/2027-01-01/1', at: '2026-12-31T23:30:00Z' }),
    grant('legacy', '2026-12-31', 999, { rule: 'v0.2' }),
  ]
  const task: Task = { id: 'a', title: '读书', created: '2026-12-30', done: '2026-12-31', deleted: true }
  state.tasks = [
    task,
    { ...task },
    exercise('one', '2026-12-31'),
    exercise('copy', '2026-12-31', 'one'),
    { ...exercise('interrupted', '2027-01-01'), done: null },
  ]
  const before = JSON.stringify(state)
  const days = growthDays(state),
    week = growthWeek(days, '2027-01-01')
  expect(days.get('2026-12-31')).toMatchObject({
    completed: 1,
    cups: 10,
    xp: 15,
    exercise: { count: 1, duration: 20500 },
  })
  expect(days.get('2027-01-01')).toMatchObject({ xp: -10, exercise: { count: 0 } })
  expect(days.get('2026-12-31')?.footprint).toHaveLength(2)
  expect(days.get('2026-12-31')?.footprint.find((f) => f.id === 'one')?.xp.life).toBe(0)
  expect(days.get('2027-01-01')?.footprint.some((f) => f.label.startsWith('更正'))).toBe(true)
  expect(week).toMatchObject({ completed: 1, cups: 10, xp: 5, count: 1, duration: 20500 })
  expect(JSON.stringify(state)).toBe(before)
  // Snapshot refresh after undo changes counts, while the historical ledger stays visible.
  state.tasks[0].done = null
  state.tasks[1].done = null
  state.days['2026-12-31'].cups = 9
  expect(growthWeek(growthDays(state), '2027-01-01')).toMatchObject({ completed: 0, cups: 9, xp: 5 })
})
test('adjacent weeks do not leak activity and same-source correction events are not deduplicated', () => {
  const state = newLife()
  state.grants = [
    grant('sunday', '2027-01-03', 10),
    grant('monday', '2027-01-04', -10, { reverses: 'sunday' }),
    grant('redo', '2027-01-04', 15),
  ]
  const days = growthDays(state)
  expect(growthWeek(days, '2027-01-03').xp).toBe(10)
  expect(growthWeek(days, '2027-01-04').xp).toBe(5)
  expect(days.get('2027-01-04')?.footprint).toHaveLength(2)
  expect(hasGrowth(days.get('2027-01-04'))).toBe(true)
})
