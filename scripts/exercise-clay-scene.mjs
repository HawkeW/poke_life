// Original Poke Life exercise props. Claymation 1.5.0 MIT, see vendor license.
import * as THREE from 'three'
import { piece, sd, setupRenderer } from './vendor/claymation/claykit.js'
const canvas = document.querySelector('canvas'),
  renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, preserveDrawingBuffer: true })
renderer.setSize(320, 240, false)
renderer.setClearColor(0, 0)
setupRenderer(renderer)
const scene = new THREE.Scene(),
  camera = new THREE.OrthographicCamera(-1.45, 1.45, 1.08, -1.08, 0.1, 40)
camera.position.set(2.3, 2.5, 5.6)
camera.lookAt(0, 0.55, 0)
scene.add(new THREE.AmbientLight(0xfff2d6, 2))
const key = new THREE.DirectionalLight(0xffffff, 3)
key.position.set(-3, 5, 4)
scene.add(key)
const fill = new THREE.DirectionalLight(0xcfe6ca, 1.5)
fill.position.set(3, 2, -3)
scene.add(fill)
let group
function sculpt(shape, bounds, color, seed = 1) {
  return piece(shape, bounds, color, {
    detail: 26,
    seed,
    lumps: 0.8,
    dents: 2,
    material: { hand: 1, shine: 0.15, prints: 0.7 },
  })
}
function shoe(side, angle) {
  const pivot = new THREE.Group()
  pivot.position.set(side * 0.48, 0.05, -0.55)
  pivot.rotation.x = -angle
  const shoe = sculpt(
    sd.ellipsoid(0, 0.17, 0.53, 0.31, 0.21, 0.68),
    [-0.4, -0.1, -0.22, 0.4, 0.46, 1.3],
    side < 0 ? 0x80a666 : 0xd6a16b,
    side < 0 ? 12 : 21,
  )
  pivot.add(shoe)
  const sole = sculpt(
    sd.box(0, 0.03, 0.51, 0.3, 0.07, 0.61, 0.05),
    [-0.4, -0.1, -0.2, 0.4, 0.2, 1.25],
    0xf6e5bd,
    5,
  )
  pivot.add(sole)
  const cuff = sculpt(
    sd.ellipsoid(0, 0.33, 0.05, 0.24, 0.11, 0.27),
    [-0.32, 0.18, -0.3, 0.32, 0.5, 0.4],
    0xfff2ce,
    3,
  )
  pivot.add(cuff)
  group.add(pivot)
}
function hand(openness) {
  const palm = sculpt(
    sd.box(0, 0.03, 0, 0.37, 0.45, 0.13, 0.12),
    [-0.5, -0.55, -0.23, 0.5, 0.6, 0.23],
    0xe9b27e,
    4,
  )
  group.add(palm)
  for (let i = 0; i < 4; i++) {
    const finger = new THREE.Group()
    finger.position.set((i - 1.5) * 0.19, 0.41, 0)
    finger.rotation.x = (1 - openness) * 1.5
    const length = [0.36, 0.5, 0.46, 0.35][i]
    finger.add(
      sculpt(
        sd.capsule([0, 0, 0], [0, length, 0], 0.09, 0.075),
        [-0.13, -0.12, -0.13, 0.13, length + 0.13, 0.13],
        0xf1c18d,
        10 + i,
      ),
    )
    const tip = new THREE.Group()
    tip.position.y = length
    tip.rotation.x = (1 - openness) * 1.5
    tip.add(
      sculpt(
        sd.capsule([0, 0, 0], [0, 0.18, 0], 0.075, 0.065),
        [-0.12, -0.1, -0.12, 0.12, 0.29, 0.12],
        0xf1c18d,
        20 + i,
      ),
    )
    finger.add(tip)
    group.add(finger)
  }
  const thumb = new THREE.Group()
  thumb.position.set(-0.32, -0.1, 0.04)
  thumb.rotation.z = -0.8 + openness * 1.4
  thumb.rotation.y = (1 - openness) * -0.7
  thumb.add(
    sculpt(
      sd.capsule([0, 0, 0], [-0.25, 0.3, 0.06], 0.12, 0.09),
      [-0.4, -0.15, -0.15, 0.15, 0.5, 0.24],
      0xe9b27e,
      33,
    ),
  )
  group.add(thumb)
  group.position.y = 0.55
  group.rotation.y = -0.15
}
function flower(open) {
  const stem = sculpt(
    sd.capsule([0, 0, 0], [0, 0.55, 0], 0.08, 0.065),
    [-0.15, -0.1, -0.15, 0.15, 0.65, 0.15],
    0x78975c,
    8,
  )
  group.add(stem)
  for (let i = 0; i < 6; i++) {
    const petal = new THREE.Group()
    petal.rotation.y = (i * Math.PI) / 3
    petal.position.y = 0.5
    const leaf = new THREE.Group()
    leaf.rotation.x = 0.15 + open * 1.1
    leaf.add(
      sculpt(
        sd.ellipsoid(0, 0.37, 0, 0.2, 0.48, 0.12),
        [-0.29, -0.2, -0.2, 0.29, 0.96, 0.2],
        i % 2 ? 0xd9b37e : 0xe9c88d,
        i + 40,
      ),
    )
    petal.add(leaf)
    group.add(petal)
  }
  group.add(sculpt(sd.sphere(0, 0.58, 0, 0.2), [-0.27, 0.3, -0.27, 0.27, 0.86, 0.27], 0xf1cb68, 70))
}
window.renderExerciseFrame = (kind, index) => {
  if (group) {
    scene.remove(group)
    group.traverse((o) => {
      o.geometry?.dispose()
      if (o.material) o.material.dispose()
    })
  }
  group = new THREE.Group()
  scene.add(group)
  if (kind === 'feet') {
    const part = Math.floor(index / 6),
      lift = [0, 0.14, 0.31, 0.39, 0.2, 0][index % 6]
    shoe(-1, part === 0 || part === 2 ? lift : 0)
    shoe(1, part === 1 || part === 2 ? lift : 0)
  } else if (kind === 'hands') hand(index / 5)
  else flower(index / 5)
  renderer.render(scene, camera)
  return canvas.toDataURL('image/webp', 0.88)
}
