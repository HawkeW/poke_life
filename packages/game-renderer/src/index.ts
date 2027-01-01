import * as T from 'three'
import type { Appearance, PackManifest } from '@poke-life/contracts'
export * from './appearance'
export * from './packs'
export * from './adapter'
export { runPixelHome, paintHome } from './pixelHome'
import { officialRegistry } from './appearance.js'
import {
  loadObjectModel,
  loadPersonModel,
  animatePerson,
  type ObjectModel,
  type PersonModel,
} from './model.js'
import {
  interactionFor,
  isBuiltinAdapter,
  type FurnitureSlotDef,
  type PackRegistry,
  type Room,
} from './packs.js'
import type { WorldAdapter } from './adapter.js'
import { presentationOwner } from './presentation.js'
import { pinch } from './pinch.js'
import { furnish, dailyFlower } from './room.js'
import { makeSouvenir } from './souvenir.js'
import { pet, human } from './actors.js'
import { makePlanet } from './planet.js'

export type Interaction =
  | 'souvenir'
  | 'cat'
  | 'drink'
  | 'exit'
  | 'person'
  | 'flower'
  | 'office'
  | 'walk'
  | 'surface'
  | 'sea'
  | 'travel'
export type Avatar = { person: T.Object3D; animate(t: number, mode: string, dt?: number): void }
export type WorldOptions = {
  registry?: PackRegistry
  appearance?: Appearance
}

type MarkerKind = 'cat' | 'drink' | 'exit' | 'souvenir'
type ReplacedFurniture = { slot: FurnitureSlotDef; model: ObjectModel; node?: T.Object3D }

const MARKER_SPECS: { kind: MarkerKind; fallback: string; y: number; icon: string }[] = [
  { kind: 'cat', fallback: '摸摸小橘', y: 1.55, icon: '<span>♡</span>' },
  {
    kind: 'drink',
    fallback: '拿起水杯',
    y: 0.77,
    icon: '<svg viewBox="0 0 24 24"><path fill="#55baf1" d="M12 1C10 5 4 11 4 15a8 8 0 0 0 16 0C20 11 14 5 12 1"/><path d="M8 15q0 3 3 4" stroke="white" stroke-width="2" fill="none" stroke-linecap="round"/></svg>',
  },
  { kind: 'exit', fallback: '出门', y: 3.18, icon: '' },
  { kind: 'souvenir', fallback: '查看水滴摆件', y: 0.95, icon: '✦' },
]

export function runWorld(
  canvas: HTMLCanvasElement,
  act: (kind: Interaction) => void,
  onReturn?: () => void,
  options: WorldOptions = {},
): WorldAdapter {
  const registry = options.registry ?? officialRegistry()
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-6, 6, 4, -4, 0.1, 80)
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true })
  canvas.dataset.renderer = '3d'
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = T.PCFSoftShadowMap
  scene.add(new T.HemisphereLight(0xfffdf8, 0xffe4df, 1.94))
  const sun = new T.DirectionalLight(0xffebc2, 2.04)
  sun.position.set(5, 9, 4)
  sun.castShadow = true
  const mobile = matchMedia('(pointer:coarse)').matches
  const shadowSize = mobile ? 1024 : 2048
  sun.shadow.mapSize.set(shadowSize, shadowSize)
  Object.assign(sun.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.2, far: 30 })
  sun.shadow.normalBias = 0.016
  sun.shadow.bias = -0.00035
  scene.add(sun)
  const light = new T.DirectionalLight(0xfffae5, 0.85)
  light.position.set(-5, 4, 1)
  scene.add(light)
  const indoor = new T.Group(),
    outdoor = new T.Group()
  scene.add(indoor, outdoor)
  outdoor.visible = false
  // The procedural 3D scene is the bundled `office-v1` / `human-v1` adapter. A
  // pack can keep it (builtin) or replace the room, person and furniture slots
  // with GLB models declared in the same manifest.
  const procedural = new T.Group()
  indoor.add(procedural)
  const { cup, deskGroup, setTime, door } = furnish(procedural)
  setTime(new Date())
  const flower = dailyFlower(indoor)
  const friend = pet(procedural)
  const seat = new T.Group()
  seat.rotation.y = 0.46
  indoor.add(seat)
  const builtinHuman = human(seat)
  const builtinAvatar: Avatar = {
    person: builtinHuman.person,
    animate: (t, mode) => builtinHuman.animate(t, mode),
  }
  let avatar: Avatar = builtinAvatar
  let seatedHead = avatar.person.localToWorld(new T.Vector3(0, 3.73, 0))
  let packedModel: PersonModel | undefined
  const glbRoomRoot = new T.Group()
  const furnitureRoot = new T.Group()
  indoor.add(glbRoomRoot, furnitureRoot)
  const replacedSlots = new Map<string, ReplacedFurniture>()
  const replacedKinds = new Set<string>()
  let currentPack: PackManifest | undefined
  let currentRoom: Room | undefined
  let currentRoomModel: ObjectModel | undefined
  let appearanceRevision = 0
  let disposed = false
  const ray = new T.Raycaster()
  const hint = document.querySelector<HTMLElement>('#speech')!
  const ownPresentation = presentationOwner()
  let action = '',
    until = 0,
    petUntil = 0
  const back = document.querySelector<HTMLElement>('#back')!
  const veil = document.querySelector<HTMLElement>('#veil')!
  let planet: ReturnType<typeof makePlanet>,
    outside = false,
    transition: { start: number; switched: boolean } | null = null
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const souvenir = makeSouvenir(indoor, deskGroup, friend.head, reduced)

  const markers: { el: HTMLButtonElement; kind: MarkerKind; y: number }[] = []
  for (const spec of MARKER_SPECS) {
    const el = document.createElement('button')
    el.className = 'spot ' + spec.kind
    el.innerHTML = spec.icon
    el.title = spec.fallback
    el.setAttribute('aria-label', spec.fallback)
    el.onclick = () => interact(spec.kind)
    document.querySelector<HTMLElement>('#hotspots')!.append(el)
    markers.push({ el, kind: spec.kind, y: spec.y })
  }
  const markerEl = (kind: MarkerKind) => markers.find((m) => m.kind === kind)!.el

  function applyPackLabels(pack: PackManifest) {
    for (const marker of markers) {
      const label =
        interactionFor(pack, marker.kind)?.label ??
        MARKER_SPECS.find((s) => s.kind === marker.kind)!.fallback
      marker.el.title = label
      marker.el.setAttribute('aria-label', label)
      if (marker.kind === 'exit') marker.el.textContent = label + ' ↗'
    }
  }

  function visibleInScene(object: T.Object3D) {
    let node: T.Object3D | null = object
    while (node) {
      if (!node.visible) return false
      node = node.parent
    }
    return true
  }

  // An interaction can point at a replaced GLB furniture slot; otherwise the
  // builtin procedural object is the target. This keeps pack mapping data-driven.
  function slotForKind(kind: Interaction): FurnitureSlotDef | undefined {
    const slotId = currentPack ? interactionFor(currentPack, kind)?.slot : undefined
    if (!slotId) return undefined
    return (
      currentRoom?.furniture.find((f) => f.id === slotId) ??
      currentPack?.rooms.flatMap((r) => r.furniture).find((f) => f.id === slotId)
    )
  }
  function replacedForKind(kind: Interaction) {
    const slot = slotForKind(kind)
    if (slot) return replacedSlots.get(slot.id)
    if (kind === 'souvenir')
      return [...replacedSlots.values()].find((item) => item.slot.kind === 'souvenir')
  }
  function markerPosition(kind: MarkerKind): T.Vector3 | undefined {
    if (kind === 'souvenir' && !souvenir.available) return undefined
    const replaced = replacedForKind(kind)
    if (replaced) {
      const anchor = replaced.node ?? replaced.model.root
      return anchor.getWorldPosition(new T.Vector3()).add(new T.Vector3(0, 0.55, 0))
    }
    const interaction = currentPack ? interactionFor(currentPack, kind) : undefined
    const roomNode = interaction?.node ? currentRoomModel?.nodes.get(interaction.node) : undefined
    if (roomNode) return roomNode.getWorldPosition(new T.Vector3()).add(new T.Vector3(0, 0.55, 0))
    if (!procedural.visible) {
      // A GLB room without a replacement for this slot places the hotspot from
      // the pack's declared 3D furniture position when one exists.
      const slot = slotForKind(kind)
      const pos = slot?.renderers['3d']?.position
      if (pos && !slot?.renderers['3d']?.builtin) return new T.Vector3(pos[0], pos[1] + 0.55, pos[2])
      return undefined
    }
    const target =
      kind === 'cat' ? friend.cat : kind === 'drink' ? cup : kind === 'exit' ? door.frame : souvenir.drop
    if (!visibleInScene(target)) return undefined
    const y = kind === 'exit' ? 3.18 : kind === 'cat' ? 1.55 : kind === 'drink' ? 0.77 : 0.95
    return target.localToWorld(new T.Vector3(0, y, 0))
  }
  function rayTarget(kind: Interaction): T.Object3D | undefined {
    if (kind === 'souvenir' && !souvenir.available) return undefined
    const replaced = replacedForKind(kind)
    if (replaced) return replaced.node ?? replaced.model.root
    const interaction = currentPack ? interactionFor(currentPack, kind) : undefined
    const roomNode = interaction?.node ? currentRoomModel?.nodes.get(interaction.node) : undefined
    if (roomNode) return roomNode
    if (!procedural.visible) return undefined
    switch (kind) {
      case 'souvenir':
        return souvenir.drop.visible ? souvenir.drop : undefined
      case 'exit':
        return door.frame
      case 'drink':
        return cup.visible ? cup : undefined
      case 'cat':
        return friend.cat.visible ? friend.cat : undefined
      case 'flower':
        return flower.pot.visible ? flower.pot : undefined
      default:
        return undefined
    }
  }

  let az = 0.69,
    alt = 0.51,
    zoom = 1
  let azGoal = az,
    altGoal = alt,
    zoomGoal = zoom
  let width: number, height: number
  function pin(el: HTMLElement, pos: T.Vector3) {
    const { x, y } = pos.clone().project(camera)
    el.style.left = ((x + 1) * width) / 2 + 'px'
    el.style.top = ((1 - y) * height) / 2 + 'px'
  }
  function reset() {
    azGoal = outside ? planet.center(az) : 0.69
    altGoal = outside ? 0.124 : 0.51
    zoomGoal = 1
  }
  function interact(kind: Interaction) {
    if (transition || souvenir.playing) return
    if (kind === 'office' && onReturn) {
      onReturn()
      return
    }
    if (kind === 'walk') {
      azGoal = planet.center(az)
      return
    }
    if (kind !== 'exit' && kind !== 'office') return act(kind)
    planet ??= makePlanet(outdoor)
    until = 0
    hint.hidden = true
    transition = { start: performance.now(), switched: false }
    document.body.classList.add('travelling')
    act('travel')
  }
  back.onclick = () => (onReturn ? onReturn() : interact('office'))
  function travel(now: number) {
    if (!transition) return
    const p = Math.min(1, (now - transition.start) / (reduced ? 80 : 970))
    veil.style.opacity = String(Math.min(1, (1 - Math.abs(2 * p - 1)) * 1.42))
    if (p >= 0.5 && !transition.switched) {
      transition.switched = true
      outside = !outside
      outdoor.visible = outside
      indoor.visible = !outside
      back.hidden = !outside
      document.body.classList.toggle('outdoors', outside)
      canvas.setAttribute(
        'aria-label',
        outside
          ? '小星球，拖动旋转，点击草地散步，点击小屋回办公室'
          : '小满的 3D 工位，拖动转动视角，滚轮缩放',
      )
      if (outside) planet.arrive()
      reset()
      az = azGoal
      alt = altGoal
      zoom = zoomGoal
      project()
    }
    door.hinge.rotation.y = outside ? 0 : -1.19 * Math.sin(Math.PI * p)
    if (p >= 1) {
      transition = null
      document.body.classList.remove('travelling')
    }
  }
  function project() {
    const mobile = width < 720
    const size =
      (outside
        ? Math.max(10.16, ((mobile ? 9.13 : 12.94) * height) / width)
        : Math.max(9.87, ((mobile ? 10.35 : 13.1) * height) / width)) / zoom
    const offset = mobile ? 0 : Math.max(0, Math.min(0.084, (width - 740) / 5200))
    camera.left = (-(0.5 + offset) * size * width) / height
    camera.right = ((0.5 - offset) * size * width) / height
    const shift = mobile ? 0.064 : 0.018
    camera.top = size * (0.5 + shift)
    camera.bottom = size * (-0.5 + shift)
    const focus = new T.Vector3(0, outside ? 0.35 : 1.48, 0)
    camera.position.setFromSphericalCoords(22, Math.PI / 2 - alt, outside ? 0 : az).add(focus)
    camera.lookAt(focus)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    if (!outside) {
      for (const marker of markers) {
        const pos = markerPosition(marker.kind)
        marker.el.hidden = !pos
        if (pos) pin(marker.el, pos)
      }
      pin(hint, seatedHead)
    }
  }
  function resize() {
    width = innerWidth
    height = innerHeight
    renderer.setPixelRatio(
      Math.min(mobile ? 1.5 : 1.8, devicePixelRatio, Math.sqrt(3800000 / (width * height))),
    )
    renderer.setSize(width, height, false)
    project()
  }
  resize()
  window.addEventListener('resize', resize)

  let start: { x: number; y: number; az: number; alt: number } | null = null
  function intersects(target?: T.Object3D) {
    return target && visibleInScene(target) && ray.intersectObject(target, true).length > 0
  }
  function hit(e: PointerEvent, click = false): Interaction | undefined {
    ray.setFromCamera(new T.Vector2((e.clientX / width) * 2 - 1, 1 - (e.clientY / height) * 2), camera)
    if (outside) return planet.pick(ray, click)
    for (const kind of ['souvenir', 'exit', 'drink', 'cat', 'person', 'flower'] as const) {
      // Always pick the displayed avatar, even when an external pack also
      // supplies an extra person interaction node in the room.
      if (kind === 'person' && intersects(avatar.person)) return kind
      if (intersects(rayTarget(kind))) return kind
    }
  }
  const gesture = pinch()
  canvas.onpointerdown = (e) => {
    if (transition) return
    if (e.pointerType === 'touch') {
      canvas.setPointerCapture(e.pointerId)
      if (gesture.down(e.pointerId, e.clientX, e.clientY, zoomGoal)) {
        start = null
        return
      }
    }
    if (!e.isPrimary) return
    azGoal = az
    altGoal = alt
    start = { x: e.clientX, y: e.clientY, az, alt }
    canvas.setPointerCapture(e.pointerId)
  }
  canvas.onpointermove = (e) => {
    if (e.pointerType === 'touch') {
      const size = gesture.move(e.pointerId, e.clientX, e.clientY)
      if (size !== undefined) zoomGoal = size
      if (gesture.active || !start) return
    }
    if (!start) {
      canvas.style.cursor = hit(e) ? 'pointer' : 'grab'
      return
    }
    canvas.style.cursor = 'grabbing'
    const dx = e.clientX - start.x,
      dy = e.clientY - start.y
    azGoal = outside
      ? start.az + (dx * 6.8) / Math.min(width, height)
      : T.MathUtils.clamp(start.az - dx * 0.005, 0.045, 1.51)
    altGoal = outside
      ? T.MathUtils.clamp(start.alt + dy * 0.004, -0.28, 0.83)
      : T.MathUtils.clamp(start.alt + dy * 0.004, 0.24, 1.07)
  }
  canvas.onpointercancel = (e) => {
    gesture.up(e.pointerId)
    start = null
  }
  canvas.onpointerup = (e) => {
    if (gesture.up(e.pointerId)) return
    if (start && Math.hypot(start.x - e.clientX, start.y - e.clientY) < 6) {
      const key = hit(e, true)
      if (key) interact(key)
    }
    start = null
    canvas.style.cursor = 'grab'
  }
  canvas.onwheel = (e) => {
    e.preventDefault()
    zoomGoal = T.MathUtils.clamp(zoomGoal * Math.exp(-0.001 * e.deltaY), 0.77, 1.6)
  }
  let prev = 0
  function frame(now: number) {
    animation = requestAnimationFrame(frame)
    if (document.hidden || now - prev < 32) return
    const dt = Math.min(0.125, (now - prev) / 1000)
    prev = now
    if (transition) travel(now)
    if (Math.abs(azGoal - az) + Math.abs(altGoal - alt) + Math.abs(zoomGoal - zoom) > 0.0001) {
      az += (azGoal - az) * 0.19
      alt += (altGoal - alt) * 0.19
      zoom += (zoomGoal - zoom) * 0.19
      project()
    }
    const mode = now < until ? action : ''
    hint.hidden = !mode
    if (outside) {
      planet.animate(now / 1000, dt, mode, az)
      if (mode) {
        const pos = planet.head.getWorldPosition(new T.Vector3())
        hint.hidden = pos.dot(camera.position) < 0
        pin(hint, pos)
      }
    } else {
      avatar.animate(now / 1000, mode, dt)
      friend.animate(now / 1000, now < petUntil || souvenir.playing)
      souvenir.animate(now)
      cup.visible = !replacedKinds.has('cup') && mode !== 'drink'
      markerEl('cat').classList.toggle('happy', now < petUntil)
    }
    renderer.render(scene, camera)
  }

  function disposeGroup(group: T.Group) {
    for (const child of [...group.children]) {
      group.remove(child)
    }
  }

  // Applies a 3D selection. Remote assets are fully loaded before anything in the
  // scene changes, so a broken pack keeps the previous usable picture.
  async function setAppearance(value: Appearance): Promise<string> {
    const request = ++appearanceRevision
    let resolved
    try {
      resolved = registry.resolve(value, '3d')
    } catch (error) {
      return error instanceof Error ? error.message : '没有可用资源包。'
    }
    const sprite = resolved.sprite
    const three = sprite.renderers['3d']
    const roomThree = resolved.variant.renderers['3d']
    if (!three || !roomThree) return '所选资源没有 3D 资源。'
    if (!three.file && !isBuiltinAdapter(three.builtin)) return '人物 3D 适配器不可用。'
    if (!roomThree.file && !isBuiltinAdapter(roomThree.builtin)) return '房间 3D 适配器不可用。'
    try {
      let personModel: PersonModel | undefined
      if (three.file) personModel = await loadPersonModel(await resolved.pack.asset(three.file))
      let loadedRoom: ObjectModel | undefined
      if (roomThree.file) loadedRoom = await loadObjectModel(await resolved.pack.asset(roomThree.file))
      const furniture: { slot: FurnitureSlotDef; model: ObjectModel; node?: T.Object3D }[] = []
      for (const slot of resolved.room.furniture) {
        const furniture3d = slot.renderers['3d']
        if (!furniture3d?.file) continue
        const model = await loadObjectModel(await resolved.pack.asset(furniture3d.file))
        const node = furniture3d.node ? model.nodes.get(furniture3d.node) : undefined
        furniture.push({ slot, model, node })
      }
      if (disposed || request !== appearanceRevision) return resolved.warning
      // Person
      if (packedModel) {
        seat.remove(packedModel.root)
        packedModel.mixer.stopAllAction()
        packedModel = undefined
      }
      if (personModel) {
        builtinAvatar.person.visible = false
        packedModel = personModel
        personModel.root.position.set(-0.64, 0, -0.26)
        seat.add(personModel.root)
        const animate = animatePerson(personModel)
        avatar = {
          person: personModel.root,
          animate: (_t, mode, dt) => animate(mode, dt ?? 1 / 60),
        }
        const head = personModel.nodes.get('head') ?? personModel.nodes.get('root')
        seatedHead = head
          ? head.getWorldPosition(new T.Vector3()).add(new T.Vector3(0, 2.2, 0))
          : personModel.root.localToWorld(new T.Vector3(0, 2.2, 0))
      } else {
        builtinAvatar.person.visible = true
        avatar = builtinAvatar
        seatedHead = builtinAvatar.person.localToWorld(new T.Vector3(0, 3.73, 0))
      }
      // Room
      disposeGroup(glbRoomRoot)
      currentRoomModel = loadedRoom
      if (loadedRoom) {
        glbRoomRoot.add(loadedRoom.root)
        procedural.visible = false
      } else {
        procedural.visible = true
      }
      // Furniture slots
      disposeGroup(furnitureRoot)
      replacedSlots.clear()
      replacedKinds.clear()
      for (const item of furniture) {
        const placement = item.slot.renderers['3d']!
        item.model.root.position.set(...placement.position)
        if (placement.rotation) item.model.root.rotation.set(...placement.rotation)
        if (placement.scale) item.model.root.scale.set(...placement.scale)
        furnitureRoot.add(item.model.root)
        replacedSlots.set(item.slot.id, { slot: item.slot, model: item.model, node: item.node })
        replacedKinds.add(item.slot.kind)
      }
      friend.cat.visible = !replacedKinds.has('cat')
      flower.potBody.visible = !replacedKinds.has('plant')
      // The stem keeps growing on a GLB pot; with neither pot it would float.
      flower.pot.visible = procedural.visible || replacedKinds.has('plant')
      deskGroup.visible = !replacedKinds.has('desk')
      currentPack = resolved.pack.manifest
      currentRoom = resolved.room
      // A room interaction node can be a shared anchor (even the whole
      // room). Only a dedicated souvenir slot belongs to the presentation.
      const gift = furniture.find((item) => item.slot.kind === 'souvenir')
      const cat = rayTarget('cat')
      souvenir.bind(gift?.model.root, cat === friend.cat ? undefined : cat, gift?.node)
      applyPackLabels(resolved.pack.manifest)
      canvas.dataset.pack = resolved.pack.id
      canvas.dataset.person = resolved.selection.person
      canvas.dataset.style = resolved.selection.style
      canvas.dataset.room = resolved.selection.room
      project()
      return resolved.warning
    } catch {
      return '模型或资源无法读取，保留上次可用的画面。'
    }
  }

  let animation = requestAnimationFrame(frame)
  return {
    renderer: '3d' as const,
    setAppearance,
    goOutside() {
      interact('exit')
    },
    dispose() {
      disposed = true
      appearanceRevision++
      cancelAnimationFrame(animation)
      window.removeEventListener('resize', resize)
      back.onclick = null
      back.hidden = true
      document.body.classList.remove('outdoors', 'travelling')
      for (const marker of markers) marker.el.remove()
      packedModel?.mixer.stopAllAction()
      scene.traverse((object) => {
        if (object instanceof T.Mesh) {
          object.geometry.dispose()
          const materials: T.Material[] = Array.isArray(object.material)
            ? object.material
            : [object.material]
          for (const mat of materials) {
            if ('map' in mat && mat.map instanceof T.Texture) mat.map.dispose()
            mat.dispose()
          }
        }
      })
      renderer.dispose()
    },
    setTime,
    ownGift(owned = true) {
      souvenir.own(owned)
      project()
    },
    deliver(done: () => void) {
      if (outside || transition) return done()
      souvenir.play(() => {
        project()
        done()
      })
      project()
    },
    grow: flower.grow,
    reset,
    show(mode: string, message: string, duration = 2200) {
      action = mode
      until = performance.now() + duration
      petUntil = mode === 'cat' ? until : 0
      hint.textContent = message
      hint.hidden = false
      return ownPresentation(() => {
        until = 0
        petUntil = 0
        hint.hidden = true
      })
    },
  } satisfies WorldAdapter
}
