import { readFile } from 'node:fs/promises'
import * as T from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { expect, test, vi } from 'vitest'
import { animatePerson, loadObjectModel } from './model'

test('loading shared geometry replaces stale accessor bounds before picking', async () => {
  const geometry = new T.BoxGeometry()
  geometry.boundingBox = new T.Box3(new T.Vector3(5, 5, 5), new T.Vector3(6, 6, 6))
  geometry.boundingSphere = new T.Sphere(new T.Vector3(5, 5, 5), 1)
  const gltf = await new GLTFLoader().parseAsync(
    JSON.stringify({ asset: { version: '2.0' }, scene: 0, scenes: [{}] }),
    '',
  )
  const scene = gltf.scene
  const door = new T.Mesh(geometry)
  door.name = 'door'
  scene.add(door, new T.Mesh(geometry))
  const ray = new T.Raycaster(new T.Vector3(0, 0, 2), new T.Vector3(0, 0, -1))
  expect(ray.intersectObject(door)).toHaveLength(0)
  const compute = vi.spyOn(geometry, 'computeBoundingBox')
  const loader = vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockResolvedValue(gltf)
  try {
    const model = await loadObjectModel('test.glb')
    expect(compute).toHaveBeenCalledTimes(1)
    expect(ray.intersectObject(model.nodes.get('door')!).length).toBeGreaterThan(0)
  } finally {
    loader.mockRestore()
  }
})

test('expired or cancelled reactions return to idle and repeated frames do not restart clips', () => {
  const root = new T.Group()
  const mixer = new T.AnimationMixer(root)
  const idle = new T.AnimationClip('idle-Loop', 4, [])
  const cat = new T.AnimationClip('cat', 1, [])
  const animate = animatePerson({
    root,
    mixer,
    nodes: new Map(),
    clips: new Map([
      [idle.name, idle],
      [cat.name, cat],
    ]),
  })
  for (const duration of [0.35, 0.05]) {
    animate('cat', duration)
    animate('cat', 0.05)
    expect(mixer.clipAction(cat).time).toBeCloseTo(duration + 0.05)
    animate('', 0.3)
    expect(mixer.clipAction(idle).getEffectiveWeight()).toBe(1)
    expect(mixer.clipAction(cat).getEffectiveWeight()).toBe(0)
  }
  animate('drink', 0.3)
  expect(mixer.clipAction(idle).isRunning()).toBe(true)
})

test.each([true, false])(
  'gift follows ownership, replay and pack changes (reduced=%s)',
  async (reduced) => {
    // shapes.ts prepares a shared canvas texture for shadows at import time.
    vi.stubGlobal('document', {
      createElement: () => ({
        getContext: () => ({
          createRadialGradient: () => ({ addColorStop() {} }),
          fillRect() {},
        }),
      }),
    })
    const { makeSouvenir } = await import('./souvenir').finally(() => vi.unstubAllGlobals())
    const room = new T.Group()
    const desk = new T.Group()
    const model = new T.Group()
    model.scale.set(2, 3, 4)
    room.add(desk, model)
    const gift = makeSouvenir(room, desk, new T.Group(), reduced)
    gift.bind(model)
    expect(model.visible).toBe(false)
    gift.own(true)
    expect(model.visible).toBe(true)
    expect(gift.drop.visible).toBe(false)
    const done = vi.fn()
    gift.play(done)
    if (!reduced) {
      expect(model.visible).toBe(false)
      expect(gift.available).toBe(false)
      gift.animate(performance.now() + 1800)
      expect(model.visible).toBe(true)
      expect(gift.available).toBe(false)
      gift.animate(performance.now() + 2500)
    }
    expect(done).toHaveBeenCalledOnce()
    expect(model.scale.toArray()).toEqual([2, 3, 4])
    expect(gift.available).toBe(true)
    gift.bind()
    expect(gift.drop.visible).toBe(true)
    expect(model.visible).toBe(false)
    gift.own(false)
    expect(gift.available).toBe(false)
    expect(gift.drop.visible).toBe(false)
  },
)

// Same orthographic camera and four-pixel sampling grid as the e8841c4
// review. Use the real parser and door triangles, stubbing only image decode
// and the network handoff to loadObjectModel.
test.each(['sunset', 'moon'])(
  '%s door picks match actual vertices',
  async (theme) => {
    const bytes = await readFile(
      new URL(`../../../apps/desktop/public/packs/official/models/room-${theme}.glb`, import.meta.url),
    )
    const camera = new T.OrthographicCamera(
      (-0.584 * 9.87 * 1280) / 860,
      (0.416 * 9.87 * 1280) / 860,
      0.518 * 9.87,
      -0.482 * 9.87,
      0.1,
      80,
    )
    const focus = new T.Vector3(0, 1.48, 0)
    camera.position.setFromSphericalCoords(22, Math.PI / 2 - 0.51, 0.69).add(focus)
    camera.lookAt(focus)
    camera.updateMatrixWorld()
    const ray = new T.Raycaster()
    function hits(door: T.Object3D) {
      const points = []
      for (let y = 0; y < 860; y += 4) {
        for (let x = 0; x < 1280; x += 4) {
          ray.setFromCamera(new T.Vector2(x / 640 - 1, 1 - y / 430), camera)
          if (ray.intersectObject(door, true).length) points.push(y * 1280 + x)
        }
      }
      return points
    }
    vi.stubGlobal('self', globalThis)
    vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1 }))
    try {
      const gltf = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
      gltf.scene.updateMatrixWorld(true)
      const raw = hits(gltf.scene.getObjectByName('door')!)
      const shell = gltf.scene.getObjectByName('room')!
      expect(new T.Box3().setFromObject(shell, true).min.y).toBeCloseTo(-0.5)
      vi.spyOn(GLTFLoader.prototype, 'loadAsync').mockResolvedValueOnce(gltf)
      const room = await loadObjectModel('room.glb')
      room.root.updateMatrixWorld(true)
      const target = room.nodes.get('door')!
      const actual = hits(target)
      target.traverse((object) => {
        if (object instanceof T.Mesh) {
          object.geometry.computeBoundingBox()
          object.geometry.computeBoundingSphere()
        }
      })
      const reference = hits(target)
      console.log(theme, 'raw / runtime / vertex reference', raw.length, actual.length, reference.length)
      expect(reference).toHaveLength(2219)
      expect(raw).toEqual(reference)
      expect(actual).toEqual(reference)
      expect(actual).toContain(408 * 1280 + 1136)
    } finally {
      vi.restoreAllMocks()
      vi.unstubAllGlobals()
    }
  },
  15000,
)
