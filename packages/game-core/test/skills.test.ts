import { expect, test } from 'vitest'
import type { Skill } from '@poke-life/contracts'
import { register, knownSkills, describeXP } from '../src/index'
test('new skills are hidden until discovered, registration preserves shared identity', () => {
  const list: Skill[] = []
  const skill = register(list, 'Rust', ['创造'])
  const xp = new Map<string, number>()
  expect(knownSkills(list, xp)).toEqual([])
  expect(register(list, ' rust ', ['工作'], 10).id).toBe(skill.id)
  xp.set('skill/' + skill.id, 145)
  expect(knownSkills(list, xp)).toMatchObject([
    { name: 'Rust', fields: ['创造', '工作'], level: 11, current: 5 },
  ])
  expect(describeXP(Object.fromEntries(xp), list)).toBe('Rust +145')
})
