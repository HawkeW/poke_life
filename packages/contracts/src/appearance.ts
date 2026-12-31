import { z } from 'zod'

export const assetId = z.string().regex(/^[a-z][a-z0-9.-]{2,95}$/)
export const appearanceSchema = z.strictObject({
  version: z.literal(1),
  person: assetId,
  style: assetId,
  room: assetId,
})
export type Appearance = z.infer<typeof appearanceSchema>
export const defaultAppearance: Appearance = {
  version: 1,
  person: 'official.sunny',
  style: 'official.a2',
  room: 'official.sunset',
}
export const actions = ['idle', 'walk', 'sit', 'work', 'rest', 'sleep', 'drink', 'wave', 'yay', 'stretch', 'cat'] as const
export type AvatarAction = (typeof actions)[number]
const point = z.tuple([z.number().min(0).max(1), z.number().min(0).max(1)])
// Package paths are relative, inert PNG files. No URLs, scripts, SVG or traversal.
const path = z.string().max(160).regex(/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.png$/)
const clip = z.strictObject({
  row: z.number().int().min(0).max(63),
  frames: z.number().int().min(1).max(32),
  fps: z.number().min(1).max(30),
})
export const packSchema = z.strictObject({
  schemaVersion: z.literal(1),
  id: assetId,
  version: z.string().regex(/^\d+\.\d+\.\d+$/),
  name: z.string().min(1).max(64),
  license: z.string().min(1).max(128),
  styles: z.array(z.strictObject({ id: assetId, name: z.string(), scale: z.enum(['coarse', 'fine']) })).min(1).max(8),
  people: z.array(z.strictObject({ id: assetId, name: z.string(), body: assetId })).min(1).max(32),
  sprites: z.array(z.strictObject({
    person: assetId,
    style: assetId,
    body: assetId,
    file: path,
    frame: z.tuple([z.number().int().min(16).max(512), z.number().int().min(16).max(512)]),
    columns: z.number().int().min(1).max(32),
    rows: z.number().int().min(1).max(64),
    transparent: z.literal(true),
    directions: z.tuple([z.literal('right')]),
    mirrorLeft: z.literal(true),
    anchor: point,
    seat: point,
    clips: z.strictObject({ idle: clip, walk: clip.optional(), sit: clip.optional(), work: clip.optional(), rest: clip.optional(), sleep: clip.optional(), drink: clip.optional(), wave: clip.optional(), yay: clip.optional(), stretch: clip.optional(), cat: clip.optional() }),
  })).min(1).max(256),
  rooms: z.array(z.strictObject({
    id: assetId,
    name: z.string(),
    variants: z.array(z.strictObject({
      style: assetId,
      body: assetId,
      file: path,
      size: z.tuple([z.number().int().min(64).max(2048), z.number().int().min(64).max(2048)]),
      anchors: z.strictObject({ idle: point, walk: point, sit: point, work: point, rest: point, sleep: point }),
      furniture: z.array(z.strictObject({ id: assetId, anchor: point, occludes: z.boolean(), rect: z.tuple([z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1), z.number().min(0).max(1)]) })).max(64),
    })).min(1).max(16),
  })).min(1).max(32),
}).superRefine((pack, ctx) => {
  for (const group of [pack.styles, pack.people, pack.rooms]) {
    if (new Set(group.map((x) => x.id)).size !== group.length) ctx.addIssue({ code: 'custom', message: '资源 ID 重复' })
  }
  const combinations = new Set<string>()
  for (const sprite of pack.sprites) {
    const key = `${sprite.person}/${sprite.style}`
    if (combinations.has(key)) ctx.addIssue({ code: 'custom', message: '人物画风组合重复' })
    combinations.add(key)
    if (!pack.people.some((p) => p.id === sprite.person && p.body === sprite.body) || !pack.styles.some((s) => s.id === sprite.style)) ctx.addIssue({ code: 'custom', message: '人物、体型或画风引用缺失' })
    for (const c of Object.values(sprite.clips)) if (c && (c.row >= sprite.rows || c.frames > sprite.columns)) ctx.addIssue({ code: 'custom', message: '动作超出精灵图' })
  }
  for (const room of pack.rooms) {
    const styles = new Set<string>()
    for (const variant of room.variants) {
      if (styles.has(variant.style) || !pack.styles.some((s) => s.id === variant.style) || !pack.people.some((p) => p.body === variant.body)) ctx.addIssue({ code: 'custom', message: '房间画风或体型不兼容' })
      styles.add(variant.style)
      for (const f of variant.furniture) if (f.rect[0] + f.rect[2] > 1 || f.rect[1] + f.rect[3] > 1) ctx.addIssue({ code: 'custom', message: '家具遮挡超出房间' })
    }
  }
})
export type AppearancePack = z.infer<typeof packSchema>
export function resolveClip(sprite: AppearancePack['sprites'][number], action: AvatarAction) {
  const fallbacks: Record<AvatarAction, AvatarAction[]> = {
    idle: ['idle'], walk: ['walk', 'idle'], sit: ['sit', 'idle'],
    work: ['work', 'sit', 'idle'], rest: ['rest', 'sit', 'idle'], sleep: ['sleep', 'rest', 'sit', 'idle'],
    drink: ['drink','idle'], wave: ['wave','idle'], yay: ['yay','idle'], stretch: ['stretch','idle'], cat: ['cat','idle'],
  }
  for (const key of fallbacks[action]) {
    const clip = sprite.clips[key]
    if (clip) return clip
  }
  return sprite.clips.idle
}
