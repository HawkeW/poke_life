import { expect, test, vi } from 'vitest'
import { appearanceSchema, packSchema, resolveClip } from '@poke-life/contracts'
import { officialPack, resolveAppearance, validatePackInventory, actionForMode, defaultAppearance, loadAppearance, paintPerson, type LoadedAppearance } from './appearance'
import { paintHome } from './pixelHome'

test('seat and walking anchors drive actual draw coordinates', () => {
  const calls: unknown[][] = []
  const translations: number[][] = []
  const ctx = { save() {},restore() {},scale() {},translate(x: number,y: number){translations.push([x,y])},drawImage(...args: unknown[]){calls.push(args)} } as unknown as CanvasRenderingContext2D
  const base = resolveAppearance(defaultAppearance)
  const loaded = {...base,personImage:{},roomImage:{}} as LoadedAppearance
  paintPerson(ctx,loaded,'sit',0,100,100,100)
  const before = calls.at(-1)
  paintPerson(ctx,{...loaded,sprite:{...loaded.sprite,seat:[.1,.1]}},'sit',0,100,100,100)
  expect(calls.at(-1)).not.toEqual(before)
  paintHome(ctx,loaded,'walk',0)
  const previous = translations.at(-1)
  paintHome(ctx,{...loaded,room:{...loaded.room,anchors:{...loaded.room.anchors,walk:[.1,.5]}}},'walk',0)
  expect(translations.at(-1)).not.toEqual(previous)
})

test('legacy reactions retain their own frames in every skin', () => {
  for(const sprite of officialPack.sprites) for(const mode of ['drink','wave','yay','stretch','cat'] as const){
    expect(actionForMode(mode)).toBe(mode)
    expect(resolveClip(sprite,mode).row).not.toBe(sprite.clips.idle.row)
  }
})

test('failed decoding falls back, and default failure is surfaced', async () => {
  let failAll = false
  class FakeImage {
    naturalWidth = 0
    naturalHeight = 0
    onload: (() => void) | undefined
    onerror: (() => void) | undefined
    set src(value: string) {
      queueMicrotask(() => {
        if (failAll || value.includes('a1-')) { this.onerror?.(); return }
        const sprite = officialPack.sprites.find(s => value.endsWith(s.file))
        const room = officialPack.rooms.flatMap(r => r.variants).find(r => value.endsWith(r.file))
        this.naturalWidth = sprite ? sprite.frame[0]*sprite.columns : room!.size[0]
        this.naturalHeight = sprite ? sprite.frame[1]*sprite.rows : room!.size[1]
        this.onload?.()
      })
    }
  }
  vi.stubGlobal('Image', FakeImage)
  try {
    const loaded = await loadAppearance({ ...defaultAppearance, style: 'official.a1' })
    expect(loaded.selection).toEqual(defaultAppearance)
    expect(loaded.warning).toContain('缺失或损坏')
    failAll = true
    await expect(loadAppearance(defaultAppearance)).rejects.toThrow('资源无法读取')
  } finally { vi.unstubAllGlobals() }
})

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
