import { expect, test } from 'vitest'
import { newLife } from '@poke-life/game-core'
import { rewardFeedback } from './rewardFeedback'
import type { Grant } from '@poke-life/contracts'
test('rewards use actual nonzero settlement and independently identify attribute and life upgrades', () => {
  const before = newLife()
  const grant: Grant = {
    seq: 1,
    day: before.started,
    at: '',
    label: '任务',
    event: 'one',
    source: 'task/one',
    reverses: null,
    rule: 'task/1',
    xp: { life: 100, 健康: 80 },
  }
  const result = rewardFeedback(before, { ...before, grants: [grant] }, [grant], 'task')
  expect(result).toMatchObject({
    from: 1,
    to: 2,
    xp: { life: 100, 健康: 80 },
    upgrades: [{ key: '健康', from: 1, to: 2 }],
  })
  expect(rewardFeedback(before, before, [{ ...grant, xp: { life: 0 } }], 'exercise')).toBeUndefined()
  expect(rewardFeedback(before, before, [{ ...grant, reverses: 'prior' }], 'water')).toBeUndefined()
  expect(rewardFeedback(before, before, [], 'task')).toBeUndefined()
})
