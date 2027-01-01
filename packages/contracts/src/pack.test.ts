import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import {
  actionChain,
  actionOfClipName,
  mimeForPath,
  packSchema,
  packSupports,
  type PackManifest,
} from './pack'

const official = JSON.parse(
  readFileSync(
    new URL('../../../apps/desktop/public/packs/official/manifest.json', import.meta.url),
    'utf8',
  ),
) as PackManifest
const fixture = JSON.parse(
  readFileSync(new URL('../../../fixtures/pokepack/test-replace.manifest.json', import.meta.url), 'utf8'),
) as PackManifest

function clone<T>(value: T): T {
  return structuredClone(value)
}

test('official and fixture manifests parse through the same versioned contract', () => {
  expect(packSchema.safeParse(official).success).toBe(true)
  expect(packSchema.safeParse(fixture).success).toBe(true)
  expect(official.schemaVersion).toBe(2)
  expect(fixture.schemaVersion).toBe(2)
  // Both renderers ship payloads for every person and room in the official pack.
  expect(packSupports(official, '2d').compatible).toBe(true)
  expect(packSupports(official, '3d').compatible).toBe(true)
  for (const sprite of official.sprites) {
    expect(sprite.renderers['2d']).toBeDefined()
    expect(sprite.renderers['3d']).toBeDefined()
  }
  for (const room of official.rooms)
    for (const variant of room.variants) {
      expect(variant.renderers['2d']).toBeDefined()
      expect(variant.renderers['3d']).toBeDefined()
    }
})

test('shared semantics: stable ids, identity, actions and furniture slots', () => {
  expect(official.people.map((p) => p.id)).toEqual(['official.sunny', 'official.river'])
  // Changing art never changes the human identity.
  expect(new Set(official.people.map((p) => p.identity))).toEqual(new Set(['official.human']))
  expect(actionChain('work')).toEqual(['work', 'sit', 'idle'])
  expect(actionOfClipName('walk-Loop')).toBe('walk')
  expect(actionOfClipName('session')).toBeUndefined()
  // Furniture slots carry shared anchors plus renderer payloads instead of two rects.
  for (const room of official.rooms) {
    expect(room.furniture.length).toBeGreaterThan(2)
    for (const furniture of room.furniture) {
      expect(furniture.renderers['2d']?.rect).toHaveLength(4)
      expect(furniture.renderers['3d']?.position).toHaveLength(3)
    }
  }
  // Hotspot labels and slot mappings are declared by the pack.
  expect(official.interactions.find((i) => i.kind === 'drink')?.label).toBe('喝水')
  expect(official.interactions.find((i) => i.kind === 'drink')?.slot).toBe('official.cup')
})

test('schema rejects bad versions, duplicate ids and missing references', () => {
  const badVersion = clone(official)
  ;(badVersion as { schemaVersion: number }).schemaVersion = 1
  expect(packSchema.safeParse(badVersion).success).toBe(false)

  const reserved = clone(official)
  reserved.id = 'Bad_ID'
  expect(packSchema.safeParse(reserved).success).toBe(false)

  const duplicate = clone(official)
  duplicate.people.push(clone(duplicate.people[0]))
  expect(packSchema.safeParse(duplicate).success).toBe(false)

  const missingPerson = clone(official)
  missingPerson.sprites[0].person = 'missing.person'
  expect(packSchema.safeParse(missingPerson).success).toBe(false)

  const missingStyle = clone(official)
  missingStyle.rooms[0].variants[0].style = 'missing.style'
  expect(packSchema.safeParse(missingStyle).success).toBe(false)

  const wrongBody = clone(official)
  wrongBody.sprites[0].body = 'other.body'
  expect(packSchema.safeParse(wrongBody).success).toBe(false)

  const duplicateVariant = clone(official)
  duplicateVariant.rooms[0].variants.push(clone(duplicateVariant.rooms[0].variants[0]))
  expect(packSchema.safeParse(duplicateVariant).success).toBe(false)

  const badSlot = clone(official)
  badSlot.rooms[0].furniture[0].id = 'official.unknown'
  expect(packSchema.safeParse(badSlot).success).toBe(false)

  const badRect = clone(official)
  badRect.rooms[0].furniture[0].renderers['2d']!.rect = [0.8, 0.8, 0.5, 0.1]
  expect(packSchema.safeParse(badRect).success).toBe(false)

  const badInteraction = clone(official)
  badInteraction.interactions[0].slot = 'official.missing'
  expect(packSchema.safeParse(badInteraction).success).toBe(false)
})

test('schema rejects traversal, scripts, wrong MIME, undeclared and unreferenced files', () => {
  const traversal = clone(official)
  traversal.files[0].path = '../escape.png'
  expect(packSchema.safeParse(traversal).success).toBe(false)

  const script = clone(official)
  script.files[0].path = 'run.js'
  expect(packSchema.safeParse(script).success).toBe(false)

  const svg = clone(official)
  svg.files[0].path = 'sprite.svg'
  expect(packSchema.safeParse(svg).success).toBe(false)

  const mime = clone(official)
  mime.files[0].mime = 'image/png' === mime.files[0].mime ? 'model/gltf-binary' : 'image/png'
  expect(packSchema.safeParse(mime).success).toBe(false)
  expect(mimeForPath('a/b.png')).toBe('image/png')
  expect(mimeForPath('a/b.glb')).toBe('model/gltf-binary')
  expect(mimeForPath('a/b.js')).toBeUndefined()

  const missingFile = clone(official)
  missingFile.files = missingFile.files.slice(1)
  expect(packSchema.safeParse(missingFile).success).toBe(false)

  const unreferenced = clone(official)
  unreferenced.files.push({
    path: 'extra.png',
    sha256: 'a'.repeat(64),
    bytes: 10,
    mime: 'image/png',
  })
  expect(packSchema.safeParse(unreferenced).success).toBe(false)

  const badHash = clone(official)
  badHash.files[0].sha256 = 'nope'
  expect(packSchema.safeParse(badHash).success).toBe(false)

  const duplicate = clone(official)
  duplicate.files.push(clone(duplicate.files[0]))
  expect(packSchema.safeParse(duplicate).success).toBe(false)
})

test('schema enforces action fallback and renderer compatibility', () => {
  const noIdle = clone(fixture)
  noIdle.sprites[0].renderers['3d']!.clips = [{ name: 'walk', start: 0, end: 1, fps: 4 }]
  expect(packSchema.safeParse(noIdle).success).toBe(false)

  const unknownAction = clone(fixture)
  unknownAction.sprites[0].renderers['3d']!.clips.push({ name: 'dance', start: 0, end: 1, fps: 4 })
  expect(packSchema.safeParse(unknownAction).success).toBe(false)

  const badOrder = clone(fixture)
  badOrder.sprites[0].renderers['3d']!.clips[0].end = -1
  expect(packSchema.safeParse(badOrder).success).toBe(false)

  const unknownBuiltin = clone(official)
  unknownBuiltin.sprites[0].renderers['3d']!.builtin = 'script-v1' as never
  expect(packSchema.safeParse(unknownBuiltin).success).toBe(false)

  const bothBuiltinAndFile = clone(fixture)
  bothBuiltinAndFile.sprites[0].renderers['3d']!.builtin = 'human-v1'
  expect(packSchema.safeParse(bothBuiltinAndFile).success).toBe(false)

  const neither = clone(fixture)
  delete neither.sprites[0].renderers['3d']
  delete neither.sprites[0].renderers['2d']
  expect(packSchema.safeParse(neither).success).toBe(false)

  const clipOutOfSheet = clone(fixture)
  clipOutOfSheet.sprites[0].renderers['2d']!.clips.idle.row = 99
  expect(packSchema.safeParse(clipOutOfSheet).success).toBe(false)

  const tooManyFrames = clone(fixture)
  tooManyFrames.sprites[0].renderers['2d']!.clips.idle.frames = 8
  expect(packSchema.safeParse(tooManyFrames).success).toBe(false)
})
