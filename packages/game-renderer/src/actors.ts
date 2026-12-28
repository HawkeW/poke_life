import type * as T from 'three'
import { group, box, ball, cyl, line, ring, bake, shade, cream, gold, pink } from './shapes.js'

const fur = 0xf49a3d,
  brown = 0x603925,
  dark = 0x432321,
  skin = 0xffcea1
export function pet(scene: T.Object3D) {
  const cat = group(scene, 2.59, 0, 1.05)
  cat.rotation.y = 0.17
  const bed = group(cat)
  ball(bed, 0xe48550, 0, 0.146, 0, 0.95, 0.18, 0.735)
  ball(bed, 0xffbc5c, 0, 0.23, 0, 0.94, 0.167, 0.727)
  ball(bed, cream, 0, 0.288, 0, 0.847, 0.147, 0.616)
  bake(bed)
  shade(scene, 2.59, 0.014, 1.05, 2.5, 2)
  const body = ball(cat, fur, 0.135, 0.558, -0.054, 0.568, 0.331, 0.393)
  for (let j = 0; j < 3; j++) ball(body, 0xc96732, -0.3 + j * 0.36, 0.87, -0.12, 0.09, 0.167, 0.54)
  const tail = group(cat, 0.56, 0.55, 0.025)
  line(
    tail,
    fur,
    [
      [0, 0, 0],
      [0.19, 0.02, 0.14],
      [0.14, 0, 0.36],
      [-0.21, -0.06, 0.485],
    ],
    0.101,
  )
  ball(tail, cream, -0.2, -0.06, 0.483, 0.123, 0.104, 0.103)
  for (const x of [-0.44, -0.13]) ball(cat, cream, x, 0.472, 0.391, 0.17, 0.082, 0.143)
  const head = group(cat, -0.355, 0.717, 0.166)
  head.rotation.y = 0.42
  head.rotation.x = -0.13
  ball(head, fur, 0, 0, 0, 0.41, 0.324, 0.336)
  ball(head, cream, 0, -0.091, 0.175, 0.345, 0.217, 0.178)
  const eyes: T.Object3D[] = []
  for (const s of [-1, 1]) {
    const ear = group(head, 0.245 * s, 0.253, 0)
    ear.rotation.z = -s * 0.28
    cyl(ear, fur, 0, 0, 0, 0.027, 0.337, 0.177, 4).rotation.y = 0.785
    cyl(ear, pink, 0, 0.0, 0.058, 0.014, 0.193, 0.103, 4).rotation.y = 0.785
    line(
      head,
      dark,
      [
        [s * 0.206, 0, 0.309],
        [s * 0.15, -0.029, 0.348],
        [s * 0.094, 0, 0.357],
      ],
      0.014,
    )
    eyes.push(ball(head, dark, s * 0.15, 0.007, 0.34, 0.034, 0.06, 0.028))
    line(
      head,
      dark,
      [
        [0, -0.098, 0.354],
        [s * 0.037, -0.129, 0.35],
        [s * 0.075, -0.103, 0.341],
      ],
      0.009,
    )
    ball(head, 0xff9782, s * 0.235, -0.077, 0.293, 0.055, 0.025, 0.019)
    ball(head, 0xcf6c32, s * 0.1, 0.219, 0.22, 0.028, 0.071, 0.04)
  }
  ball(head, 0xbb5949, 0, -0.088, 0.352, 0.033, 0.024, 0.016)
  return {
    cat,
    head,
    animate(t: number, petting: boolean) {
      tail.rotation.z = 0.08 + 0.13 * Math.sin(t * 2)
      head.position.y = 0.71 + Math.sin(t * 2) * 0.012 + (petting ? 0.133 : 0)
      head.rotation.z = petting ? Math.sin(t * 6) * 0.1 : -0.09
      for (const e of eyes) e.visible = petting
      body.scale.y = 0.33 + 0.015 * Math.sin(2 * t)
    },
  }
}

export function human(scene: T.Object3D, standing = false) {
  const person = group(scene)
  if (!standing) person.position.set(-0.64, 0, -0.26)
  const torso = group(person)
  box(torso, 0x4c7981, 0, 1.015, 0.05, 0.73, 0.311, 0.72, 0.15)
  ball(torso, gold, 0, 1.362, 0, 0.476, 0.546, 0.393)
  ball(torso, 0xffc246, 0, 1.643, -0.012, 0.483, 0.219, 0.41)
  const legs: T.Object3D[] = []
  for (const s of [-1, 1]) {
    if (standing) {
      const leg = group(person, 0.19 * s, 0.96, 0)
      box(leg, 0x558187, 0, -0.39, 0, 0.33, 0.83, 0.33, 0.14)
      box(leg, cream, 0, -0.826, 0.074, 0.347, 0.268, 0.515, 0.114)
      legs.push(leg)
    } else {
      box(torso, 0x608897, 0.202 * s, 0.82, 0.35, 0.336, 0.62, 0.31, 0.14)
      box(torso, cream, 0.202 * s, 0.53, 0.436, 0.32, 0.244, 0.52, 0.11)
    }
    line(
      torso,
      cream,
      [
        [0.12 * s, 1.65, 0.39],
        [0.11 * s, 1.43, 0.408],
      ],
      0.022,
    )
  }
  bake(torso)
  const hands = [-1, 1].map((s) => {
    const arm = group(person, s * 0.412, 1.51, 0.069)
    const path = [
      [0, 0, 0],
      [s * 0.05, -0.125, 0.315],
      [-s * 0.093, -0.053, 0.58],
    ]
    line(arm, gold, path, 0.15)
    ball(arm, skin, -s * 0.109, -0.046, 0.694, 0.142, 0.12, 0.16)
    ball(arm, 0xffcc60, -s * 0.08, -0.055, 0.576, 0.161, 0.149, 0.079)
    return arm
  })
  const head = group(person, 0, 2.21, 0.05)
  const still = group(head)
  box(still, skin, 0, 0, 0, 1.26, 1.11, 1.12, 0.5)
  ball(still, brown, 0, 0.195, -0.11, 0.733, 0.679, 0.69)
  ball(still, 0x75402b, 0, 0.357, 0.05, 0.717, 0.497, 0.62)
  for (const s of [-1, 1]) {
    ball(still, pink, 0.388 * s, -0.182, 0.508, 0.109, 0.053, 0.033).rotation.y = 0.38 * s
    ball(still, brown, s * 0.544, 0.133, 0.318, 0.129, 0.32, 0.15).rotation.z = s * 0.16
    ball(still, 0xffc857, 0.695 * s, 0.026, -0.015, 0.157, 0.31, 0.266)
    ball(still, 0xffedb1, 0.788 * s, 0.022, -0.009, 0.103, 0.229, 0.193)
    ball(still, 0xf3aa41, 0.864 * s, 0.011, -0.004, 0.048, 0.114, 0.107)
  }
  line(
    still,
    gold,
    [
      [-0.709, 0.119, -0.05],
      [-0.6, 0.632, -0.11],
      [0, 0.87, -0.11],
      [0.6, 0.632, -0.11],
      [0.709, 0.119, -0.05],
    ],
    0.067,
  )
  for (const [x, y, r] of [
    [-0.43, 0.33, -0.5],
    [-0.18, 0.36, -0.66],
    [0.14, 0.38, -0.97],
    [0.4, 0.38, 0.72],
  ]) {
    ball(still, 0x75402b, x, y, 0.503 - 0.31 * x * x, 0.218, 0.357, 0.154).rotation.z = r
  }
  // Sprout hair pin
  line(
    still,
    0x447940,
    [
      [0.08, 0.75, 0.205],
      [0.095, 0.937, 0.2],
      [0.02, 1.011, 0.202],
    ],
    0.022,
  )
  for (const s of [-1, 1])
    ball(
      still,
      s === 1 ? 0x67b748 : 0xa3d645,
      0.08 + s * 0.119,
      1.02,
      0.2,
      0.171,
      0.074,
      0.083,
    ).rotation.z = s * 0.59
  line(
    still,
    0xa7543d,
    [
      [-0.076, -0.216, 0.562],
      [0, -0.25, 0.566],
      [0.076, -0.216, 0.562],
    ],
    0.014,
  )
  bake(still)
  const eyes = [-1, 1].map((s) => {
    const eye = group(head, 0.239 * s, -0.056, 0.552)
    ball(eye, dark, 0, 0, 0, 0.06, 0.098, 0.04)
    ball(eye, 0xffffff, 0.018, 0.04, 0.034, 0.019)
    return eye
  })
  const sip = group(person, 0.1, 1.91, 0.77)
  cyl(sip, 0x78d5ef, 0, 0, 0, 0.172, 0.33, 0.144)
  ring(sip, cream, 0, 0.162, 0, 0.171, 0.014).rotation.x = Math.PI / 2
  ring(sip, 0x68c5e8, 0.17, 0, 0, 0.084, 0.026)
  ball(sip, skin, 0.204, -0.02, 0.042, 0.143, 0.124, 0.128)
  return {
    person,
    // Sample a seamless eight-frame loop for the transparent desktop window.
    poseForPet(mode: 'type' | 'wave' | 'stretch' | 'rest' | 'drink' | 'yay', phase: number) {
      const angle = phase * 2 * Math.PI
      const sway = Math.sin(angle)
      const lift = (1 - Math.cos(angle)) / 2
      this.animate(phase, mode)
      const resting = mode === 'rest' || mode === 'stretch'
      const drinking = mode === 'drink'
      const waving = mode === 'wave'
      const jumping = mode === 'yay'
      const bob = jumping ? 0.105 * lift : 0.022 * sway
      head.position.y = 2.21 + bob
      head.rotation.y = waving ? 0.21 : sway * 0.04 + (drinking ? 0.11 : 0.35)
      head.rotation.z = resting ? 0.19 + 0.06 * sway : waving ? -0.12 + 0.06 * sway : 0.055 * sway
      head.rotation.x =
        mode === 'rest'
          ? 0.43 + bob
          : mode === 'stretch'
            ? -0.03 - 0.32 * lift
            : drinking
              ? -0.09 - 0.08 * lift
              : mode === 'type'
                ? 0.13 + bob
                : -0.08
      torso.scale.y = 1 + bob * 0.33
      for (const eye of eyes)
        eye.scale.y = resting || drinking || jumping || (mode === 'type' && phase === 0) ? 0.105 : 1
      sip.rotation.x = -0.42 - 0.19 * lift
      sip.position.y = 1.91 + 0.04 * lift
      hands.forEach((arm, i) => {
        const side = i ? 1 : -1
        arm.rotation.order = 'ZXY'
        if (mode === 'type') arm.rotation.x = 0.04 + 0.086 * side * Math.sin(angle * 2)
        if (waving && !i) arm.rotation.set(-1.15, 0.34, 0.8 + 0.36 * Math.sin(2 * angle), 'ZXY')
        if (jumping) arm.rotation.set(-0.88 - 0.4 * lift, side * 0.4, -side * (0.86 - 0.17 * lift), 'ZXY')
        if (mode === 'stretch') arm.rotation.set(-0.51 - 0.67 * lift, side * 0.52, -side * 0.96, 'ZXY')
      })
    },
    animate(t: number, mode: string, walking = false) {
      const rest = mode === 'rest',
        drinking = mode === 'drink',
        happy = mode === 'yay'
      const breath = Math.sin(t * 2.4)
      const stride = walking ? Math.sin(t * 12) * 0.55 : 0
      legs.forEach((leg, i) => (leg.rotation.x = i ? stride : -stride))
      if (standing) person.position.y = Math.abs(stride) * 0.1
      sip.visible = drinking
      sip.rotation.x = -0.48
      head.position.y = 2.21 + breath * 0.015 + (happy ? Math.abs(Math.sin(t * 6)) * 0.108 : 0)
      head.rotation.x =
        (rest ? 0.44 : drinking ? -0.11 : happy ? -0.13 : 0.13) + breath * 0.024 - (standing ? 0.54 : 0)
      head.rotation.z = rest ? 0.24 : happy ? 0.115 : Math.sin(t * 1.4) * 0.024
      head.rotation.y = (standing ? 0 : happy ? 0.55 : drinking ? 0.11 : 0.35) + 0.055 * Math.sin(t)
      torso.scale.y = 1 + 0.007 * breath
      for (const e of eyes) e.scale.y = rest || drinking || t % 4.37 < 0.136 ? 0.105 : 1
      hands.forEach((a, i) => {
        a.rotation.x = happy
          ? -1.75
          : rest
            ? 0.07
            : drinking && i
              ? -0.721
              : 0.046 + 0.048 * Math.sin(t * 13 + Math.PI * i)
        a.rotation.y = drinking && i ? -0.115 : 0
        a.rotation.z = happy ? (i ? -0.59 : 0.59) : 0
        if (standing && !happy && !(drinking && i)) {
          a.rotation.x = 1.23 + (i ? -stride : stride) * 0.67
          a.rotation.z = i ? 0.34 : -0.34
        }
      })
    },
  }
}
