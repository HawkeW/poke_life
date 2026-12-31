import { expect, test } from 'vitest'
import { appearanceSchema, packSchema, resolveClip } from '@poke-life/contracts'
import { officialPack, resolveAppearance, validatePackInventory, actionForMode, defaultAppearance } from './appearance'

test('all eight independent official combinations resolve without changing input', () => {
  for (const person of officialPack.people) for (const style of officialPack.styles) for (const room of officialPack.rooms) {
    const selection = { version: 1, person: person.id, style: style.id, room: room.id }
    const before = structuredClone(selection)
    expect(resolveAppearance(selection).selection).toEqual(selection)
    expect(selection).toEqual(before)
  }
})
test('invalid and missing selections use official defaults', () => {
  expect(resolveAppearance({}).selection).toEqual(defaultAppearance)
  expect(resolveAppearance({ ...defaultAppearance, person: 'missing.person' }).selection).toEqual(defaultAppearance)
  expect(appearanceSchema.safeParse({ ...defaultAppearance, script: 'bad' }).success).toBe(false)
})
test('optional actions fall back and behavior mapping is skin independent', () => {
  const sprite = { ...officialPack.sprites[0], clips: { idle: officialPack.sprites[0].clips.idle } }
  expect(resolveClip(sprite, 'sleep')).toEqual(sprite.clips.idle)
  expect(actionForMode('type')).toBe('work')
  expect(actionForMode('rest')).toBe('rest')
})
test('package inventory rejects absent resources and scripts', () => {
  const files = ['manifest.json', ...new Set([...officialPack.sprites.map(s => s.file), ...officialPack.rooms.flatMap(r => r.variants.map(v => v.file))])]
  expect(validatePackInventory(officialPack, files)).toEqual(officialPack)
  expect(() => validatePackInventory(officialPack, files.slice(1))).toThrow()
  expect(() => validatePackInventory(officialPack, [...files, '../escape.png'])).toThrow()
  expect(() => validatePackInventory(officialPack, [...files, 'script.js'])).toThrow()
  const invalid = structuredClone(officialPack)
  invalid.sprites[0].clips.idle.row = 63
  expect(packSchema.safeParse(invalid).success).toBe(false)
})
