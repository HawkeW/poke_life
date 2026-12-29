import { expect, test } from 'vitest'
import { newLife } from '@poke-life/game-core'
import { todayGrowth, localTime } from './todayGrowth'
test('today uses signed ledger deltas, retains corrections and resets across midnight', () => {
  const state = newLife(),
    day = '2026-12-30'
  state.grants = [
    {
      seq: 1,
      source: 'task/a',
      event: 'a',
      rule: 'task/1',
      day,
      at: day + 'T01:00:00Z',
      label: '读书',
      reverses: null,
      xp: { life: 15, 学识: 10 },
    },
    {
      seq: 2,
      source: 'task/a',
      event: 'b',
      rule: 'task/1',
      day,
      at: day + 'T02:00:00Z',
      label: '读书',
      reverses: 'a',
      xp: { life: -15, 学识: -10 },
    },
    {
      seq: 3,
      source: 'migration',
      event: 'c',
      rule: 'v0.2',
      day,
      at: day,
      label: '旧存档',
      reverses: null,
      xp: { life: 999, 学识: 999 },
    },
  ]
  const today = todayGrowth(state, day)
  expect(today.fields.学识).toBe(0)
  expect(today.footprint.map((g) => g.label)).toEqual(['更正 · 读书', '读书'])
  expect(todayGrowth(state, '2026-12-31').footprint).toEqual([])
  expect(todayGrowth(state, '2026-12-31').exercise.count).toBe(0)
  expect(localTime('')).toBe('时间未记录')
  expect(localTime(day)).toBe('时间未记录')
  state.grants[0].at = day + 'T10:00:00+08:00'
  state.grants[1].at = day + 'T01:00:00Z'
  expect(todayGrowth(state, day).footprint[0].label).toBe('读书')
})
test('zero reward exercises remain visible and duplicate sessions count once', () => {
  const state = newLife(),
    day = '2026-12-30'
  const task = {
    id: 'one',
    title: '练习',
    created: day,
    done: day,
    exercise: { session: crypto.randomUUID(), day, action: 'toe-taps', label: '轻点脚尖', duration: 20000 },
  }
  state.tasks = [task, { ...task, id: 'duplicate' }]
  const today = todayGrowth(state, day)
  expect(today.exercise).toMatchObject({ count: 1, duration: 20000 })
  expect(today.footprint).toHaveLength(1)
  expect(today.footprint[0].xp.life).toBe(0)
})
