import { test, expect } from 'vitest'
import { snapshotSchema, waterEventSchema, taskSchema } from '../src/index'
test('v0.2 snapshots retain task metadata on read and re-save', () => {
  const value = {
    name: '小满',
    started: '2026-12-27',
    sound: false,
    musicVolume: 17,
    days: { '2026-12-28': { cups: 2 } },
    tasks: [{ id: '1', title: '散步', created: '2026-12-27', done: null, deleted: false, extra: '保留' }],
  }
  expect(snapshotSchema.parse(value)).toEqual(value)
  expect(snapshotSchema.safeParse({ ...value, tasks: [{ id: 1 }] }).success).toBe(false)
})
test('reject invalid events before updating a window', () => {
  expect(waterEventSchema.safeParse({ day: '2026-12-28', cups: -1, delta: -1 }).success).toBe(false)
})

test('exercise reward provenance survives snapshots and rejects unsupported metadata', () => {
  const task = {
    id: 'exercise/2393d4fc-76b4-42d0-9f83-871f162228b7',
    title: '陪练',
    created: '2026-12-29',
    done: '2026-12-29',
    exerciseLocal: true,
    exerciseReward: { version: 1, at: '2026-12-29T10:00:00Z' },
    exercise: {
      session: '2393d4fc-76b4-42d0-9f83-871f162228b7',
      action: 'toe-taps',
      label: '抬脚',
      day: '2026-12-29',
      duration: 300000,
    },
  }
  expect(taskSchema.parse(task)).toEqual(task)
  expect(
    taskSchema.safeParse({ ...task, exerciseReward: { ...task.exerciseReward, version: 2 } }).success,
  ).toBe(false)
  expect(taskSchema.safeParse({ ...task, exerciseReward: { version: 1, at: 'bad' } }).success).toBe(false)
})
