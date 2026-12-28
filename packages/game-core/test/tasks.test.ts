import { test, expect } from 'vitest'
import { assign, newLife, presets, startDay, summary, recordProgress, knownSkills } from '../src/index'
import { templateSchema } from '@poke-life/contracts'
test('daily tasks instantiate once per active day, corrections and discontinuation preserve history', () => {
  const s = newLife(),
    d = '2026-12-28',
    next = '2027-01-01'
  const t = assign(s, d, presets[1], true)
  recordProgress(t, d, 2)
  expect(t.done).toBeNull()
  recordProgress(t, d, 1)
  expect(t.done).toBe(d)
  recordProgress(t, d, -1)
  expect(t.done).toBeNull()
  expect(startDay(s, next)).toBe(true)
  expect(startDay(s, next)).toBe(false)
  expect(summary(s, next).visible.map((x) => x.plan?.value)).toEqual([0])
  expect(s.tasks).toHaveLength(2)
  s.tasks[1].deleted = true
  expect(startDay(s, '2027-01-02')).toBe(false)
  expect(s.library?.templates).toHaveLength(1)
})
test('an imported task resolves skills by stable ID before discovering them on first grant', () => {
  const s = newLife(),
    d = s.started
  const a = assign(s, d, presets[2])
  const b = assign(s, d, presets[2])
  expect(s.library?.skills).toHaveLength(1)
  expect(a.plan?.xp).toEqual(b.plan?.xp)
  const skills = s.library!.skills
  expect(knownSkills(skills, new Map())).toHaveLength(0)
  recordProgress(a, d, 15)
  recordProgress(a, d, 5)
  expect(a.done).toBe(d)
  expect(knownSkills(skills, new Map(Object.entries(a.plan!.xp)))[0].current).toBe(15)
})
test('untrusted templates are strict and never mutate a save on failure', () => {
  const s = newLife(),
    copy = structuredClone(s)
  for (const invalid of [
    { target: 0 },
    { target: 2 },
    { life: -10 },
    { attributes: { 战斗: 5 } },
    { done: s.started },
    {
      skills: [
        { name: 'Rust', xp: 5 },
        { name: 'rust', xp: 5 },
      ],
    },
  ]) {
    const item = { ...presets[0], ...invalid }
    expect(templateSchema.safeParse(item).success).toBe(false)
    expect(() => assign(s, s.started, item)).toThrow()
    expect(s).toEqual(copy)
  }
})

test('progress keeps minutes above the goal and two devices instantiate one daily identity', () => {
  const s = newLife()
  const task = assign(s, '2026-12-28', { ...presets[2], target: 60 })
  recordProgress(task, '2026-12-28', 40)
  recordProgress(task, '2026-12-28', 35)
  expect(task.plan?.value).toBe(75)
  expect(task.done).toBe('2026-12-28')
  recordProgress(task, '2026-12-28', -10)
  expect(task.plan?.value).toBe(65)
  expect(task.done).toBe('2026-12-28')
  const other = structuredClone(s)
  startDay(s, '2026-12-29')
  startDay(other, '2026-12-29')
  expect(s.tasks.at(-1)?.id).toBe(other.tasks.at(-1)?.id)
})
