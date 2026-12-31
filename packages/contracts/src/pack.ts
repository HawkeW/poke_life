import { z } from 'zod'

// Versioned shared resource contract for every renderer. A pack declares stable
// ids, person identity, action semantics, anchors, interactions and slots once;
// the renderer specific payloads only describe how those ids are drawn.
export const packSchemaVersion = 2
export const rendererIds = ['2d', '3d'] as const
export type RendererId = (typeof rendererIds)[number]

// Procedural 3D adapters bundled with the application. A pack may reference one
// by name, but it can never introduce code of its own.
export const builtinAdapters = ['human-v1', 'office-v1'] as const
export type BuiltinAdapter = (typeof builtinAdapters)[number]

export const assetId = z.string().regex(/^[a-z][a-z0-9.-]{2,95}$/)
export const packId = z.string().regex(/^[a-z][a-z0-9.-]{2,95}$/)
export const packVersion = z.string().regex(/^\d+\.\d+\.\d+$/)
export const nodeName = z.string().regex(/^[a-z][a-z0-9_.-]{0,47}$/)
export const clipName = z.string().regex(/^[a-z][a-z0-9-]{0,47}$/)

const point = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])
const vec3 = z.tuple([
  z.number().min(-100).max(100),
  z.number().min(-100).max(100),
  z.number().min(-100).max(100),
])
const positiveVec3 = z.tuple([
  z.number().min(0.001).max(100),
  z.number().min(0.001).max(100),
  z.number().min(0.001).max(100),
])
export type Point = z.infer<typeof point>

export const actions = [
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
] as const
export type AvatarAction = (typeof actions)[number]

// Action semantics are shared: both renderers fall back along the same chain.
export const actionFallbacks: Record<AvatarAction, readonly AvatarAction[]> = {
  idle: ['idle'],
  walk: ['walk', 'idle'],
  sit: ['sit', 'idle'],
  work: ['work', 'sit', 'idle'],
  rest: ['rest', 'sit', 'idle'],
  sleep: ['sleep', 'rest', 'sit', 'idle'],
  drink: ['drink', 'idle'],
  wave: ['wave', 'idle'],
  yay: ['yay', 'idle'],
  stretch: ['stretch', 'idle'],
  cat: ['cat', 'idle'],
}

export const interactionKinds = [
  'drink',
  'cat',
  'exit',
  'souvenir',
  'flower',
  'person',
  'office',
  'walk',
  'surface',
  'sea',
  'travel',
] as const
export type InteractionKind = (typeof interactionKinds)[number]

export const sceneSlotKinds = ['room', 'planet'] as const
export const furnitureSlotKinds = [
  'desk',
  'sofa',
  'bed',
  'lamp',
  'plant',
  'cat',
  'cup',
  'souvenir',
  'decoration',
] as const

// Package paths are relative and inert. No URLs, scripts, SVG or traversal.
export const packPath = z
  .string()
  .max(160)
  .regex(/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.(?:png|glb)$/)
export const packMime = z.enum(['image/png', 'model/gltf-binary'])

export function mimeForPath(path: string): z.infer<typeof packMime> | undefined {
  if (path.endsWith('.png')) return 'image/png'
  if (path.endsWith('.glb')) return 'model/gltf-binary'
  return undefined
}

// Maps a 3D clip name (`idle`, `walk-Loop`, ...) back to its shared action.
export function actionOfClipName(name: string): AvatarAction | undefined {
  return actions.find((action) => name === action || name.startsWith(action + '-'))
}

const clip2d = z.strictObject({
  row: z.number().int().min(0).max(63),
  frames: z.number().int().min(1).max(32),
  fps: z.number().min(1).max(30),
})
const clip3d = z.strictObject({
  name: clipName,
  start: z.number().min(0),
  end: z.number().min(0),
  fps: z.number().min(1).max(60),
})

const sprite2d = z.strictObject({
  file: packPath,
  frame: z.tuple([z.number().int().min(16).max(512), z.number().int().min(16).max(512)]),
  columns: z.number().int().min(1).max(32),
  rows: z.number().int().min(1).max(64),
  transparent: z.literal(true),
  directions: z.tuple([z.literal('right')]),
  mirrorLeft: z.literal(true),
  anchor: point,
  seat: point,
  clips: z.strictObject({
    idle: clip2d,
    walk: clip2d.optional(),
    sit: clip2d.optional(),
    work: clip2d.optional(),
    rest: clip2d.optional(),
    sleep: clip2d.optional(),
    drink: clip2d.optional(),
    wave: clip2d.optional(),
    yay: clip2d.optional(),
    stretch: clip2d.optional(),
    cat: clip2d.optional(),
  }),
})

// The 3D payload names animation clips and anchor nodes inside a GLB model, or
// points at one of the procedural adapters bundled with the application.
const sprite3d = z.strictObject({
  file: packPath.optional(),
  builtin: z.enum(builtinAdapters).optional(),
  clips: z.array(clip3d).min(1).max(32),
  nodes: z.record(nodeName, point),
})

const room2dLayer = z.strictObject({
  id: assetId,
  file: packPath,
  size: z.tuple([z.number().int().min(64).max(2048), z.number().int().min(64).max(2048)]),
  order: z.enum(['back', 'front']),
})

const room2d = z.strictObject({
  file: packPath,
  size: z.tuple([z.number().int().min(64).max(2048), z.number().int().min(64).max(2048)]),
  layers: z.array(room2dLayer).max(8).optional(),
})
const room3d = z.strictObject({
  file: packPath.optional(),
  builtin: z.enum(builtinAdapters).optional(),
  nodes: z.record(nodeName, point),
})

export const packFileSchema = z.strictObject({
  path: packPath,
  sha256: z.string().regex(/^[0-9a-f]{64}$/),
  bytes: z.number().int().min(0).max(32 * 1024 * 1024),
  mime: packMime,
})
export type PackFile = z.infer<typeof packFileSchema>

const furniture2d = z.strictObject({
  // Normalized occlusion rectangle in the room layer [x, y, width, height].
  rect: z.tuple([
    z.number().min(0).max(1),
    z.number().min(0).max(1),
    z.number().min(0).max(1),
    z.number().min(0).max(1),
  ]),
})

const furniture3d = z.strictObject({
  // Either a GLB model outside the builtin room, or part of a builtin adapter.
  file: packPath.optional(),
  builtin: z.enum(builtinAdapters).optional(),
  position: vec3,
  rotation: vec3.optional(),
  scale: positiveVec3.optional(),
  // Optional named node inside the GLB used as the hotspot anchor.
  node: nodeName.optional(),
})

const furnitureSlot = z.strictObject({
  id: assetId,
  kind: z.enum(furnitureSlotKinds),
  anchor: point,
  occludes: z.boolean(),
  renderers: z.strictObject({
    '2d': furniture2d.optional(),
    '3d': furniture3d.optional(),
  }),
})

const furnitureDeclaration = z.strictObject({
  id: assetId,
  kind: z.enum(furnitureSlotKinds),
})

export const packSchema = z
  .strictObject({
    schemaVersion: z.literal(packSchemaVersion),
    id: packId,
    version: packVersion,
    name: z.string().min(1).max(64),
    license: z.string().min(1).max(128),
    // A person is an identity, not a picture. Changing art never changes the identity.
    people: z
      .array(
        z.strictObject({
          id: assetId,
          name: z.string().min(1).max(48),
          body: assetId,
          identity: assetId,
        }),
      )
      .min(1)
      .max(32),
    styles: z
      .array(
        z.strictObject({
          id: assetId,
          name: z.string().min(1).max(48),
          scale: z.enum(['coarse', 'fine']),
        }),
      )
      .min(1)
      .max(8),
    // Interaction semantics are shared so a pack cannot invent a new meaning.
    // The slot points at a furniture or scene slot; anchor is a packed 2D fallback.
    interactions: z
      .array(
        z.strictObject({
          id: assetId,
          kind: z.enum(interactionKinds),
          label: z.string().min(1).max(48),
          slot: assetId.optional(),
          anchor: point.optional(),
          // Optional named anchor node inside a 3D room GLB (for example the door).
          node: nodeName.optional(),
        }),
      )
      .min(1)
      .max(32),
    slots: z.strictObject({
      scene: z
        .array(z.strictObject({ id: assetId, kind: z.enum(sceneSlotKinds) }))
        .min(1)
        .max(16),
      furniture: z.array(furnitureDeclaration).max(64),
    }),
    sprites: z
      .array(
        z.strictObject({
          person: assetId,
          style: assetId,
          body: assetId,
          renderers: z.strictObject({
            '2d': sprite2d.optional(),
            '3d': sprite3d.optional(),
          }),
        }),
      )
      .min(1)
      .max(256),
    rooms: z
      .array(
        z.strictObject({
          id: assetId,
          name: z.string().min(1).max(48),
          anchors: z.strictObject({
            idle: point,
            walk: point,
            sit: point,
            work: point,
            rest: point,
            sleep: point,
          }),
          furniture: z.array(furnitureSlot).max(64),
          // One room can ship several art variants, one per style and body.
          variants: z
            .array(
              z.strictObject({
                style: assetId,
                body: assetId,
                renderers: z.strictObject({
                  '2d': room2d.optional(),
                  '3d': room3d.optional(),
                }),
              }),
            )
            .min(1)
            .max(8),
        }),
      )
      .min(1)
      .max(32),
    files: z.array(packFileSchema).max(256),
  })
  .superRefine((pack, ctx) => {
    const issue = (message: string, path?: (string | number)[]) =>
      ctx.addIssue({ code: 'custom', message, ...(path ? { path } : {}) })
    for (const group of [pack.styles, pack.people, pack.rooms, pack.interactions]) {
      if (new Set(group.map((x) => x.id)).size !== group.length)
        issue('资源 ID 重复')
    }
    const bodies = new Set(pack.people.map((p) => p.body))
    for (const sprite of pack.sprites) {
      const key = `${sprite.person}/${sprite.style}`
      if (pack.sprites.filter((s) => `${s.person}/${s.style}` === key).length > 1)
        issue('人物画风组合重复')
      const person = pack.people.find((p) => p.id === sprite.person)
      if (!person || person.body !== sprite.body) issue('人物、体型或画风引用缺失')
      if (!pack.styles.some((s) => s.id === sprite.style)) issue('画风引用缺失')
      const two = sprite.renderers['2d']
      if (two) {
        for (const clip of Object.values(two.clips))
          if (clip && (clip.row >= two.rows || clip.frames > two.columns))
            issue('动作超出精灵图', ['sprites'])
      }
      const three = sprite.renderers['3d']
      if (three) {
        if (Boolean(three.file) === Boolean(three.builtin))
          issue('3D 人物必须且只能声明 GLB 文件或内置适配器之一', ['sprites'])
        for (const clip of three.clips) {
          if (clip.end < clip.start) issue('动画片段顺序无效', ['sprites'])
          if (!actionOfClipName(clip.name)) issue('动画片段动作语义未知', ['sprites'])
        }
        if (!three.clips.some((clip) => actionOfClipName(clip.name) === 'idle'))
          issue('3D 人物缺少 idle 动作回退', ['sprites'])
      }
      if (!two && !three) issue('人物缺少渲染器资源', ['sprites'])
    }
    const sceneIds = new Set(pack.slots.scene.map((s) => s.id))
    const furnitureDecl = new Map(pack.slots.furniture.map((s) => [s.id, s.kind]))
    if (furnitureDecl.size !== pack.slots.furniture.length) issue('家具槽位重复')
    for (const interaction of pack.interactions) {
      if (interaction.slot) {
        const roomFurniture = new Set(
          pack.rooms.flatMap((room) => room.furniture.map((f) => f.id)),
        )
        if (!sceneIds.has(interaction.slot) && !roomFurniture.has(interaction.slot))
          issue('交互引用缺失', ['interactions'])
      }
      if (interaction.node) {
        const declaredNodes = new Set(
          pack.rooms.flatMap((room) =>
            room.variants.flatMap((variant) => Object.keys(variant.renderers['3d']?.nodes ?? {})),
          ),
        )
        if (!declaredNodes.has(interaction.node))
          issue('交互锚点未在房间 3D 节点中声明', ['interactions'])
      }
    }
    const usedSlots = new Set<string>()
    for (const room of pack.rooms) {
      const ids = new Set<string>()
      for (const f of room.furniture) {
        if (ids.has(f.id)) issue('房间家具 ID 重复', ['rooms'])
        ids.add(f.id)
        usedSlots.add(f.id)
        if (furnitureDecl.get(f.id) !== f.kind) issue('家具槽位未声明或类型不符', ['rooms'])
        const two = f.renderers['2d']
        if (two && (two.rect[0] + two.rect[2] > 1 || two.rect[1] + two.rect[3] > 1))
          issue('家具遮挡超出房间', ['rooms'])
        const three = f.renderers['3d']
        if (three && Boolean(three.file) === Boolean(three.builtin))
          issue('3D 家具必须且只能声明 GLB 文件或内置适配器之一', ['rooms'])
        if (!two && !three) issue('家具缺少渲染器资源', ['rooms'])
      }
      const styles = new Set<string>()
      for (const variant of room.variants) {
        if (styles.has(variant.style)) issue('房间画风重复', ['rooms'])
        styles.add(variant.style)
        if (!pack.styles.some((s) => s.id === variant.style)) issue('房间画风引用缺失', ['rooms'])
        if (!bodies.has(variant.body)) issue('房间体型引用缺失', ['rooms'])
        const two = variant.renderers['2d']
        const three = variant.renderers['3d']
        if (two) {
          const layers = two.layers ?? []
          if (new Set(layers.map((l) => l.id)).size !== layers.length)
            issue('房间图层 ID 重复', ['rooms'])
        }
        if (three && Boolean(three.file) === Boolean(three.builtin))
          issue('3D 房间必须且只能声明 GLB 文件或内置适配器之一', ['rooms'])
        if (!two && !three) issue('房间缺少渲染器资源', ['rooms'])
      }
    }
    for (const id of furnitureDecl.keys())
      if (!usedSlots.has(id)) issue('家具槽位没有对应家具', ['slots'])

    const paths = new Set<string>()
    const declared = new Map<string, PackFile>()
    let total = 0
    for (const file of pack.files) {
      if (paths.has(file.path)) issue('文件路径重复', ['files'])
      paths.add(file.path)
      declared.set(file.path, file)
      total += file.bytes
      if (mimeForPath(file.path) !== file.mime) issue('文件 MIME 与扩展名不符', ['files'])
    }
    if (total > 64 * 1024 * 1024) issue('资源包总体积过大', ['files'])

    const referenced = new Set<string>()
    const need = (path: string, kind: 'png' | 'glb', what: string) => {
      referenced.add(path)
      const file = declared.get(path)
      if (!file) issue(`缺少${what}文件`, ['files'])
      else if (file.mime !== (kind === 'png' ? 'image/png' : 'model/gltf-binary'))
        issue(`${what}文件类型不符`, ['files'])
    }
    for (const sprite of pack.sprites) {
      const two = sprite.renderers['2d']
      const three = sprite.renderers['3d']
      if (two) need(two.file, 'png', '精灵')
      if (three?.file) need(three.file, 'glb', '模型')
    }
    for (const room of pack.rooms) {
      for (const f of room.furniture) {
        const three = f.renderers['3d']
        if (three?.file) need(three.file, 'glb', '家具模型')
      }
      for (const variant of room.variants) {
        const two = variant.renderers['2d']
        const three = variant.renderers['3d']
        if (two) {
          need(two.file, 'png', '房间图层')
          for (const layer of two.layers ?? []) need(layer.file, 'png', '房间图层')
        }
        if (three?.file) need(three.file, 'glb', '房间模型')
      }
    }
    for (const path of declared.keys())
      if (!referenced.has(path)) issue(`资源包包含未引用的文件：${path}`, ['files'])
  })

export type PackManifest = z.infer<typeof packSchema>

export function parsePackManifest(input: unknown): PackManifest {
  return packSchema.parse(input)
}

// A pack may only ship the renderers it declares. Compatibility is checked per
// person and room, so a 2D-only pack still loads for the 2D renderer.
export function packSupports(pack: PackManifest, renderer: RendererId) {
  const people = pack.sprites.filter((s) => s.renderers[renderer]).length
  const rooms = pack.rooms.filter((r) =>
    r.variants.some((v) => v.renderers[renderer]),
  ).length
  return { people, rooms, compatible: people > 0 && rooms > 0 }
}

export function actionChain(action: AvatarAction): readonly AvatarAction[] {
  return actionFallbacks[action] ?? ['idle']
}

// The desktop reports installed packs with this shape.
export const installedPackSchema = z.strictObject({
  id: z.string().min(1).max(96),
  name: z.string().min(1).max(64),
  version: packVersion,
  enabled: z.boolean(),
  installedAt: z.string().min(1).max(64),
  files: z.number().int().nonnegative().max(512),
})
export type InstalledPack = z.infer<typeof installedPackSchema>
export const installedPacksSchema = z.array(installedPackSchema)
