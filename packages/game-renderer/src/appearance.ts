import {
  defaultAppearance,
  migrateAppearance,
  packSchema,
  type Appearance,
  type AvatarAction,
} from '@poke-life/contracts'
import {
  buildRegistry,
  clip2dFor,
  type PackRegistry,
  type PackSource,
  type ResolvedSelection,
  type Room2d,
} from './packs'
import { officialManifest } from './officialManifest'

export { defaultAppearance, migrateAppearance }
export { buildRegistry, clip2dFor, clip3dFor, interactionFor, listOptions, variantFor } from './packs'
export type { Appearance, AvatarAction, PackRegistry, PackSource, ResolvedSelection }

// The built-in pack ships with the app. Desktops fetch its manifest.json first
// and feed it through the same loader as imported packs; this bundled copy is
// the offline fallback and the shape used by tests and generators.
export const officialPack = packSchema.parse(officialManifest)
export function officialSource(manifest: unknown = officialManifest): PackSource {
  return {
    id: 'official.home',
    manifest,
    kind: 'builtin',
    asset: (path) => `/packs/official/${path}`,
  }
}
export const officialPackSource: PackSource = officialSource()
export function officialRegistry(): PackRegistry {
  return buildRegistry([officialPackSource])
}

export type ResolvedAppearance = {
  selection: Appearance
  sprite: ResolvedSelection['sprite']
  room: ResolvedSelection['room']
  variant: ResolvedSelection['variant']
  warning: string
}

// Resolves the selection against the registry without loading any image.
// The renderer comes from the selection, so 3D selections resolve 3D payloads.
export function resolveAppearance(
  input: unknown,
  registry: PackRegistry = officialRegistry(),
): ResolvedAppearance {
  const selection = migrateAppearance(input)
  const resolved = registry.resolve(selection, selection.renderer)
  return {
    selection: resolved.selection,
    sprite: resolved.sprite,
    room: resolved.room,
    variant: resolved.variant,
    warning: resolved.warning,
  }
}

function image(url: string, width: number, height: number): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const timer = setTimeout(() => reject(new Error('资源加载超时')), 5000)
    img.onload = () => {
      clearTimeout(timer)
      if (img.naturalWidth !== width || img.naturalHeight !== height)
        reject(new Error(`资源尺寸不匹配：${url}`))
      else resolve(img)
    }
    img.onerror = () => {
      clearTimeout(timer)
      reject(new Error(`资源无法读取：${url}`))
    }
    img.src = url
  })
}

export type LoadedLayer = { order: 'back' | 'front'; image: HTMLImageElement }

type Loaded2d = ResolvedSelection & {
  personImage: HTMLImageElement
  roomImage: HTMLImageElement
  layers: LoadedLayer[]
}
export type LoadedAppearance = ResolvedAppearance & {
  pack: ResolvedSelection['pack']
  personImage: HTMLImageElement
  roomImage: HTMLImageElement
  layers: LoadedLayer[]
}

// Loads the 2D art for a selection (used by the pixel renderer, previews and the
// desktop pet). A broken pack falls back to the built-in one, and a broken
// built-in pack is reported instead of showing an empty room.
export async function loadAppearance(
  input: unknown,
  registry: PackRegistry = officialRegistry(),
): Promise<LoadedAppearance> {
  const selection = migrateAppearance(input)
  const resolved = registry.resolve(selection, '2d')
  async function load(value: ResolvedSelection): Promise<Loaded2d> {
    const two = value.sprite.renderers['2d']!
    const room2d: Room2d = value.variant.renderers['2d']!
    const [personImage, roomImage, layers] = await Promise.all([
      image(await value.pack.asset(two.file), two.frame[0] * two.columns, two.frame[1] * two.rows),
      image(await value.pack.asset(room2d.file), room2d.size[0], room2d.size[1]),
      Promise.all(
        (room2d.layers ?? []).map(async (layer) => ({
          order: layer.order,
          image: await image(
            await value.pack.asset(layer.file),
            layer.size[0],
            layer.size[1],
          ),
        })),
      ),
    ])
    return { ...value, personImage, roomImage, layers }
  }
  try {
    const loaded = await load(resolved)
    return {
      selection: loaded.selection,
      pack: loaded.pack,
      sprite: loaded.sprite,
      room: loaded.room,
      variant: loaded.variant,
      personImage: loaded.personImage,
      roomImage: loaded.roomImage,
      layers: loaded.layers,
      warning: loaded.warning,
    }
  } catch {
    const fallback = registry.resolve({ ...defaultAppearance, renderer: selection.renderer }, '2d')
    if (!fallback.sprite.renderers['2d'] || !fallback.variant.renderers['2d'])
      throw new Error('默认资源也无法读取')
    const loaded = await load(fallback)
    return {
      selection: loaded.selection,
      pack: loaded.pack,
      sprite: loaded.sprite,
      room: loaded.room,
      variant: loaded.variant,
      personImage: loaded.personImage,
      roomImage: loaded.roomImage,
      layers: loaded.layers,
      warning: '外观图片缺失或损坏，已使用官方默认外观。',
    }
  }
}

export function actionForMode(mode: string): AvatarAction {
  if (mode === 'rest') return 'rest'
  if (mode === 'sleep') return 'sleep'
  if (mode === 'walk') return 'walk'
  if (mode === 'sit') return 'sit'
  if (mode === 'idle' || mode === 'yay' || mode === 'wave' || mode === 'drink' || mode === 'stretch' || mode === 'cat')
    return mode
  return 'work'
}

export function paintPerson(
  ctx: CanvasRenderingContext2D,
  loaded: LoadedAppearance,
  action: AvatarAction,
  seconds: number,
  x: number,
  y: number,
  height: number,
  left = false,
) {
  const { sprite, personImage } = loaded
  const two = sprite.renderers['2d']!
  const clip = clip2dFor(sprite, action)!
  const frame = Math.floor(seconds * clip.fps) % clip.frames
  const [w, h] = two.frame
  const width = (height * w) / h
  const anchor = action === 'sit' || action === 'work' ? two.seat : two.anchor
  ctx.save()
  ctx.imageSmoothingEnabled = false
  ctx.translate(x, y)
  if (left) ctx.scale(-1, 1)
  ctx.drawImage(personImage, frame * w, clip.row * h, w, h, -width * anchor[0], -height * anchor[1], width, height)
  ctx.restore()
}
