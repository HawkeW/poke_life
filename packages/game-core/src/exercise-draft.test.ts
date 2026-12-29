import { it, expect } from 'vitest'
import { ExerciseDraft } from './exercise-draft'
import type { ExerciseCompletion } from '@poke-life/contracts'
const completion: ExerciseCompletion = {
  version: 2,
  origin: { world: 'dbdeff3a-eb6c-441a-8f1d-7b811e9991ab', binding: null },
  record: {
    session: 'c56cef23-8415-44c4-9f61-4edc956d8616',
    action: 'toe-taps',
    label: '脚尖',
    day: '2026-12-29',
    duration: 26000,
  },
}
it('保存中和存储失败后配置重置不能丢弃唯一意图，重试使用相同归属', async () => {
  const draft = new ExerciseDraft()
  draft.capture(completion)
  let resets = 0
  let release!: () => void
  const gate = new Promise<void>((r) => (release = r))
  const saving = draft.save(async () => {
    await gate
    throw Error('Storage and IPC unavailable')
  })
  expect(draft.change(() => resets++)).toBe(false)
  release()
  await expect(saving).rejects.toThrow()
  expect(draft.pending).toEqual(completion)
  expect(draft.change(() => resets++)).toBe(false)
  expect(resets).toBe(0)
  let saved: ExerciseCompletion | undefined
  await draft.save(async (value) => {
    saved = value
  })
  expect(saved).toEqual(completion)
  expect(draft.change(() => resets++)).toBe(true)
  expect(resets).toBe(1)
})
