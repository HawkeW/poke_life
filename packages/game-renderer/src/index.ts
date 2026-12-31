import * as T from 'three'
export * from './appearance'
export { runPixelHome, paintHome } from './pixelHome'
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
export function runWorld(canvas: HTMLCanvasElement, act: (kind: Interaction) => void, onReturn?: () => void) {
  const scene = new T.Scene()
  const camera = new T.OrthographicCamera(-6, 6, 4, -4, 0.1, 80)
  const renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true })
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
  const { cup, deskGroup, setTime, door } = furnish(indoor)
  setTime(new Date())
  const flower = dailyFlower(indoor)
  const friend = pet(indoor)
  const avatar = human(deskGroup)
  const ray = new T.Raycaster()
  const hint = document.querySelector<HTMLElement>('#speech')!
  const ownPresentation = presentationOwner()
  let action = '',
    until = 0,
    petUntil = 0
  const markers: [HTMLButtonElement, T.Vector3][] = []
  const back = document.querySelector<HTMLElement>('#back')!
  const veil = document.querySelector<HTMLElement>('#veil')!
  let planet: ReturnType<typeof makePlanet>,
    outside = false,
    transition: { start: number; switched: boolean } | null = null
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  const souvenir = makeSouvenir(indoor, deskGroup, friend.head, reduced)
  function marker(label: string, obj: T.Object3D, y: number, kind: Interaction, icon: string) {
    const el = document.createElement('button')
    el.className = 'spot ' + kind
    el.title = label
    el.setAttribute('aria-label', label)
    el.innerHTML = icon
    el.onclick = () => interact(kind)
    document.querySelector<HTMLElement>('#hotspots')!.append(el)
    markers.push([el, obj.localToWorld(new T.Vector3(0, y, 0))])
    return el
  }
  marker('摸摸小橘', friend.cat, 1.55, 'cat', '<span>♡</span>')
  marker(
    '拿起水杯',
    cup,
    0.77,
    'drink',
    '<svg viewBox="0 0 24 24"><path fill="#55baf1" d="M12 1C10 5 4 11 4 15a8 8 0 0 0 16 0C20 11 14 5 12 1"/><path d="M8 15q0 3 3 4" stroke="white" stroke-width="2" fill="none" stroke-linecap="round"/></svg>',
  )
  marker('出门', door.frame, 3.18, 'exit', '出门 <span>↗</span>')
  const keepsake = marker('查看水滴摆件', souvenir.drop, 0.95, 'souvenir', '✦')
  keepsake.hidden = true
  const seatedHead = avatar.person.localToWorld(new T.Vector3(0, 3.73, 0))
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
    if (kind === 'office' && onReturn) { onReturn(); return }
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
  back.onclick = () => onReturn ? onReturn() : interact('office')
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
      for (const [el, pos] of markers) pin(el, pos)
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
  function hit(e: PointerEvent, click = false): Interaction | undefined {
    ray.setFromCamera(new T.Vector2((e.clientX / width) * 2 - 1, 1 - (e.clientY / height) * 2), camera)
    if (outside) return planet.pick(ray, click)
    for (const [obj, key] of [
      [souvenir.drop, 'souvenir'],
      [door.frame, 'exit'],
      [cup, 'drink'],
      [friend.cat, 'cat'],
      [avatar.person, 'person'],
      [flower.pot, 'flower'],
    ] as const) {
      if (obj.visible && ray.intersectObject(obj, true).length) return key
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
      avatar.animate(now / 1000, mode)
      friend.animate(now / 1000, now < petUntil || souvenir.playing)
      souvenir.animate(now)
      keepsake.hidden = !souvenir.drop.visible || souvenir.playing
      cup.visible = mode !== 'drink'
      markers[0][0].classList.toggle('happy', now < petUntil)
      markers[1][0].hidden = !cup.visible
    }
    renderer.render(scene, camera)
  }
  let animation = requestAnimationFrame(frame)
  return {
    goOutside() { interact('exit') },
    dispose() {
      cancelAnimationFrame(animation)
      window.removeEventListener('resize', resize)
      back.onclick = null
      for (const [button] of markers) button.remove()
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
    ownGift() {
      if (!souvenir.playing) souvenir.drop.visible = true
    },
    deliver(done: () => void) {
      if (!outside && !transition) souvenir.play(done)
      else done()
    },
    grow: flower.grow,
    reset,
    show(mode: string, message: string, duration = 2200) {
      action = mode
      until = performance.now() + duration
      if (mode === 'cat') petUntil = until
      hint.textContent = message
      hint.hidden = false
      return ownPresentation(() => {
        until = 0
        action = 'type'
        hint.hidden = true
      })
    },
  }
}
