import { z } from 'zod'
import { assetId, rendererIds, type RendererId } from './pack'

// Version 2 adds the renderer choice. The main room is 3D again, so an older
// preference without a renderer migrates to the 3D renderer and keeps its art.
export const appearanceSchema = z.strictObject({
  version: z.literal(2),
  renderer: z.enum(rendererIds),
  person: assetId,
  style: assetId,
  room: assetId,
})
export type Appearance = z.infer<typeof appearanceSchema>
export const defaultAppearance: Appearance = {
  version: 2,
  renderer: '3d',
  person: 'official.sunny',
  style: 'official.a2',
  room: 'official.sunset',
}
export const appearanceV1Schema = z.strictObject({
  version: z.literal(1),
  person: assetId,
  style: assetId,
  room: assetId,
})
export type AppearanceV1 = z.infer<typeof appearanceV1Schema>

// Migrates a stored preference of any known version. An unreadable value falls
// back to the default so a broken file never blocks the app from starting.
export function migrateAppearance(input: unknown): Appearance {
  const current = appearanceSchema.safeParse(input)
  if (current.success) return current.data
  const legacy = appearanceV1Schema.safeParse(input)
  if (legacy.success) return { ...legacy.data, version: 2, renderer: '3d' }
  return { ...defaultAppearance }
}

export function rendererOf(value: Appearance): RendererId {
  return value.renderer === '2d' ? '2d' : '3d'
}
