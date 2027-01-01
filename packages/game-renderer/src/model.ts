import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { actionChain, actionOfClipName, type AvatarAction } from '@poke-life/contracts'

// A packed 3D asset is a GLB with named animation clips (people) and named
// anchor nodes (people, rooms, furniture). The loader keeps all of them so the
// pack manifest can refer to them by name.
export type PersonModel = {
  root: T.Group
  mixer: T.AnimationMixer
  clips: Map<string, T.AnimationClip>
  nodes: Map<string, T.Object3D>
}

export type ObjectModel = {
  root: T.Group
  nodes: Map<string, T.Object3D>
  animations: T.AnimationClip[]
}

export async function loadGlb(
  url: string,
): Promise<{ scene: T.Group; animations: T.AnimationClip[]; nodes: Map<string, T.Object3D> }> {
  const gltf = await new GLTFLoader().loadAsync(url)
  const root = new T.Group()
  root.add(gltf.scene)
  const nodes = new Map<string, T.Object3D>()
  const checked = new Set<T.BufferGeometry>()
  root.traverse((object) => {
    if (object.name && !nodes.has(object.name)) nodes.set(object.name, object)
    // GLTFLoader trusts accessor extrema. A stale box or sphere rejects real
    // ray hits before triangle testing. Scan shared geometry once at load.
    if (object instanceof T.Mesh || object instanceof T.Line || object instanceof T.Points) {
      const geometry = object.geometry
      if (!geometry.hasAttribute('position') || checked.has(geometry)) return
      checked.add(geometry)
      geometry.computeBoundingBox()
      geometry.computeBoundingSphere()
    }
  })
  return { scene: root, animations: gltf.animations, nodes }
}

export async function loadPersonModel(url: string): Promise<PersonModel> {
  const loaded = await loadGlb(url)
  const mixer = new T.AnimationMixer(loaded.scene)
  const clips = new Map<string, T.AnimationClip>()
  for (const clip of loaded.animations) clips.set(clip.name, clip)
  return { root: loaded.scene, mixer, clips, nodes: loaded.nodes }
}

export async function loadObjectModel(url: string): Promise<ObjectModel> {
  const loaded = await loadGlb(url)
  return { root: loaded.scene, nodes: loaded.nodes, animations: loaded.animations }
}

// The action that is currently cross-fading out. Without this the mixer keeps
// every clip that was ever started at full weight and blends them all together.
const outgoing = new WeakMap<PersonModel, T.AnimationAction>()

function crossFade(model: PersonModel, clip: T.AnimationClip) {
  const next = model.mixer.clipAction(clip)
  const previous = outgoing.get(model)
  if (previous && previous !== next) previous.fadeOut(0.2)
  next.reset().fadeIn(0.2).play()
  outgoing.set(model, next)
}

// Picks the clip for an action along the shared fallback chain, then plays it.
export function playAction(model: PersonModel, chain: readonly AvatarAction[]) {
  const find = (action: AvatarAction) =>
    model.clips.get(action) ??
    model.clips.get(`${action}-Loop`) ??
    [...model.clips.values()].find((clip) => actionOfClipName(clip.name) === action)
  for (const key of chain) {
    const clip = find(key)
    if (!clip) continue
    crossFade(model, clip)
    return clip.name
  }
  const first = model.clips.values().next().value
  if (!first) return undefined
  crossFade(model, first)
  return first.name
}

// Anchor nodes are declared by the pack, so a model can be placed by name.
export function anchorNode(model: PersonModel | ObjectModel, name: string): T.Object3D | undefined {
  return model.nodes.get(name)
}

// An expired or cancelled presentation passes an empty mode. The mixer
// repeats actions until explicitly switched, including one-off feedback.
export function animatePerson(model: PersonModel) {
  let current: AvatarAction = 'idle'
  playAction(model, actionChain(current))
  return (mode: string, dt: number) => {
    const next = actionOfClipName(mode) ?? 'idle'
    if (next !== current) {
      current = next
      playAction(model, actionChain(next))
    }
    model.mixer.update(dt)
  }
}
