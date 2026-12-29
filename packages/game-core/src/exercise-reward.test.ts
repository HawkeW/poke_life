import { expect, it } from 'vitest'
import { grantSchema } from '@poke-life/contracts'
import { exerciseReward } from './exercise-reward'

it('reads actual native corrections and ignores other sessions and water', () => {
  const base = {
    seq: 1,
    source: 'exercise/a',
    event: 'a',
    day: '2026-12-29',
    at: '',
    label: '',
    rule: 'exercise/1',
    reverses: null,
  }
  const grants = [
    { ...base, xp: { life: 15, 健康: 5 } },
    { ...base, seq: 2, xp: { life: -10, 健康: 0 } },
    { ...base, seq: 3, source: 'exercise/b', xp: { life: 5, 健康: 5 } },
    { ...base, seq: 4, rule: 'water/1', xp: { life: 5, 健康: 5 } },
  ].map((value) => grantSchema.parse(value))
  expect(exerciseReward(grants, ['a'])).toEqual({ life: 5, health: 5 })
  expect(exerciseReward(grants, ['a', 'b'])).toEqual({ life: 10, health: 10 })
  expect(exerciseReward(grants, ['old'])).toEqual({ life: 0, health: 0 })
})
