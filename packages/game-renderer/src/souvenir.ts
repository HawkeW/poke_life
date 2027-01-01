import * as T from 'three'
import { ball, box, cyl, cream, gold, group, ring, bake } from './shapes.js'

// The parcel is a visual prop. The keepsake already belongs to the player.
export function makeSouvenir(room: T.Group, desk: T.Group, head: T.Group, reduced: boolean) {
  const drop = group(desk, -0.72, 1.29, 1.31)
  cyl(drop, 0x985635, 0, 0.048, 0, 0.225, 0.09, 0.25)
  cyl(drop, gold, 0, 0.105, 0, 0.21, 0.04)
  cyl(drop, cream, 0, 0.134, 0, 0.18, 0.025)
  const profile = [
    [0, 0.14],
    [0.105, 0.159],
    [0.169, 0.21],
    [0.19, 0.28],
    [0.184, 0.35],
    [0.14, 0.42],
    [0.07, 0.51],
    [0.017, 0.61],
    [0, 0.642],
  ]
  const crystal = new T.Mesh(
    new T.LatheGeometry(
      profile.map(([r, y]) => new T.Vector2(r, y)),
      32,
    ),
    new T.MeshStandardMaterial({ color: 0x29bbdc, roughness: 0.18, metalness: 0.18 }),
  )
  crystal.castShadow = true
  drop.add(crystal)
  ball(drop, 0xf1ffff, -0.06, 0.35, 0.16, 0.031, 0.061, 0.02).rotation.z = -0.34
  ball(drop, cream, -0.115, 0.277, 0.145, 0.019)
  const parcel = group(room)
  box(parcel, 0xf08a68, 0, 0, 0, 0.49, 0.39, 0.43, 0.04)
  box(parcel, 0xffb277, 0, 0.15, 0, 0.53, 0.12, 0.47, 0.03)
  box(parcel, cream, 0, 0.01, 0, 0.093, 0.42, 0.48)
  box(parcel, cream, 0, 0.01, 0, 0.54, 0.42, 0.083)
  for (const side of [-1, 1]) {
    ring(parcel, gold, side * 0.084, 0.28, 0, 0.081, 0.022).scale.y = 0.74
  }
  bake(parcel)
  const sparks = group(room)
  for (let i = 0; i < 10; i++) {
    const angle = (i * Math.PI) / 5
    const star = group(sparks, 0.42 * Math.cos(angle), 0.42 * Math.sin(angle), 0.05)
    ball(star, i % 2 ? cream : gold, 0, 0, 0, 0.02, 0.067, 0.02)
    ball(star, i % 2 ? cream : gold, 0, 0, 0, 0.051, 0.018, 0.018)
  }
  bake(sparks)
  drop.visible = parcel.visible = sparks.visible = false
  let begin = 0
  let finish: (() => void) | undefined
  let owned = false
  let item: T.Object3D = drop
  let anchor: T.Object3D = drop
  let cat: T.Object3D = head
  const baseScale = new T.Vector3(1, 1, 1)
  function bind(model?: T.Object3D, source?: T.Object3D, node?: T.Object3D) {
    item.scale.copy(baseScale)
    item.visible = false
    item = model ?? drop
    anchor = node ?? item
    cat = source ?? head
    baseScale.copy(item.scale)
    item.visible = owned && !finish
  }
  function own(value: boolean) {
    owned = value
    if (!finish) item.visible = owned
  }
  function play(done: () => void) {
    owned = true
    if (reduced) {
      item.visible = true
      done()
      return
    }
    begin = performance.now()
    finish = done
    item.visible = false
    parcel.visible = true
  }
  function animate(now: number) {
    if (!finish) return
    const t = (now - begin) / 1000
    const target = room.worldToLocal(anchor.getWorldPosition(new T.Vector3()))
    target.y += 0.24
    if (t < 1.6) {
      const p = T.MathUtils.smoothstep(t, 0.55, 1.6)
      const start =
        cat === head
          ? head.localToWorld(new T.Vector3(0, -0.19, 0.61))
          : cat.getWorldPosition(new T.Vector3()).add(new T.Vector3(0, 0.45, 0))
      parcel.position.copy(room.worldToLocal(start)).lerp(target, p)
      parcel.position.y += Math.sin(Math.PI * p) * 1.15
      parcel.rotation.set(0, 0.4 + p * 2 * Math.PI, 0.14 * Math.sin(t * 8))
    } else {
      parcel.visible = false
      item.visible = owned
      const p = T.MathUtils.clamp((t - 1.6) / 0.8, 0, 1)
      item.scale.copy(baseScale).multiplyScalar(Math.min(1, p * 5) + 0.28 * Math.sin(Math.PI * p))
      sparks.position.copy(target).y += 0.11
      sparks.visible = p < 1
      sparks.scale.setScalar(0.45 + p * 1.4)
      sparks.rotation.z = p * 0.75
      if (p === 1) {
        item.scale.copy(baseScale)
        const done = finish
        finish = undefined
        done()
      }
    }
  }
  return {
    drop,
    bind,
    own,
    get available() {
      return owned && !finish
    },
    play,
    animate,
    get playing() {
      return !!finish
    },
  }
}
