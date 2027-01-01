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
  type Room,
  type Room2d,
  type RoomVariant,
  type Sprite2d,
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

type Loaded2dArt = Pick<LoadedAppearance, 'personImage' | 'roomImage' | 'layers'>

function variant2dFor(room: Room, style: string, body: string): RoomVariant | undefined {
  return (
    room.variants.find((v) => v.body === body && v.style === style && v.renderers['2d']) ??
    room.variants.find((v) => v.body === body && v.renderers['2d']) ??
    room.variants.find((v) => v.renderers['2d'])
  )
}

async function load2dArt(
  pack: ResolvedSelection['pack'],
  two: Sprite2d,
  room2d: Room2d,
): Promise<Loaded2dArt> {
  const [personImage, roomImage, layers] = await Promise.all([
    image(await pack.asset(two.file), two.frame[0] * two.columns, two.frame[1] * two.rows),
    image(await pack.asset(room2d.file), room2d.size[0], room2d.size[1]),
    Promise.all(
      (room2d.layers ?? []).map(async (layer) => ({
        order: layer.order,
        image: await image(await pack.asset(layer.file), layer.size[0], layer.size[1]),
      })),
    ),
  ])
  return { personImage, roomImage, layers }
}

export type PreviewAppearance = {
  renderer: ResolvedSelection['renderer']
  // Selection resolved for the draft renderer; this is what saving persists.
  selection: Appearance
  warning: string
  // Explicit message when the animated 2D preview canvas is unavailable.
  notice: string
  // Present when the resolved pack also has usable 2D art to draw.
  loaded?: LoadedAppearance
}

// Loads the 2D art for a selection (used by the pixel renderer and the desktop
// pet). A broken pack falls back to the built-in one, and a broken built-in
// pack is reported instead of showing an empty room.
export async function loadAppearance(
  input: unknown,
  registry: PackRegistry = officialRegistry(),
): Promise<LoadedAppearance> {
  const selection = migrateAppearance(input)
  const resolved = registry.resolve(selection, '2d')
  async function load(value: ResolvedSelection): Promise<Loaded2d> {
    const two = value.sprite.renderers['2d']!
    const room2d: Room2d = value.variant.renderers['2d']!
    const art = await load2dArt(value.pack, two, room2d)
    return { ...value, ...art }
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

// Resolves a draft appearance against its own renderer and prepares the 2D
// preview canvas. A 3D selection is resolved with the 3D payload so a 3D-only
// pack keeps its selection; if it has no 2D art the preview says so explicitly
// instead of silently replacing the selection with the official default. A 2D
// selection whose images fail to decode still falls back to the official pack.
export async function loadPreview(
  input: unknown,
  registry: PackRegistry = officialRegistry(),
): Promise<PreviewAppearance> {
  const selection = migrateAppearance(input)
  const renderer = selection.renderer
  const resolved = registry.resolve(selection, renderer)
  const variant2d = variant2dFor(resolved.room, resolved.selection.style, resolved.sprite.body)
  const two = resolved.sprite.renderers['2d']
  const room2d = variant2d?.renderers['2d']
  if (two && room2d) {
    try {
      const art = await load2dArt(resolved.pack, two, room2d)
      return {
        renderer,
        selection: resolved.selection,
        warning: resolved.warning,
        notice: '',
        loaded: {
          selection: resolved.selection,
          pack: resolved.pack,
          sprite: resolved.sprite,
          room: resolved.room,
          variant: variant2d,
          ...art,
          warning: resolved.warning,
        },
      }
    } catch {
      if (renderer === '3d') {
        return {
          renderer,
          selection: resolved.selection,
          warning: resolved.warning,
          notice: '该包无 2D 预览（2D 预览资源无法读取），保存后将在 3D 小屋中显示。',
        }
      }
    }
  }
  if (renderer === '3d') {
    return {
      renderer,
      selection: resolved.selection,
      warning: resolved.warning,
      notice: '该包无 2D 预览，保存后将在 3D 小屋中显示。',
    }
  }
  const fallback = registry.resolve({ ...defaultAppearance, renderer }, '2d')
  const fallbackVariant = variant2dFor(fallback.room, fallback.selection.style, fallback.sprite.body)
  const fallbackTwo = fallback.sprite.renderers['2d']
  const fallbackRoom2d = fallbackVariant?.renderers['2d']
  if (!fallbackTwo || !fallbackRoom2d) throw new Error('默认资源也无法读取')
  const art = await load2dArt(fallback.pack, fallbackTwo, fallbackRoom2d)
  const warning = '外观图片缺失或损坏，已使用官方默认外观。'
  return {
    renderer,
    selection: fallback.selection,
    warning,
    notice: '',
    loaded: {
      selection: fallback.selection,
      pack: fallback.pack,
      sprite: fallback.sprite,
      room: fallback.room,
      variant: fallbackVariant!,
      ...art,
      warning,
    },
  }
}

export function actionForMode(mode: string): AvatarAction {
  if (mode === 'rest') return 'rest'
  if (mode === 'sleep') return 'sleep'
  if (mode === 'walk') return 'walk'
  if (mode === 'sit') return 'sit'
  if (
    mode === 'idle' ||
    mode === 'yay' ||
    mode === 'wave' ||
    mode === 'drink' ||
    mode === 'stretch' ||
    mode === 'cat'
  )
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
  ctx.drawImage(
    personImage,
    frame * w,
    clip.row * h,
    w,
    h,
    -width * anchor[0],
    -height * anchor[1],
    width,
    height,
  )
  ctx.restore()
}
