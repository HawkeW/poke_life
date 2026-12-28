import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

export const cream = 0xfff2ce,
  oak = 0xd68b4a,
  dark = 0x925236,
  pine = 0x459758,
  gold = 0xffb52b,
  pink = 0xf88974
const mats = new Map<number, T.MeshLambertMaterial>()
const geometries = new Map<string, T.BufferGeometry>()
function cached(key: string, build: () => T.BufferGeometry) {
  if (!geometries.has(key)) geometries.set(key, build())
  return geometries.get(key)!
}
export function group(p: T.Object3D, x = 0, y = 0, z = 0) {
  const g = new T.Group()
  p.add(g)
  g.position.set(x, y, z)
  return g
}
function mesh(p: T.Object3D, geo: T.BufferGeometry, c: number, x: number, y: number, z: number) {
  if (!mats.has(c)) mats.set(c, new T.MeshLambertMaterial({ color: c }))
  const m = new T.Mesh(geo, mats.get(c)!)
  p.add(m)
  m.position.set(x, y, z)
  m.castShadow = m.receiveShadow = true
  return m
}
export function box(
  p: T.Object3D,
  c: number,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  r = 0.025,
) {
  r = Math.min(w / 2, h / 2, d / 2, r)
  const geo = cached([w, h, d, r].join(), () =>
    r ? new RoundedBoxGeometry(w, h, d, 2, r) : new T.BoxGeometry(w, h, d),
  )
  return mesh(p, geo, c, x, y, z)
}
export function ball(p: T.Object3D, c: number, x: number, y: number, z: number, w: number, h = w, d = w) {
  const m = mesh(
    p,
    cached('sphere', () => new T.SphereGeometry(1, 24, 16)),
    c,
    x,
    y,
    z,
  )
  m.scale.set(w, h, d)
  return m
}
export function cyl(
  p: T.Object3D,
  c: number,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  b = r,
  n = 32,
) {
  return mesh(
    p,
    cached([r, h, b, n, 'c'].join(), () => new T.CylinderGeometry(r, b, h, n)),
    c,
    x,
    y,
    z,
  )
}
export function line(p: T.Object3D, c: number, points: number[][], r = 0.02) {
  const path = new T.CatmullRomCurve3(points.map((v) => new T.Vector3(...v)))
  return mesh(p, new T.TubeGeometry(path, 20, r, 8, false), c, 0, 0, 0)
}
export function ring(p: T.Object3D, c: number, x: number, y: number, z: number, r: number, t: number) {
  return mesh(
    p,
    cached([r, t, 't'].join(), () => new T.TorusGeometry(r, t, 8, 48)),
    c,
    x,
    y,
    z,
  )
}

// Bake static groups into one draw call. Keep interactive props in their own groups.
export function bake(p: T.Object3D) {
  p.updateWorldMatrix(true, true)
  const inv = p.matrixWorld.clone().invert()
  const geos: T.BufferGeometry[] = []
  p.traverse((m) => {
    if (!(m instanceof T.Mesh)) return
    const g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone()
    g.applyMatrix4(new T.Matrix4().multiplyMatrices(inv, m.matrixWorld))
    const colors = new Float32Array(g.attributes.position.count * 3)
    for (let i = 0; i < colors.length; i += 3) m.material.color.toArray(colors, i)
    g.setAttribute('color', new T.BufferAttribute(colors, 3))
    g.deleteAttribute('uv')
    geos.push(g)
  })
  const obj = new T.Mesh(mergeGeometries(geos), new T.MeshLambertMaterial({ vertexColors: true }))
  obj.castShadow = obj.receiveShadow = true
  p.clear()
  p.add(obj)
  return obj
}

const canvas = document.createElement('canvas')
canvas.width = canvas.height = 128
const ctx = canvas.getContext('2d')!
const grad = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
grad.addColorStop(0, 'rgba(86,38,16,.46)')
grad.addColorStop(0.6, 'rgba(86,38,16,.16)')
grad.addColorStop(1, 'rgba(86,38,16,0)')
ctx.fillStyle = grad
ctx.fillRect(0, 0, 128, 128)
const shadeMat = new T.MeshBasicMaterial({
  map: new T.CanvasTexture(canvas),
  transparent: true,
  depthWrite: false,
})
export function shade(p: T.Object3D, x: number, y: number, z: number, w: number, h: number) {
  const s = new T.Mesh(new T.PlaneGeometry(w, h), shadeMat)
  s.rotation.x = -Math.PI / 2
  s.position.set(x, y, z)
  p.add(s)
}
