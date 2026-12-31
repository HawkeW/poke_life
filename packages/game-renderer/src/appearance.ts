import {
  appearanceSchema, defaultAppearance, packSchema, resolveClip,
  type Appearance, type AppearancePack, type AvatarAction,
} from '@poke-life/contracts'
import { officialManifest } from './officialManifest'

export const officialPack = packSchema.parse(officialManifest)
export { defaultAppearance, resolveClip }
export type { Appearance, AvatarAction }
export function resolveAppearance(input: unknown, pack: AppearancePack = officialPack): ResolvedAppearance {
  const result = appearanceSchema.safeParse(input)
  const selection = result.success ? result.data : defaultAppearance
  const sprite = pack.sprites.find((s) => s.person === selection.person && s.style === selection.style)
  const room = pack.rooms.find((r) => r.id === selection.room)?.variants.find((r) => r.style === selection.style && r.body === sprite?.body)
  if (!sprite || !room) {
    if (pack === officialPack && selection.person === defaultAppearance.person && selection.style === defaultAppearance.style && selection.room === defaultAppearance.room) throw new Error('官方默认资源定义损坏')
    return { ...resolveAppearance(defaultAppearance), warning: '外观资源不兼容，已使用官方默认外观。' }
  }
  return { selection, sprite, room, warning: result.success ? '' : '外观配置无效，已使用默认外观。' }
}
export type ResolvedAppearance = {
  selection: Appearance
  sprite: AppearancePack['sprites'][number]
  room: AppearancePack['rooms'][number]['variants'][number]
  warning: string
}
// A future ZIP reader supplies an inventory here before any decoding or extraction.
export function validatePackInventory(input: unknown, files: readonly string[]) {
  const pack = packSchema.parse(input)
  if (files.length > 512 || new Set(files).size !== files.length) throw new Error('资源文件数量或重复路径无效')
  if (!files.includes('manifest.json')) throw new Error('缺少 manifest.json')
  for (const file of files) {
    if (file !== 'manifest.json' && !/^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+\.png$/.test(file)) throw new Error('禁止脚本、路径穿越和非 PNG 文件')
  }
  for (const resource of [...pack.sprites, ...pack.rooms.flatMap((r) => r.variants)]) {
    if (!files.includes(resource.file)) throw new Error(`缺少资源：${resource.file}`)
  }
  return pack
}
function image(file: string, width: number, height: number): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    const timer = setTimeout(() => reject(new Error('资源加载超时')), 5000)
    img.onload = () => {
      clearTimeout(timer)
      if (img.naturalWidth !== width || img.naturalHeight !== height) reject(new Error(`资源尺寸不匹配：${file}`))
      else resolve(img)
    }
    img.onerror = () => { clearTimeout(timer); reject(new Error(`资源无法读取：${file}`)) }
    img.src = `/packs/official/${file}`
  })
}
export async function loadAppearance(input: unknown): Promise<ResolvedAppearance & { personImage: HTMLImageElement; roomImage: HTMLImageElement }> {
  const resolved: ResolvedAppearance = resolveAppearance(input)
  async function load(value: ResolvedAppearance) {
    const { sprite, room } = value
    const [personImage, roomImage] = await Promise.all([
      image(sprite.file, sprite.frame[0] * sprite.columns, sprite.frame[1] * sprite.rows),
      image(room.file, room.size[0], room.size[1]),
    ])
    return { ...value, personImage, roomImage }
  }
  try { return await load(resolved) }
  catch {
    const fallback = await load(resolveAppearance(defaultAppearance))
    return { ...fallback, warning: '外观图片缺失或损坏，已使用官方默认外观。' }
  }
}
export type LoadedAppearance = Awaited<ReturnType<typeof loadAppearance>>
export function actionForMode(mode: string): AvatarAction {
  if (mode === 'rest') return 'rest'
  if (mode === 'sleep') return 'sleep'
  if (mode === 'walk') return 'walk'
  if (mode === 'sit') return 'sit'
  if (mode === 'idle' || mode === 'yay' || mode === 'wave' || mode === 'drink' || mode === 'stretch' || mode === 'cat') return mode
  return 'work'
}
export function paintPerson(ctx: CanvasRenderingContext2D, loaded: LoadedAppearance, action: AvatarAction, seconds: number, x: number, y: number, height: number, left = false) {
  const { sprite, personImage } = loaded
  const clip = resolveClip(sprite, action)
  const frame = Math.floor(seconds * clip.fps) % clip.frames
  const [w, h] = sprite.frame
  const width = height * w / h
  const anchor = action === 'sit' || action === 'work' ? sprite.seat : sprite.anchor
  ctx.save()
  ctx.imageSmoothingEnabled = false
  ctx.translate(x, y)
  if (left) ctx.scale(-1, 1)
  ctx.drawImage(personImage, frame*w, clip.row*h, w, h, -width*anchor[0], -height*anchor[1], width, height)
  ctx.restore()
}
