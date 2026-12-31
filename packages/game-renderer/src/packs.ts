import {
  actionChain,
  actionOfClipName,
  builtinAdapters,
  defaultAppearance,
  packSchema,
  packSupports,
  type Appearance,
  type AvatarAction,
  type BuiltinAdapter,
  type InteractionKind,
  type PackManifest,
  type RendererId,
} from '@poke-life/contracts'

// One loader serves every renderer and every pack. A pack is either built into
// the app or imported from a local .pokepack file; both arrive as a manifest
// parsed by the same versioned contract.
export type PackSource = {
  id: string
  manifest: unknown
  kind: 'builtin' | 'installed'
  // Resolves a file inside the pack to a URL the renderer can load.
  asset?: (path: string) => string | Promise<string>
}

export type LoadedPack = {
  id: string
  kind: 'builtin' | 'installed'
  manifest: PackManifest
  asset(path: string): Promise<string>
}

export type Sprite = PackManifest['sprites'][number]
export type Room = PackManifest['rooms'][number]
export type RoomVariant = Room['variants'][number]
export type FurnitureSlotDef = Room['furniture'][number]
export type Sprite2d = NonNullable<Sprite['renderers']['2d']>
export type Sprite3d = NonNullable<Sprite['renderers']['3d']>
export type Room2d = NonNullable<RoomVariant['renderers']['2d']>
export type Room3d = NonNullable<RoomVariant['renderers']['3d']>
export type Clip2d = Sprite2d['clips']['idle']

export type ResolvedSelection = {
  selection: Appearance
  renderer: RendererId
  pack: LoadedPack
  sprite: Sprite
  room: Room
  variant: RoomVariant
  warning: string
}

export type PackRegistry = {
  packs: LoadedPack[]
  byId(id: string): LoadedPack | undefined
  // Finds the pack that can draw the requested person, style and room.
  resolve(selection: Appearance, renderer: RendererId): ResolvedSelection
}

export class PackLoadError extends Error {}

export function isBuiltinAdapter(name: string | undefined): name is BuiltinAdapter {
  return !!name && (builtinAdapters as readonly string[]).includes(name)
}

// Picks the art variant of a room for the selected style (and renderer when given),
// falling back to the first variant that supports the renderer.
export function variantFor(
  room: Room,
  style: string,
  renderer?: RendererId,
): RoomVariant | undefined {
  const exact = room.variants.find(
    (v) => v.style === style && (!renderer || v.renderers[renderer]),
  )
  if (exact) return exact
  if (renderer) {
    const supported = room.variants.find((v) => v.renderers[renderer])
    if (supported) return supported
  }
  return room.variants.find((v) => v.style === style) ?? room.variants[0]
}

// Finds the interaction mapping and label a pack declares for a semantic kind.
export function interactionFor(pack: PackManifest, kind: InteractionKind) {
  return pack.interactions.find((interaction) => interaction.kind === kind)
}

// Builds the registry. Installed packs are listed before the built-in pack so an
// imported pack can replace official art, and an unusable pack is skipped instead
// of breaking the app.
export function buildRegistry(sources: PackSource[]): PackRegistry {
  const packs: LoadedPack[] = []
  const rejected: string[] = []
  const seen = new Set<string>()
  for (const source of sources) {
    const parsed = packSchema.safeParse(source.manifest)
    if (!parsed.success) {
      rejected.push(`${source.id}: ${parsed.error.issues[0]?.message ?? '清单无效'}`)
      continue
    }
    if (parsed.data.id !== source.id) {
      rejected.push(`${source.id}: 清单标识与来源不符`)
      continue
    }
    if (seen.has(parsed.data.id)) {
      rejected.push(`${source.id}: 资源包标识重复`)
      continue
    }
    seen.add(parsed.data.id)
    packs.push({
      id: parsed.data.id,
      kind: source.kind,
      manifest: parsed.data,
      async asset(path: string) {
        const url = source.asset ? await source.asset(path) : `/packs/${source.id}/${path}`
        if (!url) throw new PackLoadError(`资源缺失：${path}`)
        return url
      },
    })
  }
  const tryResolve = (pack: LoadedPack, selection: Appearance, renderer: RendererId) => {
    const sprite = pack.manifest.sprites.find(
      (s) => s.person === selection.person && s.style === selection.style,
    )
    const room = pack.manifest.rooms.find((r) => r.id === selection.room)
    if (!sprite || !room) return undefined
    const variant = variantFor(room, selection.style, renderer)
    if (!sprite.renderers[renderer] || !variant?.renderers[renderer]) return undefined
    // A room variant is drawn for a body type; a mismatched person cannot share it.
    if (variant.body !== sprite.body) return undefined
    return { sprite, room, variant }
  }
  const registry: PackRegistry = {
    packs,
    byId(id) {
      return packs.find((p) => p.id === id)
    },
    resolve(selection, renderer) {
      // The renderer argument selects which payload to look up; the returned
      // selection keeps the renderer the caller asked for in the preference.
      const requested: Appearance = { ...selection, version: 2 }
      const problems: string[] = []
      for (const pack of packs) {
        const found = tryResolve(pack, requested, renderer)
        if (found) return { selection: requested, renderer, pack, ...found, warning: '' }
        const sprite = pack.manifest.sprites.find(
          (s) => s.person === requested.person && s.style === requested.style,
        )
        const room = pack.manifest.rooms.find((r) => r.id === requested.room)
        if (sprite && room) problems.push(`${pack.id} 不支持 ${renderer} 渲染器`)
      }
      // Fall back to the built-in pack's default appearance so a missing external
      // pack never blanks the room. The selection is updated to what is shown.
      const builtin = packs.find((p) => p.kind === 'builtin')
      if (builtin) {
        const fallback: Appearance = { ...defaultAppearance, renderer: selection.renderer }
        const direct = tryResolve(builtin, fallback, renderer)
        if (direct)
          return {
            selection: fallback,
            renderer,
            pack: builtin,
            ...direct,
            warning: '所选资源不可用，已使用官方默认外观。',
          }
        const sprite = builtin.manifest.sprites.find((s) => s.renderers[renderer])
        const room = builtin.manifest.rooms.find((r) =>
          variantFor(r, sprite?.style ?? '', renderer)?.renderers[renderer],
        )
        const variant = room ? variantFor(room, sprite?.style ?? '', renderer) : undefined
        if (sprite && room && variant && variant.body === sprite.body)
          return {
            selection: { version: 2, renderer, person: sprite.person, style: sprite.style, room: room.id },
            renderer,
            pack: builtin,
            sprite,
            room,
            variant,
            warning: '所选资源不可用，已使用官方默认外观。',
          }
      }
      throw new PackLoadError(problems[0] ?? '没有可用资源包。')
    },
  }
  if (rejected.length) console.warn('跳过无效资源包：' + rejected.join('；'))
  return registry
}

// Collects the selectable options across every enabled pack, in priority order.
export function listOptions(registry: PackRegistry) {
  const people = new Map<string, string>()
  const styles = new Map<string, string>()
  const rooms = new Map<string, string>()
  for (const pack of registry.packs) {
    for (const person of pack.manifest.people) if (!people.has(person.id)) people.set(person.id, person.name)
    for (const style of pack.manifest.styles) if (!styles.has(style.id)) styles.set(style.id, style.name)
    for (const room of pack.manifest.rooms) if (!rooms.has(room.id)) rooms.set(room.id, room.name)
  }
  const toList = (map: Map<string, string>) => [...map].map(([id, name]) => ({ id, name }))
  return { people: toList(people), styles: toList(styles), rooms: toList(rooms) }
}

// The action chain is shared, so both renderers fall back the same way.
export function clip2dFor(sprite: Sprite, action: AvatarAction): Clip2d | undefined {
  const two = sprite.renderers['2d']
  if (!two) return undefined
  for (const key of actionChain(action)) {
    const clip = two.clips[key]
    if (clip) return clip
  }
  return two.clips.idle
}

export function clip3dFor(sprite: Sprite, action: AvatarAction) {
  const three = sprite.renderers['3d']
  if (!three) return undefined
  for (const key of actionChain(action)) {
    const exact = three.clips.find((c) => c.name === key)
    if (exact) return exact
    const semantic = three.clips.find((c) => actionOfClipName(c.name) === key)
    if (semantic) return semantic
  }
  return three.clips.find((c) => actionOfClipName(c.name) === 'idle') ?? three.clips[0]
}

export function supportsRenderer(pack: PackManifest, renderer: RendererId) {
  return packSupports(pack, renderer)
}
