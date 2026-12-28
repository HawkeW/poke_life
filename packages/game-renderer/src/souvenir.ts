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
  const sparks = group(desk, -0.72, 1.64, 1.31)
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
  const target = drop.localToWorld(new T.Vector3(0, 0.24, 0))
  function play(done: () => void) {
    if (reduced) {
      drop.visible = true
      done()
      return
    }
    begin = performance.now()
    finish = done
    drop.visible = false
    parcel.visible = true
  }
  function animate(now: number) {
    if (!finish) return
    const t = (now - begin) / 1000
    if (t < 1.6) {
      const p = T.MathUtils.smoothstep(t, 0.55, 1.6)
      parcel.position.copy(head.localToWorld(new T.Vector3(0, -0.19, 0.61))).lerp(target, p)
      parcel.position.y += Math.sin(Math.PI * p) * 1.15
      parcel.rotation.set(0, 0.4 + p * 2 * Math.PI, 0.14 * Math.sin(t * 8))
    } else {
      parcel.visible = false
      drop.visible = true
      const p = T.MathUtils.clamp((t - 1.6) / 0.8, 0, 1)
      drop.scale.setScalar(Math.min(1, p * 5) + 0.28 * Math.sin(Math.PI * p))
      sparks.visible = p < 1
      sparks.scale.setScalar(0.45 + p * 1.4)
      sparks.rotation.z = p * 0.75
      if (p === 1) {
        const done = finish
        finish = undefined
        done()
      }
    }
  }
  return {
    drop,
    play,
    animate,
    get playing() {
      return !!finish
    },
  }
}
