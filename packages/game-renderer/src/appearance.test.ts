import { expect, test, vi } from 'vitest'
import {
  appearanceSchema,
  packSchema,
  migrateAppearance,
  defaultAppearance,
  actionChain,
} from '@poke-life/contracts'
import {
  officialPack,
  resolveAppearance,
  actionForMode,
  loadAppearance,
  loadPreview,
  paintPerson,
  buildRegistry,
  clip2dFor,
  type LoadedAppearance,
} from './appearance'
import { paintHome } from './pixelHome'
import { playAction, type PersonModel } from './model'

const two = (sprite: (typeof officialPack.sprites)[number]) => sprite.renderers['2d']!

test('seat and walking anchors drive actual draw coordinates', () => {
  const calls: unknown[][] = []
  const translations: number[][] = []
  const ctx = {
    save() {},
    restore() {},
    scale() {},
    translate(x: number, y: number) {
      translations.push([x, y])
    },
    drawImage(...args: unknown[]) {
      calls.push(args)
    },
  } as unknown as CanvasRenderingContext2D
  const base = resolveAppearance(defaultAppearance)
  const loaded = { ...base, personImage: {}, roomImage: {} } as unknown as LoadedAppearance
  paintPerson(ctx, loaded, 'sit', 0, 100, 100, 100)
  const before = calls.at(-1)
  paintPerson(
    ctx,
    {
      ...loaded,
      sprite: { ...loaded.sprite, renderers: { '2d': { ...two(loaded.sprite), seat: [0.1, 0.1] } } },
    } as LoadedAppearance,
    'sit',
    0,
    100,
    100,
    100,
  )
  expect(calls.at(-1)).not.toEqual(before)
  paintHome(ctx, loaded, 'walk', 0)
  const previous = translations.at(-1)
  paintHome(
    ctx,
    {
      ...loaded,
      room: { ...loaded.room, anchors: { ...loaded.room.anchors, walk: [0.1, 0.5] } },
    } as LoadedAppearance,
    'walk',
    0,
  )
  expect(translations.at(-1)).not.toEqual(previous)
})

test('petting follows the cat slot and mirrors beside a left-hand cat', () => {
  const translate = vi.fn()
  const scale = vi.fn()
  const ctx = {
    save() {},
    restore() {},
    translate,
    scale,
    drawImage() {},
  } as unknown as CanvasRenderingContext2D
  const loaded = structuredClone(resolveAppearance(defaultAppearance)) as LoadedAppearance
  const cat = loaded.room.furniture.find((f) => f.kind === 'cat')!
  paintHome(ctx, loaded, 'cat', 0)
  expect(translate).toHaveBeenLastCalledWith(cat.anchor[0] * 480 - 46, cat.anchor[1] * 270 + 8)
  cat.anchor = [0.2, 0.8]
  paintHome(ctx, loaded, 'cat', 0)
  expect(translate).toHaveBeenLastCalledWith(142, 224)
  expect(scale).toHaveBeenCalledWith(-1, 1)
})

test('legacy reactions retain their own frames in every skin', () => {
  for (const sprite of officialPack.sprites)
    for (const mode of ['drink', 'wave', 'yay', 'stretch', 'cat'] as const) {
      expect(actionForMode(mode)).toBe(mode)
      const clip = clip2dFor(sprite, mode)!
      expect(clip.row).not.toBe(two(sprite).clips.idle.row)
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
        if (failAll || value.includes('a1-')) {
          this.onerror?.()
          return
        }
        const sprite = officialPack.sprites.find((s) => value.endsWith(two(s).file))
        const room = officialPack.rooms
          .flatMap((r) => r.variants)
          .find(
            (r) =>
              value.endsWith(r.renderers['2d']!.file) ||
              (r.renderers['2d']!.layers ?? []).some((l) => value.endsWith(l.file)),
          )
        this.naturalWidth = sprite
          ? two(sprite).frame[0] * two(sprite).columns
          : room!.renderers['2d']!.size[0]
        this.naturalHeight = sprite
          ? two(sprite).frame[1] * two(sprite).rows
          : room!.renderers['2d']!.size[1]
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
    await expect(loadAppearance(defaultAppearance)).rejects.toThrow()
  } finally {
    vi.unstubAllGlobals()
  }
})

test('all eight independent official combinations resolve without changing input', () => {
  for (const person of officialPack.people)
    for (const style of officialPack.styles)
      for (const room of officialPack.rooms) {
        const selection = { version: 2, renderer: '2d', person: person.id, style: style.id, room: room.id }
        const before = structuredClone(selection)
        expect(resolveAppearance(selection).selection).toEqual(selection)
        expect(selection).toEqual(before)
      }
})

test('invalid and missing selections use official defaults', () => {
  expect(resolveAppearance({}).selection).toEqual(defaultAppearance)
  expect(resolveAppearance({ ...defaultAppearance, person: 'missing.person' }).selection).toEqual(
    defaultAppearance,
  )
  expect(appearanceSchema.safeParse({ ...defaultAppearance, script: 'bad' }).success).toBe(false)
})

test('a version 1 preference migrates to the 3D renderer and keeps its art', () => {
  const migrated = migrateAppearance({
    version: 1,
    person: 'official.river',
    style: 'official.a1',
    room: 'official.moon',
  })
  expect(migrated).toEqual({
    version: 2,
    renderer: '3d',
    person: 'official.river',
    style: 'official.a1',
    room: 'official.moon',
  })
  expect(migrateAppearance({ version: 9 }).renderer).toBe('3d')
})

test('optional actions fall back and behavior mapping is skin independent', () => {
  expect(actionForMode('type')).toBe('work')
  expect(actionForMode('rest')).toBe('rest')
  expect(actionChain('sleep')).toEqual(['sleep', 'rest', 'sit', 'idle'])
  expect(actionChain('cat')).toEqual(['cat', 'idle'])
})

test('the pack schema refuses traversal, scripts and undeclared files', () => {
  const manifest = structuredClone(officialPack)
  expect(packSchema.safeParse(manifest).success).toBe(true)
  const traversal = structuredClone(manifest)
  traversal.files[0].path = '../escape.png'
  expect(packSchema.safeParse(traversal).success).toBe(false)
  const script = structuredClone(manifest)
  script.files[0].path = 'run.js'
  expect(packSchema.safeParse(script).success).toBe(false)
  const missing = structuredClone(manifest)
  missing.files = missing.files.slice(1)
  expect(packSchema.safeParse(missing).success).toBe(false)
  const badHash = structuredClone(manifest)
  badHash.files[0].sha256 = 'nope'
  expect(packSchema.safeParse(badHash).success).toBe(false)
})

test('an invalid installed pack is skipped and the built-in pack still draws', () => {
  const registry = buildRegistry([
    { id: 'broken.pack', manifest: { schemaVersion: 2, id: 'broken.pack' }, kind: 'installed' },
    { id: 'official.home', manifest: officialPack, kind: 'builtin' },
  ])
  expect(registry.packs.map((p) => p.id)).toEqual(['official.home'])
  const resolved = registry.resolve(
    { version: 2, renderer: '2d', person: 'official.sunny', style: 'official.a1', room: 'official.sunset' },
    '2d',
  )
  expect(resolved.pack.id).toBe('official.home')
  expect(resolved.warning).toBe('')
})

test('an installed pack replaces the official art and a removal falls back', () => {
  const manifest = structuredClone(officialPack)
  manifest.id = 'test.pack'
  manifest.people = [{ id: 'test.person', name: '测试', body: 'human.standard', identity: 'test.human' }]
  manifest.styles = [{ id: 'test.style', name: '测试画风', scale: 'coarse' }]
  manifest.sprites = [
    {
      person: 'test.person',
      style: 'test.style',
      body: 'human.standard',
      renderers: { '2d': { ...two(officialPack.sprites[0]), file: 'test.png' } },
    },
  ]
  manifest.rooms = [
    {
      ...officialPack.rooms[0],
      id: 'test.room',
      furniture: officialPack.rooms[0].furniture.map((f) => ({
        ...f,
        renderers: { '2d': f.renderers['2d'] },
      })),
      variants: [
        {
          style: 'test.style',
          body: 'human.standard',
          renderers: { '2d': { file: 'test-room.png', size: [480, 270] } },
        },
      ],
    },
  ]
  // A 2D-only pack cannot declare 3D anchor nodes.
  manifest.interactions.forEach((interaction) => delete interaction.node)
  manifest.files = [
    { path: 'test.png', sha256: 'a'.repeat(64), bytes: 10, mime: 'image/png' },
    { path: 'test-room.png', sha256: 'b'.repeat(64), bytes: 10, mime: 'image/png' },
  ]
  const installed = { id: 'test.pack', manifest, kind: 'installed' as const }
  const withPack = buildRegistry([
    installed,
    { id: 'official.home', manifest: officialPack, kind: 'builtin' },
  ])
  const chosen = withPack.resolve(
    { version: 2, renderer: '2d', person: 'test.person', style: 'test.style', room: 'test.room' },
    '2d',
  )
  expect(chosen.pack.id).toBe('test.pack')
  // Without the installed pack the same selection falls back to the official art.
  const withoutPack = buildRegistry([{ id: 'official.home', manifest: officialPack, kind: 'builtin' }])
  const fallback = withoutPack.resolve(
    { version: 2, renderer: '2d', person: 'test.person', style: 'test.style', room: 'test.room' },
    '2d',
  )
  expect(fallback.pack.id).toBe('official.home')
  expect(fallback.warning).toContain('不可用')
})

test('a pack that only ships 2D art is refused by the 3D renderer', () => {
  const manifest = structuredClone(officialPack)
  manifest.id = 'two.only'
  for (const sprite of manifest.sprites) delete sprite.renderers['3d']
  for (const room of manifest.rooms) for (const variant of room.variants) delete variant.renderers['3d']
  for (const room of manifest.rooms) for (const f of room.furniture) delete f.renderers['3d']
  manifest.interactions.forEach((interaction) => delete interaction.node)
  manifest.files = manifest.files.filter((file) => file.path.endsWith('.png'))
  const registry = buildRegistry([
    { id: 'two.only', manifest, kind: 'installed' },
    { id: 'official.home', manifest: officialPack, kind: 'builtin' },
  ])
  const resolved = registry.resolve(
    { version: 2, renderer: '3d', person: 'official.sunny', style: 'official.a1', room: 'official.sunset' },
    '3d',
  )
  expect(resolved.pack.kind).toBe('builtin')
  // The same pack is still a valid 2D replacement for the 2D renderer.
  const two = registry.resolve(
    { version: 2, renderer: '2d', person: 'official.sunny', style: 'official.a1', room: 'official.sunset' },
    '2d',
  )
  expect(two.pack.id).toBe('two.only')
})
import { readFileSync } from 'node:fs'
import * as T from 'three'
import { officialManifest } from './officialManifest'
import { clip3dFor, listOptions, interactionFor } from './packs'
const fixtureManifest = JSON.parse(
  readFileSync(new URL('../../../fixtures/pokepack/test-replace.manifest.json', import.meta.url), 'utf8'),
)

function fixtureRegistry() {
  const assets = (path: string) => `/fixture/${path}`
  return buildRegistry([
    { id: 'test.replace', manifest: fixtureManifest, kind: 'installed', asset: assets },
    { id: 'official.home', manifest: officialPack, kind: 'builtin' },
  ])
}

function officialImageSize(url: string): [number, number] | undefined {
  for (const sprite of officialPack.sprites) {
    const two = sprite.renderers['2d']!
    if (url.endsWith(two.file)) return [two.frame[0] * two.columns, two.frame[1] * two.rows]
  }
  for (const room of officialPack.rooms)
    for (const variant of room.variants) {
      const two = variant.renderers['2d']!
      if (url.endsWith(two.file)) return [two.size[0], two.size[1]]
      for (const layer of two.layers ?? [])
        if (url.endsWith(layer.file)) return [layer.size[0], layer.size[1]]
    }
  return undefined
}

function fixtureImageSize(url: string): [number, number] | undefined {
  const path = url.replace('/fixture/', '')
  for (const sprite of fixtureManifest.sprites as typeof officialPack.sprites) {
    const two = sprite.renderers['2d']!
    if (path === two.file) return [two.frame[0] * two.columns, two.frame[1] * two.rows] as [number, number]
  }
  for (const room of fixtureManifest.rooms as typeof officialPack.rooms)
    for (const variant of room.variants) {
      const two = variant.renderers['2d']!
      if (path === two.file) return two.size as [number, number]
      for (const layer of two.layers ?? []) if (path === layer.file) return layer.size as [number, number]
    }
  return undefined
}

function stubImages(sizeFor: (url: string) => [number, number] | undefined) {
  class FakeImage {
    naturalWidth = 0
    naturalHeight = 0
    onload: (() => void) | undefined
    onerror: (() => void) | undefined
    set src(value: string) {
      queueMicrotask(() => {
        const size = sizeFor(value)
        if (!size) {
          this.onerror?.()
          return
        }
        this.naturalWidth = size[0]
        this.naturalHeight = size[1]
        this.onload?.()
      })
    }
  }
  vi.stubGlobal('Image', FakeImage)
}

test('official manifest.json goes through the same loader as the bundled constant', () => {
  const disk = JSON.parse(
    readFileSync(
      new URL('../../../apps/desktop/public/packs/official/manifest.json', import.meta.url),
      'utf8',
    ),
  )
  expect(disk).toEqual(officialManifest)
  expect(packSchema.parse(disk)).toEqual(officialPack)
})

test('external test pack replaces person, actions, room, furniture and layers', async () => {
  const registry = fixtureRegistry()
  const selection = {
    version: 2 as const,
    renderer: '3d' as const,
    person: 'test.person',
    style: 'test.style',
    room: 'test.room',
  }
  const resolved = registry.resolve(selection, '3d')
  expect(resolved.pack.id).toBe('test.replace')
  expect(resolved.sprite.renderers['3d']!.file).toBe('person.glb')
  expect(resolved.room.furniture.map((f) => f.id)).toEqual([
    'test.desk',
    'test.cup',
    'test.cat',
    'test.sofa',
  ])
  // Furniture replacement is data-driven: GLB file, placement and anchor node.
  expect(resolved.room.furniture.find((f) => f.kind === 'cup')!.renderers['3d']).toMatchObject({
    file: 'cup.glb',
    node: 'liquid',
  })
  expect(resolved.room.furniture.find((f) => f.kind === 'cat')!.anchor).toEqual([0.72, 0.83])
  expect(resolved.variant.renderers['2d']!.layers?.[0].order).toBe('front')
  // Actions use the shared fallback chain in both renderers.
  expect(clip2dFor(resolved.sprite, 'work')!.row).toBe(3)
  expect(clip3dFor(resolved.sprite, 'walk')!.name).toBe('walk-loop')
  expect(clip3dFor(resolved.sprite, 'work')!.name).toBe('idle')
  expect(interactionFor(resolved.pack.manifest, 'drink')).toMatchObject({
    label: '测试喝水',
    slot: 'test.cup',
  })
  // Pack options include the imported ids for the settings UI.
  expect(listOptions(registry).people.map((p) => p.id)).toContain('test.person')

  // 2D loading reads the PNGs and the front layer through the same loader.
  stubImages(fixtureImageSize)
  try {
    const loaded = await loadAppearance(selection, registry)
    expect(loaded.pack.id).toBe('test.replace')
    expect(loaded.selection).toEqual(selection)
    expect(loaded.warning).toBe('')
    expect(loaded.layers).toHaveLength(1)
    expect(loaded.layers[0].order).toBe('front')
    expect(loaded.sprite.renderers['2d']!.file).toBe('person.png')
  } finally {
    vi.unstubAllGlobals()
  }

  // Removing the installed pack falls back to official defaults with a warning.
  const fallbackRegistry = buildRegistry([{ id: 'official.home', manifest: officialPack, kind: 'builtin' }])
  const fallback = fallbackRegistry.resolve(selection, '3d')
  expect(fallback.pack.id).toBe('official.home')
  expect(fallback.warning).toContain('不可用')
  expect(fallback.selection).toEqual(defaultAppearance)
})

test('a 3D-only pack keeps its selected person for preview and save', async () => {
  const manifest = structuredClone(fixtureManifest) as typeof officialPack
  manifest.id = 'test.only3d'
  for (const sprite of manifest.sprites) delete sprite.renderers['2d']
  for (const room of manifest.rooms) {
    for (const variant of room.variants) delete variant.renderers['2d']
    for (const item of room.furniture) delete item.renderers['2d']
  }
  manifest.files = manifest.files.filter((file) => file.path.endsWith('.glb'))
  expect(packSchema.safeParse(manifest).success).toBe(true)
  const registry = buildRegistry([
    { id: 'test.only3d', manifest, kind: 'installed', asset: (path) => `/only3d/${path}` },
    { id: 'official.home', manifest: officialPack, kind: 'builtin' },
  ])
  const selection = {
    version: 2 as const,
    renderer: '3d' as const,
    person: 'test.person',
    style: 'test.style',
    room: 'test.room',
  }
  // Resolving through 2D is the regression: it used to silently fall back to official.sunny.
  expect(registry.resolve(selection, '2d').selection.person).toBe('official.sunny')
  const preview = await loadPreview(selection, registry)
  expect(preview.loaded).toBeUndefined()
  expect(preview.notice).toContain('该包无 2D 预览')
  expect(preview.warning).toBe('')
  expect(preview.renderer).toBe('3d')
  // Saving persists preview.selection: test.person must survive instead of official.sunny.
  expect(preview.selection).toEqual(selection)
  expect(preview.selection).not.toEqual(defaultAppearance)
  expect(preview.selection.person).toBe('test.person')
})

test('a 3D selection with 2D art previews the art without changing its renderer', async () => {
  stubImages(fixtureImageSize)
  try {
    const selection = {
      version: 2 as const,
      renderer: '3d' as const,
      person: 'test.person',
      style: 'test.style',
      room: 'test.room',
    }
    const preview = await loadPreview(selection, fixtureRegistry())
    expect(preview.loaded?.pack.id).toBe('test.replace')
    expect(preview.loaded?.layers).toHaveLength(1)
    expect(preview.notice).toBe('')
    expect(preview.warning).toBe('')
    expect(preview.selection).toEqual(selection)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('a 2D preview with unreadable images falls back to the official pack', async () => {
  stubImages((url) => (url.includes('a1-') ? undefined : officialImageSize(url)))
  try {
    const selection = { ...defaultAppearance, renderer: '2d' as const, style: 'official.a1' }
    const preview = await loadPreview(selection)
    expect(preview.loaded?.sprite.style).toBe('official.a2')
    expect(preview.selection).toEqual({ ...defaultAppearance, renderer: '2d' })
    expect(preview.warning).toContain('缺失或损坏')
    expect(preview.notice).toBe('')
  } finally {
    vi.unstubAllGlobals()
  }
})

function visibleMeshes(root: T.Object3D) {
  let count = 0
  const walk = (object: T.Object3D, visible: boolean) => {
    const shown = visible && object.visible
    if (shown && (object as T.Mesh).isMesh) count++
    object.children.forEach((child) => walk(child, shown))
  }
  walk(root, true)
  return count
}

test('3D daily flower grows with cups and blooms at the goal', async () => {
  // shapes.ts builds a radial shadow texture at module load; node has no canvas.
  const gradient = { addColorStop() {} }
  const ctx = { createRadialGradient: () => gradient, fillRect() {}, fillStyle: '' }
  vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) })
  try {
    const { dailyFlower } = await import('./room')
    const flower = dailyFlower(new T.Group())
    flower.grow(0, 8)
    const dry = visibleMeshes(flower.pot)
    flower.grow(4, 8)
    const half = visibleMeshes(flower.pot)
    flower.grow(8, 8)
    const bloom = visibleMeshes(flower.pot)
    expect(half).toBeGreaterThan(dry)
    expect(bloom).toBeGreaterThan(half)
  } finally {
    vi.unstubAllGlobals()
  }
})

test('2D loading keeps the selection renderer and reads official art through layers', async () => {
  stubImages(officialImageSize)
  try {
    const loaded = await loadAppearance(defaultAppearance)
    expect(loaded.selection).toEqual(defaultAppearance)
    expect(loaded.layers.map((layer) => layer.order)).toEqual(['front'])
    expect(loaded.variant.renderers['2d']!.layers?.[0].file).toBe('a2-sunset-front.png')
    expect(loaded.warning).toBe('')
  } finally {
    vi.unstubAllGlobals()
  }
})

test('official 3D art is GLB for every person, room and furniture slot', () => {
  for (const sprite of officialPack.sprites) {
    const three = sprite.renderers['3d']!
    expect(three.builtin).toBeUndefined()
    expect(three.file).toBe(`models/person-${sprite.person.split('.')[1]}.glb`)
    expect(three.clips.map((clip) => clip.name)).toEqual([
      'idle',
      'walk',
      'sit',
      'work',
      'rest',
      'sleep',
      'drink',
      'wave',
      'yay',
      'stretch',
      'cat',
    ])
    expect(three.nodes).toEqual({ root: [0.5, 1], head: [0.5, 0.92] })
  }
  for (const room of officialPack.rooms) {
    for (const variant of room.variants) {
      const three = variant.renderers['3d']!
      expect(three.builtin).toBeUndefined()
      expect(three.file).toBe(`models/room-${room.id.split('.')[1]}.glb`)
      expect(Object.keys(three.nodes)).toEqual(['root', 'door', 'desk'])
    }
    for (const furniture of room.furniture) {
      const three = furniture.renderers['3d']!
      expect(three.builtin).toBeUndefined()
      expect(three.file).toBe(`models/${furniture.kind === 'plant' ? 'plant' : furniture.kind}.glb`)
      expect(three.node).toBeTruthy()
    }
  }
  const declared = new Set(officialPack.files.map((file) => file.path))
  expect([...declared].filter((path) => path.endsWith('.glb')).sort()).toEqual([
    'models/cat.glb',
    'models/cup.glb',
    'models/desk.glb',
    'models/person-river.glb',
    'models/person-sunny.glb',
    'models/plant.glb',
    'models/room-moon.glb',
    'models/room-sunset.glb',
    'models/sofa.glb',
    'models/souvenir.glb',
  ])
  expect(declared.has('a2-sunset-front.png') && declared.has('a2-moon-front.png')).toBe(true)
})

test('switching clips cross-fades instead of blending every clip ever played', () => {
  const scene = new T.Group()
  const node = new T.Object3D()
  node.name = 'root'
  scene.add(node)
  const clip = (name: string, y: number) =>
    new T.AnimationClip(name, 1, [new T.VectorKeyframeTrack('root.position', [0, 1], [0, y, 0, 0, y, 0])])
  const mixer = new T.AnimationMixer(scene)
  const model: PersonModel = {
    root: scene,
    mixer,
    clips: new Map([
      ['idle', clip('idle', 1)],
      ['yay', clip('yay', 3)],
    ]),
    nodes: new Map(),
  }
  expect(playAction(model, ['idle'])).toBe('idle')
  mixer.update(1)
  expect(node.position.y).toBeCloseTo(1)
  expect(playAction(model, ['yay'])).toBe('yay')
  mixer.update(1)
  expect(node.position.y).toBeCloseTo(3)
  // Back to idle: only idle may drive the node once the fade has finished.
  expect(playAction(model, ['idle'])).toBe('idle')
  mixer.update(1)
  expect(node.position.y).toBeCloseTo(1)
  const actions = (mixer as unknown as { _actions: { getEffectiveWeight(): number }[] })._actions
  expect(actions.filter((action) => action.getEffectiveWeight() > 0)).toHaveLength(1)
})
