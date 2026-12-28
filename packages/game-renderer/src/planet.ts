import * as T from 'three'
import { human } from './actors.js'
import { entryDoor } from './room.js'
import { group, box, ball, cyl, bake, shade, cream, oak, dark, gold, pink } from './shapes.js'

const R = 3.15,
  tau = 2 * Math.PI
const { sin, cos, PI } = Math
const pathLat = (a: number) => 0.665 + 0.052 * sin(4 * a + 0.6) + 0.028 * cos(7 * a)
const coast = (a: number) => 0.014 + 0.15 * sin(3 * a + 0.6) + 0.066 * cos(6 * a) + 0.047 * sin(10 * a)
const wrap = (a: number) => Math.atan2(sin(a), cos(a))

// Local +Y is the surface normal, +Z points downhill towards the equator.
function place(obj: T.Object3D, lon: number, lat: number, h = 0) {
  obj.rotation.set(PI / 2 - lat, lon, 0, 'YXZ')
  obj.position.set(0, R + h, 0).applyQuaternion(obj.quaternion)
  return obj
}
function onGlobe(p: T.Object3D, lon: number, lat: number, h = 0) {
  return place(group(p), lon, lat, h)
}

function terrain() {
  const c = document.createElement('canvas')
  c.width = 2048
  c.height = 1024
  const ctx = c.getContext('2d')!
  const px = c.width / tau
  const y = (lat: number) => c.height / 2 - lat * px
  const x = (lon: number) => (lon + PI / 2) * px
  const sea = ctx.createLinearGradient(0, 380, 0, 900)
  sea.addColorStop(0, '#5fdfdc')
  sea.addColorStop(0.47, '#36ccdb')
  sea.addColorStop(1, '#2f9ce5')
  ctx.fillStyle = sea
  ctx.fillRect(0, 0, c.width, c.height)
  function band(a: (angle: number) => number, b: (angle: number) => number, color: string) {
    ctx.beginPath()
    for (let j = 0; j <= c.width; j += 2) ctx.lineTo(j, y(a(j / px - PI / 2)))
    for (let j = c.width; j >= 0; j -= 2) ctx.lineTo(j, y(b(j / px - PI / 2)))
    ctx.closePath()
    ctx.fillStyle = color
    ctx.fill()
  }
  band(
    (a) => coast(a) - 0.16 + 0.022 * sin(a * 24),
    () => PI / 2,
    '#77e4dd',
  )
  band(
    (a) => coast(a) - 0.056 + 0.016 * sin(a * 25),
    () => PI / 2,
    '#c9fff0',
  )
  band(
    (a) => coast(a) - 0.022,
    () => PI / 2,
    '#ffe1a1',
  )
  band(
    (a) => coast(a) + 0.074,
    () => PI / 2,
    '#c4e769',
  )
  band(
    (a) => coast(a) + 0.13 + 0.018 * sin(a * 17),
    () => PI / 2,
    '#9ed65c',
  )
  band(
    (a) => pathLat(a) - 0.096,
    (a) => pathLat(a) + 0.096,
    '#edbb6f',
  )
  band(
    (a) => pathLat(a) - 0.083,
    (a) => pathLat(a) + 0.083,
    '#ffdf9b',
  )
  ctx.lineCap = 'round'
  ctx.lineWidth = 44
  ctx.strokeStyle = '#ffdf9b'
  ctx.beginPath()
  ctx.moveTo(x(-0.25), y(0.7))
  ctx.quadraticCurveTo(x(-0.24), y(0.86), x(-0.59), y(1.14))
  ctx.stroke()
  let seed = 438
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  for (let j = 0; j < 2800; j++) {
    const a = random() * tau - PI / 2,
      b = random() * 2.42 - 1.24
    const sand = b < coast(a) + 0.103 || Math.abs(b - pathLat(a)) < 0.077
    const ocean = b < coast(a) - 0.045
    ctx.fillStyle = ocean ? '#d2fff5aa' : sand ? '#fff1c791' : random() < 0.5 ? '#74bf54' : '#d0ed78'
    ctx.beginPath()
    ctx.ellipse(x(a), y(b), (ocean ? 5 : 2) + random() * (ocean ? 14 : 5), ocean ? 1.4 : 2.5, 0, 0, tau)
    ctx.fill()
  }
  const map = new T.CanvasTexture(c)
  map.colorSpace = T.SRGBColorSpace
  map.wrapS = T.RepeatWrapping
  map.anisotropy = 4
  const globe = new T.Mesh(
    new T.SphereGeometry(R, 128, 96),
    new T.MeshLambertMaterial({ map, emissiveMap: map, emissive: 0x747474 }),
  )
  globe.receiveShadow = true
  return globe
}

function office(parent: T.Object3D) {
  const house = onGlobe(parent, -0.69, 1.127)
  const g = group(house)
  g.rotation.y = 0.29
  box(g, oak, 0, 0.018, 0, 1.78, 0.23, 1.25, 0.098)
  box(g, 0xffedc2, 0, 0.579, 0, 1.61, 1.065, 1.14, 0.069)
  box(g, 0xffbb72, 0, 0.183, 0, 1.69, 0.124, 1.2)
  const door = entryDoor(g)
  door.frame.position.set(-0.24, 0.11, 0.556)
  door.frame.scale.setScalar(0.305)
  for (const s of [-1, 1]) {
    box(g, 0xba603a, 0.763 * s, 0.61, 0.568, 0.067, 1.044, 0.083)
    const roof = group(g)
    roof.position.set(0, 1.61, 0)
    roof.rotation.z = s * 1.035
    box(roof, 0xa74736, 0, -0.555, 0, 0.15, 1.209, 1.51, 0.07)
    for (let j = -4; j <= 4; j++) {
      box(roof, j % 2 ? 0xef6645 : 0xff8055, -s * 0.062, -0.57, j * 0.167, 0.14, 1.186, 0.187, 0.068)
    }
  }
  for (let j = 0; j < 6; j++) box(g, 0xffe2a6, 0, 1.1 + j * 0.082, 0, 1.52 - 0.238 * j, 0.108, 1.136)
  box(g, 0xe05537, 0, 1.615, 0, 0.21, 0.18, 1.605, 0.083)
  box(g, 0xbc6a46, 0.52, 1.424, -0.23, 0.26, 0.654, 0.29)
  box(g, 0xffd397, 0.52, 1.748, -0.23, 0.33, 0.102, 0.36)
  for (const j of [-1, 1])
    ball(g, 0x55974b, j * 0.075, 1.23, 0.609, 0.115, 0.049, 0.026).rotation.z = j * 0.64
  for (const [x0, z0, rot] of [
    [0.39, 0.579, 0],
    [0.81, 0.025, PI / 2],
    [-0.81, 0.025, -PI / 2],
  ]) {
    const win = group(g, x0, 0.601, z0)
    win.rotation.y = rot
    box(win, dark, 0, 0, 0, 0.509, 0.499, 0.06)
    box(win, 0x79d5ee, 0, 0, 0.035, 0.433, 0.42, 0.03)
    box(win, cream, 0, 0, 0.054, 0.044, 0.44, 0.03)
    box(win, cream, 0, 0, 0.054, 0.43, 0.044, 0.03)
    box(win, oak, 0, -0.255, 0.05, 0.605, 0.067, 0.14)
  }
  for (let i = 0; i < 2; i++) box(g, 0xe4ac69, -0.24, 0.047 - i * 0.063, 0.7 + i * 0.14, 0.766, 0.124, 0.26)
  bake(g)
  return house
}
function windmill(parent: T.Object3D) {
  const g = onGlobe(parent, 1.38, 1.052, -0.051)
  const base = group(g)
  base.rotation.y = -0.91
  cyl(base, cream, 0, 0.605, 0, 0.292, 1.33, 0.493, 20)
  cyl(base, 0x52b6be, 0, 1.416, 0, 0.039, 0.544, 0.499, 20)
  cyl(base, 0x267a8d, 0, 1.172, 0, 0.478, 0.071)
  cyl(base, 0xe59c52, 0, 0.132, 0, 0.505, 0.18)
  box(base, oak, 0, 0.361, 0.456, 0.236, 0.457, 0.08)
  ball(base, gold, 0, 1.702, 0, 0.085)
  const blades = group(base, 0, 1.14, 0.51)
  for (let j = 0; j < 4; j++) {
    const arm = group(blades)
    arm.rotation.z = (j * PI) / 2
    box(arm, dark, 0, 0.51, 0, 0.065, 1.03, 0.047)
    box(arm, cream, 0.104, 0.663, 0, 0.18, 0.749, 0.06)
    for (let h = 0; h < 4; h++) box(arm, 0xe9b473, 0.106, 0.411 + h * 0.163, 0.036, 0.19, 0.022, 0.015)
  }
  ball(blades, 0xe58337, 0, 0, 0.06, 0.13)
  bake(blades)
  return blades
}
function lighthouse(parent: T.Object3D) {
  const g = onGlobe(parent, -2.52, 0.345, -0.06)
  for (let i = 0; i < 5; i++)
    cyl(g, i % 2 ? 0xf05d43 : cream, 0, 0.135 + i * 0.27, 0, 0.366 - i * 0.036, 0.274, 0.404 - i * 0.036)
  cyl(g, 0x365773, 0, 1.38, 0, 0.373, 0.093)
  cyl(g, 0xffcf4f, 0, 1.56, 0, 0.216, 0.311)
  cyl(g, 0xe6523f, 0, 1.82, 0, 0.022, 0.25, 0.341)
  ball(g, cream, 0, 1.969, 0, 0.075)
  box(g, 0x467fa2, 0, 0.291, 0.368, 0.18, 0.36, 0.075)
  bake(g)
}
function sailboat(parent: T.Object3D) {
  const boat = onGlobe(parent, 0.793, -0.533)
  const hull = group(boat)
  hull.rotation.order = 'YXZ'
  hull.rotation.y = -2.15
  hull.scale.setScalar(1.22)
  ball(hull, 0xf46b47, 0, 0.064, 0, 0.367, 0.178, 0.177)
  ball(hull, cream, 0, 0.133, 0, 0.382, 0.119, 0.193)
  cyl(hull, dark, 0, 0.489, 0, 0.022, 0.794)
  for (const s of [-1, 1]) {
    const shape = new T.Shape()
    shape.moveTo(0.022 * s, 0.28)
    shape.lineTo(0.022 * s, s === 1 ? 0.798 : 0.682)
    shape.quadraticCurveTo(0.248 * s, 0.489, 0.306 * s, 0.28)
    shape.closePath()
    const geo = new T.ExtrudeGeometry(shape, { depth: 0.022, bevelEnabled: false })
    hull.add(new T.Mesh(geo, new T.MeshLambertMaterial({ color: s === 1 ? cream : gold })))
  }
  box(hull, pink, 0.086, 0.869, 0, 0.185, 0.092, 0.022)
  for (const s of [-1, 1]) ball(boat, 0xd0fff3, s * 0.27, 0.001, 0.167, 0.23, 0.054, 0.078)
  bake(hull)
  return hull
}

function plantTrees(world: T.Object3D) {
  const models = [0x6cbe43, 0x339f72, 0xf79978].map((color, i) => {
    const model = new T.Group()
    cyl(model, 0xaa6637, 0, 0.32, 0, 0.077, 0.71, 0.109)
    if (i === 1) {
      for (let j = 0; j < 3; j++) {
        cyl(
          model,
          [0x238361, 0x36a36b, 0x75c643][j],
          0,
          0.637 + j * 0.298,
          0,
          0.038,
          0.712,
          0.42 - j * 0.078,
          12,
        )
      }
    } else {
      ball(model, color, 0, 0.904, 0, 0.447, 0.526, 0.421)
      for (const s of [-1, 1]) ball(model, color, s * 0.219, 0.79, 0.05, 0.289, 0.335, 0.339)
      if (!i)
        for (const [x, y, z] of [
          [0.211, 0.97, 0.357],
          [-0.18, 0.75, 0.349],
          [-0.32, 1.134, -0.24],
          [0.227, 0.796, -0.32],
        ])
          ball(model, 0xff5134, x, y, z, 0.081)
    }
    bake(model)
    return model
  })
  const flower = new T.Group()
  for (let i = 0; i < 5; i++)
    ball(flower, cream, 0.064 * sin((i * tau) / 5), 0.105, 0.064 * cos((i * tau) / 5), 0.046, 0.04, 0.046)
  ball(flower, gold, 0, 0.126, 0, 0.047)
  bake(flower)
  for (let i = 0; i < 46; i++) {
    const a = i * 2.401
    const clump = onGlobe(world, a, 0.34 + 0.13 * cos(i * 3.58))
    clump.add(flower.clone())
    clump.scale.setScalar(0.48 + (0.41 * (1 + sin(i * 1.398))) / 2)
  }
  for (const [a, b, i, s] of [
    [-1.53, 0.98, 1, 0.91],
    [-1.21, 0.46, 0, 0.69],
    [-0.92, 0.35, 1, 0.51],
    [-0.666, 0.48, 2, 0.605],
    [0.66, 0.4, 0, 0.658],
    [1.042, 0.336, 1, 0.665],
    [1.414, 0.225, 0, 0.72],
    [0.596, 1.12, 1, 0.684],
    [0.977, 1.26, 0, 0.48],
    [2.23, 0.4, 2, 0.744],
    [2.4, 0.932, 1, 0.81],
    [2.8, 0.41, 0, 0.67],
    [-2.99, 0.56, 1, 0.79],
    [-2.09, 0.891, 0, 0.689],
    [-1.817, 0.427, 2, 0.811],
    [-2.52, 1.25, 1, 0.54],
    [2.14, 0.283, 1, 0.73],
    [2.79, 1.17, 2, 0.663],
  ]) {
    const tree = onGlobe(world, a, b, -0.024)
    tree.add(models[i].clone())
    tree.scale.setScalar(s)
    shade(tree, 0, 0.063, 0, 1.12, 0.92)
  }
}
function scenery(world: T.Object3D) {
  const props = group(world)
  // A little sandbar makes it easy to follow the ocean as it turns.
  const island = onGlobe(props, -0.91, -0.444)
  ball(island, 0x76f3e4, 0, -0.16, 0, 0.69, 0.21, 0.47)
  ball(island, 0xffdf8f, 0, -0.06, 0, 0.558, 0.193, 0.392)
  const palm = group(island, 0.026, 0.08, -0.06)
  palm.rotation.x = -0.36
  cyl(palm, 0xad683d, 0, 0.285, 0, 0.045, 0.57, 0.072)
  for (let i = 0; i < 7; i++) {
    const branch = group(palm, 0, 0.604, 0)
    branch.rotation.y = (i * tau) / 7
    ball(branch, i % 2 ? 0x42b463 : 0x95d34b, 0.202, 0, 0, 0.288, 0.068, 0.111).rotation.z =
      i % 2 ? -0.31 : 0.15
  }
  for (const s of [-1, 1]) ball(palm, dark, 0.074 * s, 0.519, 0.046, 0.081)
  for (let i = 0; i < 3; i++) ball(island, 0xff9966, 0.283 + 0.047 * i, 0.102, 0.08 + 0.057 * i, 0.063)
  for (const a of [-1.12, 0.34, 1.9, 3.24]) {
    for (let i = 0; i < 4; i++) {
      const b = a + i * 0.126
      const post = onGlobe(props, b, pathLat(b) + 0.157)
      box(post, cream, 0, 0.159, 0, 0.072, 0.38, 0.083)
      if (i !== 3) {
        for (const h of [0.098, 0.25]) box(post, cream, 0.15, h, 0, 0.319, 0.055, 0.046)
      }
    }
  }
  for (const a of [0.454, -0.965, 2.7]) {
    const shrub = onGlobe(props, a, 0.353)
    for (const s of [-1, 0, 1])
      ball(shrub, 0x36ac6c, s * 0.139, 0.038, 0, 0.154, 0.23 - Math.abs(s) * 0.088, 0.173)
  }
  for (const a of [-0.56, 0.22, 1.27, -1.62, 2.08, -2.8]) {
    const b = coast(a) + 0.005
    const rocks = onGlobe(props, a, b)
    ball(rocks, 0x93a5a0, 0, 0, 0, 0.121, 0.133, 0.149)
    ball(rocks, 0xb8bba1, 0.14, 0, 0.025, 0.093, 0.093, 0.08)
  }
  const post = onGlobe(props, -0.552, 0.83)
  cyl(post, oak, 0, 0.238, 0, 0.04, 0.475)
  box(post, 0xed5640, 0, 0.443, 0, 0.294, 0.221, 0.234, 0.069)
  box(post, cream, 0, 0.47, 0.119, 0.2, 0.043, 0.021)
  bake(props)
}

function sky(scene: T.Object3D) {
  const floaters: T.Group[] = []
  for (const [x, y, z, s] of [
    [-4.45, -0.34, 1.4, 0.755],
    [4.23, -1.65, 0.94, 0.68],
    [3.74, 2.63, -2, 0.62],
    [-3.4, 2.41, -3, 0.54],
    [-2.6, -2.96, 0.63, 0.426],
  ]) {
    const cloud = group(scene, x, y, z)
    for (let j = -1; j <= 1; j++)
      ball(cloud, 0xfffef5, j * 0.587, 0, 0, 0.68, 0.621 - 0.261 * Math.abs(j), 0.581)
    cloud.scale.setScalar(s)
    bake(cloud).castShadow = false
    floaters.push(cloud)
  }
  const balloon = group(scene, -4.06, 1.96, 0)
  ball(balloon, 0xff6253, 0, 0, 0, 0.435, 0.529, 0.435)
  for (let j = 0; j < 8; j++) {
    const a = (j * PI) / 4
    ball(balloon, j % 2 ? cream : 0xff805e, 0.222 * sin(a), 0, 0.222 * cos(a), 0.262, 0.538, 0.262)
  }
  cyl(balloon, 0xe39345, 0, -0.472, 0, 0.176, 0.138, 0.113)
  for (const s of [-1, 1]) cyl(balloon, 0x825838, s * 0.102, -0.622, 0, 0.014, 0.245)
  box(balloon, oak, 0, -0.815, 0, 0.289, 0.224, 0.263)
  box(balloon, cream, 0, -0.721, 0, 0.311, 0.059, 0.279)
  bake(balloon).castShadow = false
  floaters.push(balloon)
  const initial = floaters.map((obj) => obj.position.clone())
  return (t: number) =>
    floaters.forEach((obj, i) => {
      obj.position.x = initial[i].x + sin(0.43 * t + i) * 0.116
      obj.position.y = initial[i].y + cos(0.9 * t + i) * 0.093
    })
}

export function makePlanet(scene: T.Object3D) {
  const world = group(scene)
  const surface = terrain()
  world.add(surface)
  const house = office(world)
  const blades = windmill(world)
  const boat = sailboat(world)
  lighthouse(world)
  scenery(world)
  plantTrees(world)
  const clouds = sky(scene)
  const feet = group(world)
  const avatar = human(feet, true)
  avatar.person.scale.setScalar(0.431)
  shade(feet, 0, 0.008, 0, 0.572, 0.411)
  const head = group(feet, 0, 1.82, 0)
  let lon = 0,
    target = 0,
    walking = false
  function pick(ray: T.Raycaster, click: boolean) {
    const ground = ray.intersectObject(surface)[0]
    const building = ray.intersectObject(house)[0]
    if (building && (!ground || building.distance < ground.distance)) return 'office'
    if (!ground) return
    if (!click) return 'surface'
    if (ray.intersectObject(avatar.person)[0]?.distance < ground.distance) return 'person'
    const local = world.worldToLocal(ground.point)
    const a = Math.atan2(local.x, local.z)
    if (local.y / R < sin(coast(a))) return 'sea'
    target = lon + wrap(a - lon)
    walking = true
    return 'walk'
  }
  return {
    head,
    pick,
    center: (spin: number) => spin - wrap(target + spin),
    arrive() {
      lon = -0.268
      target = 0
      walking = true
    },
    animate(t: number, dt: number, mode: string, spin: number) {
      world.rotation.y = spin
      blades.rotation.z = -t * 0.531
      boat.rotation.z = 0.105 * sin(t * 1.81)
      boat.position.y = 0.035 * sin(t * 2)
      clouds(t)
      const delta = target - lon
      if (walking) {
        const step = Math.min(Math.abs(delta), dt * 0.64)
        lon += Math.sign(delta) * step
        walking = Math.abs(delta) > step
      }
      place(feet, lon, pathLat(lon))
      avatar.person.rotation.y = walking ? Math.sign(delta) * 1.34 : -wrap(lon + spin) * 0.79
      avatar.animate(t, mode, walking)
    },
  }
}
