import { test } from 'vitest'
import assert from 'node:assert/strict'
import { newLife, addTask, dateKey, progress, summary, toggleTask } from '../src/index'

test('local midnight resets water, keeps unfinished tasks and lifetime experience', () => {
  const s = newLife()
  const today = dateKey(new Date(2026, 11, 31, 23, 59))
  const tomorrow = dateKey(new Date(2027, 0, 1, 0, 1))
  assert.equal(today, '2026-12-31')
  assert.equal(tomorrow, '2027-01-01')
  addTask(s, today, '完成')
  addTask(s, today, '下次再做')
  toggleTask(s, today, s.tasks[0].id)
  s.days[today] = { cups: 8 }
  s.grants = [
    {
      source: 'task/day/sample',
      seq: 1,
      day: today,
      at: today,
      label: '达标',
      rule: 'test',
      event: 'test',
      reverses: null,
      xp: { life: 65, 健康: 40 },
    },
  ]
  const saved = structuredClone(s)
  const next = summary(saved, tomorrow)
  assert.equal(next.cups, 0)
  assert.equal(next.todayXP, 0)
  assert.equal(next.xp, 65)
  assert.deepEqual(
    next.visible.map((t) => t.title),
    ['下次再做'],
  )
  saved.days[tomorrow] = { cups: 1 }
  assert.equal(summary(saved, today).cups, 8)
})

test('task state alone cannot change the ledger', () => {
  const s = newLife(),
    d = '2026-12-27'
  addTask(s, d, '  ')
  addTask(s, d, ' 写信 ')
  assert.deepEqual(
    s.tasks.map((t) => t.title),
    ['写信'],
  )
  for (let i = 0; i < 3; i++) toggleTask(s, d, s.tasks[0].id)
  assert.equal(summary(s, d).xp, 0)
  toggleTask(s, d, s.tasks[0].id)
  assert.equal(summary(s, d).xp, 0)
})
test('levels keep overflow and do not mix attribute or initial XP into life', () => {
  assert.deepEqual(progress('life', 1900), { level: 11, current: 0, needed: 300 })
  assert.equal(progress('attribute', 1260).level, 10)
  assert.deepEqual(progress('skill', 145, 10), { level: 11, current: 5, needed: 150 })
  const s = newLife()
  const grant = {
    source: 'task/day/sample',
    seq: 1,
    day: s.started,
    at: s.started,
    label: '测试',
    rule: 'task/1',
    event: 't',
    reverses: null,
    xp: { life: 60, 工作: 45, 创造: 30 },
  }
  s.grants = [grant]
  assert.equal(summary(s, s.started).xp, 60)
  assert.equal(summary(s, s.started).todayXP, 60)
})
