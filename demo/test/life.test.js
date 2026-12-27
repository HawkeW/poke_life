import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newLife, addTask, dateKey, recordWater, summary, toggleTask } from '../src/life.js'

test('local midnight resets water, keeps unfinished tasks and lifetime experience', () => {
  const s = newLife()
  const today = dateKey(new Date(2026, 11, 31, 23, 59))
  const tomorrow = dateKey(new Date(2027, 0, 1, 0, 1))
  assert.equal(today, '2026-12-31')
  assert.equal(tomorrow, '2027-01-01')
  addTask(s, today, '完成')
  addTask(s, today, '下次再做')
  toggleTask(s, today, s.tasks[0].id)
  for (let i = 0; i < 8; i++) recordWater(s, today, 1)
  const saved = JSON.parse(JSON.stringify(s))
  const next = summary(saved, tomorrow)
  assert.equal(next.cups, 0)
  assert.equal(next.todayXP, 0)
  assert.equal(next.xp, 55)
  assert.deepEqual(
    next.visible.map((t) => t.title),
    ['下次再做'],
  )
  recordWater(saved, tomorrow, 1)
  assert.equal(summary(saved, today).cups, 8)
})

test('correcting a task or a drink never duplicates its reward', () => {
  const s = newLife(),
    d = '2026-12-27'
  addTask(s, d, '  ')
  addTask(s, d, ' 写信 ')
  assert.deepEqual(
    s.tasks.map((t) => t.title),
    ['写信'],
  )
  for (let i = 0; i < 3; i++) toggleTask(s, d, s.tasks[0].id)
  recordWater(s, d, 1)
  recordWater(s, d, -1)
  recordWater(s, d, -1)
  assert.equal(summary(s, d).xp, 15)
  toggleTask(s, d, s.tasks[0].id)
  assert.equal(summary(s, d).xp, 0)
})
