import { test, expect } from 'vitest'
import { snapshotSchema, waterEventSchema } from '../src/index'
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
