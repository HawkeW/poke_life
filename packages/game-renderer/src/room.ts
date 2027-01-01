import type * as T from 'three'
import {
  group,
  box,
  ball,
  cyl,
  line,
  ring,
  bake,
  shade,
  cream,
  oak,
  dark,
  pine,
  gold,
  pink,
} from './shapes.js'
const teal = 0x569f98
const paper = 0xfff8df
const books = [teal, pink, cream, gold, 0x8aaa65, 0x5281ab, 0xfab297]

function plant(p: T.Object3D, x: number, y: number, z: number, scale = 1, pot = cream, flowers = false) {
  const g = group(p, x, y, z)
  g.scale.setScalar(scale)
  cyl(g, pot, 0, 0.19, 0, 0.25, 0.38, 0.18)
  cyl(g, pot, 0, 0.35, 0, 0.27, 0.09)
  cyl(g, 0x744930, 0, 0.397, 0, 0.23, 0.01)
  for (let j = 0; j < 10; j++) {
    const leaf = group(g, 0, 0.39, 0)
    leaf.rotation.y = j * 2.4
    const len = 0.22 + (j % 4) * 0.047
    const b = ball(
      leaf,
      [0x519d47, 0x83bd49, 0x277f4d, 0x71ac3a][j % 4],
      0.17,
      len * 0.78,
      0,
      0.125,
      len,
      0.085,
    )
    b.rotation.z = -0.38 - (j % 3) * 0.39
  }
  if (flowers)
    for (let j = 0; j < 3; j++) {
      const f = group(g, (j - 1) * 0.22, 1.02 - Math.abs(j - 1) * 0.14, 0.1)
      for (let i = 0; i < 6; i++)
        ball(f, paper, 0.105 * Math.sin(i * 1.047), 0.105 * Math.cos(i * 1.047), 0, 0.072)
      ball(f, gold, 0, 0, 0.045, 0.082)
      cyl(f, pine, 0, -0.26, 0, 0.018, 0.52)
    }
}

function row(p: T.Object3D, x: number, y: number, z: number, n: number) {
  for (let i = 0; i < n; i++) {
    const h = 0.39 + ((i * 13) % 6) * 0.039
    const g = group(p, x + i * 0.128, y, z)
    box(g, books[i % 7], 0, h / 2, 0, 0.125, h, 0.36, 0.014)
    for (const yy of [0.085, h - 0.075]) box(g, paper, 0, yy, 0.182, 0.094, 0.025, 0.008, 0)
    if (i === n - 1) g.rotation.z = -0.22
  }
}
function print(p: T.Object3D, x: number, y: number, z: number, s = 1) {
  const g = group(p, x, y, z)
  g.scale.setScalar(s)
  box(g, dark, 0, 0, 0, 1.12, 0.92, 0.09)
  box(g, paper, 0, 0, 0.047, 1.04, 0.84, 0.02)
  box(g, 0x90d9e5, 0, 0, 0.06, 0.9, 0.7, 0.01)
  ball(g, 0xffdf5d, 0.2, 0.14, 0.07, 0.108, 0.108, 0.01)
  for (const [i, c] of [0x68baa5, 0x539d77, 0x9bc765].entries()) {
    ball(g, c, (i - 1) * 0.17, -0.24, 0.075 + i * 0.01, 0.276, 0.25 - 0.045 * i, 0.018)
  }
  box(g, paper, 0, -0.385, 0.1, 0.99, 0.075, 0.05)
}

function windowWall(p: T.Object3D) {
  const g = group(p, -3.46, 0, 0.07)
  g.rotation.y = Math.PI / 2
  box(g, 0xb8f3ff, 0, 2.32, 0, 3.76, 2.6, 0.11)
  for (let j = 0; j < 3; j++)
    for (let i = -1; i <= 1; i++)
      ball(
        g,
        0xfff9eb,
        j * 1.27 - 1.36 + i * 0.17,
        2.78 + (j % 2) * 0.36,
        0.07,
        0.23,
        0.15 - 0.065 * Math.abs(i),
        0.032,
      )
  for (let j = 0; j < 15; j++) {
    const h = 1.35 + 0.18 * Math.sin(j * 7.1)
    ball(g, 0x8cddd0, -1.46 + j * 0.208, 1.56, 0.079, 0.39, 0.44 + 0.12 * Math.cos(j * 0.39), 0.041)
    ball(g, j % 2 ? 0xbbf770 : 0x8be886, -1.69 + j * 0.24, h, 0.083, 0.25, 0.33, 0.05)
  }
  for (const x of [-1.85, 0, 1.85]) box(g, cream, x, 2.32, 0.14, 0.12, 2.65, 0.16)
  for (const y of [1, 2.65, 3.61]) box(g, cream, 0, y, 0.14, 3.82, 0.105, 0.17)
  box(g, 0xf8c07d, 0, 0.98, 0.22, 4.05, 0.14, 0.46)
  box(g, oak, 0, 3.81, 0.31, 4.42, 0.075, 0.075)
  for (const side of [-1, 1]) {
    ball(g, oak, side * 2.24, 3.81, 0.31, 0.09)
    for (let j = 0; j < 5; j++) {
      const x = (1.47 + j * 0.142) * side
      const curtain = box(
        g,
        j % 2 ? 0xffbb70 : 0xffcd89,
        x,
        2.43,
        0.29 + (j % 2) * 0.064,
        0.23,
        2.64 - (j % 2) * 0.06,
        0.17,
        0.08,
      )
      curtain.rotation.z = side * (0.13 - j * 0.025)
      ring(g, cream, x - 0.1 * side, 3.79, 0.31, 0.088, 0.024).rotation.y = Math.PI / 2
    }
    box(g, cream, side * 1.79, 2, 0.4, 0.7, 0.125, 0.13)
  }
  plant(g, -0.89, 1.055, 0.32, 0.63, 0xf7935c, true)
}

function cabinet(p: T.Object3D) {
  const g = group(p, 0.48, 0, -2.52)
  g.scale.setScalar(0.87)
  for (const x of [-1, 1]) {
    box(g, oak, x, 1.02, 0, 0.115, 1.88, 0.7)
    for (const z of [-0.22, 0.22]) cyl(g, dark, x * 0.9, 0.12, z, 0.07, 0.24)
  }
  box(g, 0xb27048, 0, 1, -0.32, 2, 1.65, 0.05)
  for (const y of [0.22, 1.02, 1.95]) box(g, 0xefad69, 0, y, 0, 2.22, 0.13, 0.77)
  for (const side of [-1, 1]) {
    box(g, 0xf8cb83, side * 0.49, 0.62, 0.04, 0.95, 0.65, 0.63)
    ball(g, dark, side * 0.2, 0.66, 0.37, 0.061)
  }
  row(g, -0.86, 1.09, 0.08, 7)
  box(g, teal, 0.52, 1.31, 0.03, 0.65, 0.42, 0.51)
  box(g, 0x8cc8ba, 0.52, 1.53, 0.03, 0.69, 0.06, 0.53)
  box(g, cream, 0.52, 1.36, 0.3, 0.24, 0.1, 0.012)
  plant(g, 0.62, 2.02, 0.02, 0.96, 0xffedc8, true)
  print(g, -0.38, 2.34, 0, 0.72)
}

// The same teal door and brass porthole are visible from outside.
export function entryDoor(parent: T.Object3D) {
  const frame = group(parent)
  box(frame, dark, 0, 1.46, 0, 1.84, 2.92, 0.18, 0.08)
  box(frame, 0xffdfa0, 0, 1.45, 0.06, 1.74, 2.9, 0.16, 0.075)
  box(frame, 0xfffdd5, 0, 1.37, 0.15, 1.52, 2.72, 0.06)
  box(frame, oak, 0, 0.045, 0.19, 1.84, 0.09, 0.46)
  const hinge = group(frame, -0.75, 0, 0.2)
  box(hinge, 0x399b8a, 0.75, 1.4, 0, 1.5, 2.64, 0.12, 0.055)
  for (let j = 0; j < 5; j++) box(hinge, 0x54b7a1, 0.15 + j * 0.3, 1.4, 0.061, 0.28, 2.54, 0.02)
  box(hinge, 0x338c7b, 0.75, 0.62, 0.09, 1.26, 0.78, 0.05)
  box(hinge, 0x64c0a8, 0.75, 0.62, 0.12, 1.14, 0.66, 0.04)
  cyl(hinge, 0x88d9fb, 0.75, 1.98, 0.1, 0.425, 0.05).rotation.x = Math.PI / 2
  ring(hinge, cream, 0.75, 1.98, 0.15, 0.42, 0.065)
  box(hinge, cream, 0.75, 1.98, 0.16, 0.055, 0.81, 0.05)
  box(hinge, cream, 0.75, 1.98, 0.16, 0.81, 0.055, 0.05)
  ball(hinge, dark, 1.29, 1.23, 0.12, 0.124, 0.124, 0.056)
  ball(hinge, gold, 1.29, 1.23, 0.21, 0.095)
  return { frame, hinge }
}

function desk(g: T.Object3D) {
  for (const x of [-1.63, 1.1]) for (const z of [0.38, 1.32]) box(g, oak, x, 0.59, z, 0.14, 1.18, 0.14)
  box(g, 0xae6741, -0.25, 1.06, 0.84, 3, 0.16, 1.09)
  box(g, 0xf3bb71, -0.25, 1.2, 0.84, 3.2, 0.18, 1.33, 0.075)
  box(g, 0x86b6a5, -0.34, 1.303, 0.78, 1.73, 0.025, 0.75)
  box(g, cream, -0.58, 1.33, 0.59, 0.92, 0.055, 0.31)
  for (let i = 0; i < 10; i++)
    for (let j = 0; j < 3; j++)
      box(
        g,
        i === 9 ? pink : 0xb6bebb,
        -1 + i * 0.092,
        1.365,
        0.485 + j * 0.095,
        0.073,
        0.021,
        0.069,
        0.008,
      )
  ball(g, cream, 0.09, 1.36, 0.59, 0.107, 0.065, 0.15)
  const monitor = group(g, 0.58, 1.3, 0.98)
  monitor.rotation.y = -0.86
  box(monitor, cream, 0, 0.04, 0.03, 0.56, 0.08, 0.39)
  box(monitor, 0xcebb9f, 0, 0.35, 0.025, 0.17, 0.69, 0.14)
  box(monitor, 0xfff3d8, 0, 0.78, 0, 1.44, 0.87, 0.145, 0.07)
  box(monitor, 0x578493, 0, 0.79, -0.076, 1.32, 0.735, 0.018)
  for (let i = 0; i < 5; i++)
    box(
      monitor,
      i % 2 ? 0x88d1cc : cream,
      0.21,
      0.56 + i * 0.11,
      -0.09,
      0.48 + 0.14 * Math.sin(i * 4),
      0.034,
      0.008,
    )
  for (const s of [-1, 1])
    ball(monitor, teal, 0.056 * s, 0.81, 0.081, 0.05, 0.089, 0.013).rotation.z = -s * 0.81
  box(monitor, 0xffd05b, 0.5, 0.59, 0.08, 0.22, 0.205, 0.02).rotation.z = -0.08
  plant(g, 1.04, 1.29, 0.4, 0.54)
  const lamp = group(g, -1.52, 1.3, 1.07)
  cyl(lamp, gold, 0, 0.036, 0, 0.22, 0.07)
  line(
    lamp,
    0xb66a30,
    [
      [0, 0, 0],
      [-0.09, 0.73, 0],
      [0.24, 1, 0],
    ],
    0.042,
  )
  ball(lamp, gold, -0.09, 0.73, 0, 0.087)
  const cap = group(lamp, 0.26, 0.91, 0)
  cap.rotation.z = 0.55
  cyl(cap, gold, 0, 0, 0, 0.129, 0.32, 0.285)
  ball(cap, paper, 0, -0.14, 0, 0.178, 0.108, 0.178)
  for (let i = 0; i < 2; i++)
    box(g, [pink, cream][i], -1.39, 1.34 + 0.1 * i, 0.54, 0.53, 0.099, 0.38).rotation.y = i * 0.18
  // Padded swivel chair
  cyl(g, 0x566e68, -0.63, 0.4, -0.49, 0.086, 0.76)
  for (let i = 0; i < 5; i++) {
    const leg = group(g, -0.63, 0, -0.49)
    leg.rotation.y = i * 1.257
    box(leg, 0x526963, 0, 0.16, 0.27, 0.11, 0.092, 0.57)
    ball(leg, 0x42524c, 0, 0.097, 0.51, 0.094)
  }
  box(g, teal, -0.63, 0.79, -0.42, 1.13, 0.22, 1, 0.11)
  box(g, 0x64b6aa, -0.63, 1.35, -0.95, 1.17, 1.35, 0.24, 0.115).rotation.x = -0.1
}

export function furnish(scene: T.Object3D) {
  const p = group(scene)
  box(p, 0xb57444, 0, -0.28, 0, 7.28, 0.46, 6.28, 0.18)
  box(p, 0xffd291, 0, -0.14, 0, 7.34, 0.23, 6.34, 0.105)
  for (let i = 0; i < 14; i++) {
    const z = -2.925 + i * 0.45
    const split = -2.9 + ((i * 2.43) % 5.8)
    for (const [a, b] of [
      [-3.59, split],
      [split, 3.59],
    ])
      box(
        p,
        [0xf7c886, 0xf1b977, 0xf6c482, 0xfbd294][i % 4],
        (a + b) / 2,
        -0.046,
        z,
        b - a - 0.009,
        0.1,
        0.444,
        0.014,
      )
  }
  for (const side of [0, 1]) {
    const w = side ? 6.36 : 7.28
    const wall = group(p, side ? -3.575 : 0, 0, side ? 0 : -3.068)
    if (side) wall.rotation.y = Math.PI / 2
    box(wall, 0xb5dcc1, 0, 2, 0, w, 4, 0.2, 0.055)
    box(wall, 0x70b8a4, 0, 0.51, 0.115, w, 1.02, 0.06)
    for (let j = -w / 2 + 0.11; j < w / 2; j += 0.29) box(wall, 0x90c9b5, j, 0.5, 0.152, 0.027, 0.91, 0.018)
    for (const h of [0.1, 1.01]) box(wall, 0xffe0a1, 0, h, 0.17, w, 0.11, 0.15)
    box(wall, 0xeeb273, 0, 4, 0, w + 0.07, 0.13, 0.31, 0.06)
    box(wall, 0xebaf70, ((side ? -1 : 1) * w) / 2, 2, 0, 0.18, 4.08, 0.3, 0.05)
  }
  windowWall(p)
  cabinet(p)
  // Wall shelf, climbing vine, calendar and clock
  box(p, oak, -1.71, 2.82, -2.66, 2.85, 0.12, 0.51)
  row(p, -2.08, 2.88, -2.65, 5)
  plant(p, -2.78, 2.88, -2.61, 0.83, 0xe78157)
  for (let j = 0; j < 12; j++)
    ball(
      p,
      j % 2 ? pine : 0x78b542,
      -2.83 + 0.09 * Math.cos(j * 2),
      2.83 - j * 0.115,
      -2.37,
      0.091,
      0.149,
      0.036,
    ).rotation.z = Math.sin(j * 2)
  print(p, -0.81, 3.23, -2.65, 0.74)
  print(p, -2.04, 1.91, -2.83, 0.97)
  for (let j = 0; j < 3; j++) {
    const x = -1.21 + j * 0.36,
      y = 2 + (j % 2) * 0.24
    box(p, [pink, cream, gold][j], x, y, -2.8, 0.31, 0.39, 0.037).rotation.z = 0.12 - j * 0.12
    ball(p, dark, x, y + 0.15, -2.76, 0.034)
  }
  const clock = group(p, 1.0, 3.15, -2.81)
  cyl(clock, dark, 0, 0, 0, 0.47, 0.11).rotation.x = Math.PI / 2
  cyl(clock, paper, 0, 0, 0.067, 0.413, 0.04).rotation.x = Math.PI / 2
  for (let i = 0; i < 12; i++)
    ball(clock, dark, 0.353 * Math.sin(i * 0.524), 0.353 * Math.cos(i * 0.524), 0.09, 0.021)
  ball(clock, pink, 0, 0, 0.1, 0.038)
  const hands = group(scene, 1.0, 3.15, -2.71)
  const hour = group(hands),
    minute = group(hands)
  box(hour, dark, 0, 0.101, 0, 0.046, 0.215, 0.037)
  box(minute, dark, 0, 0.146, 0, 0.03, 0.301, 0.028)
  function setTime(now: Date) {
    const m = now.getMinutes()
    minute.rotation.z = (-m * Math.PI) / 30
    hour.rotation.z = (-(now.getHours() + m / 60) * Math.PI) / 6
  }
  line(
    p,
    dark,
    [
      [1.6, 3.89, -2.75],
      [2.6, 3.52, -2.75],
      [3.58, 3.73, -2.75],
    ],
    0.012,
  )
  for (let i = 0; i < 5; i++) {
    const x = 1.78 + i * 0.39
    box(
      p,
      [gold, pink, cream, teal, pink][i],
      x,
      3.36 + 0.28 * (x - 2.76) ** 2,
      -2.77,
      0.234,
      0.234,
      0.04,
    ).rotation.z = 0.785
  }
  plant(p, 1.28, 0, -1.72, 1.15, 0xe88b56)
  box(p, 0xe7824d, 2.55, 0.024, -2.06, 1.74, 0.045, 0.82)
  for (const x of [1.89, 3.21]) box(p, cream, x, 0.052, -2.06, 0.06, 0.012, 0.77)
  // Woven rug
  cyl(p, 0xfdf0c3, 0.06, 0.021, 0.62, 2.03, 0.034, 2.03, 72)
  cyl(p, 0x78b9ac, 0.06, 0.044, 0.62, 1.94, 0.021, 1.94, 72)
  for (const radius of [1.69, 1.79])
    ring(p, 0xffe6b6, 0.06, 0.056, 0.62, radius, 0.022).rotation.x = Math.PI / 2
  bake(p)
  const deskGroup = group(scene)
  deskGroup.rotation.y = 0.46
  desk(deskGroup)
  bake(deskGroup)
  shade(deskGroup, -0.63, 0.061, -0.46, 2, 1.52)
  shade(deskGroup, -0.3, 0.062, 0.83, 4.3, 1.86)
  shade(scene, 1.28, 0.014, -1.72, 1.14, 1.03)
  shade(scene, 0.48, 0.013, -2.57, 2.65, 1.53)
  const door = entryDoor(scene)
  door.frame.position.set(2.55, 0, -2.79)
  const cup = group(deskGroup, 1.13, 1.3, 1.26)
  cyl(cup, 0x78d5ef, 0, 0.184, 0, 0.168, 0.35, 0.144)
  ring(cup, cream, 0, 0.36, 0, 0.16, 0.016).rotation.x = Math.PI / 2
  cyl(cup, 0x278db9, 0, 0.351, 0, 0.148, 0.01)
  ring(cup, 0x68c5e8, 0.162, 0.201, 0, 0.091, 0.027)
  ball(cup, cream, 0, 0.193, 0.157, 0.055, 0.06, 0.01)
  bake(cup)
  return { cup, deskGroup, setTime, door, room: p }
}

export function dailyFlower(scene: T.Object3D) {
  // `pot` is the whole flower. `potBody` is only the pot, so a pack that ships a
  // GLB for the plant slot replaces the pot and keeps the growing stem.
  const pot = group(scene, -2.45, 0, 2.12)
  const potBody = group(pot)
  potBody.rotation.y = 0.74
  cyl(potBody, 0x67b3bf, 0, 0.279, 0, 0.419, 0.54, 0.319)
  cyl(potBody, cream, 0, 0.533, 0, 0.465, 0.135)
  cyl(potBody, 0x84482b, 0, 0.6, 0, 0.4, 0.025)
  for (const side of [-1, 1]) {
    ball(potBody, dark, 0.119 * side, 0.315, 0.367, 0.025, 0.045, 0.02)
    ball(potBody, 0xffae97, 0.204 * side, 0.278, 0.328, 0.046, 0.026, 0.024)
  }
  line(
    potBody,
    dark,
    [
      [-0.045, 0.28, 0.384],
      [0, 0.255, 0.385],
      [0.045, 0.28, 0.384],
    ],
    0.012,
  )
  shade(potBody, 0, 0.014, 0, 1.6, 1.3)
  const stem = group(pot, 0, 0.61, 0)
  stem.rotation.y = 0.74
  line(
    stem,
    0x569b4a,
    [
      [0, 0, 0],
      [0.024, 0.51, 0],
      [-0.026, 1.02, 0],
    ],
    0.044,
  )
  for (let i = 0; i < 6; i++) {
    const leaf = group(stem, 0, 0.27 + i * 0.1, 0)
    leaf.rotation.y = i * 2.79
    ball(leaf, i % 2 ? 0x6bb852 : 0x99d94e, 0.225, 0.05, 0, 0.32, 0.115, 0.165).rotation.z = 0.54
  }
  const blossom = group(stem, -0.023, 1, 0)
  blossom.rotation.x = -0.31
  for (let i = 0; i < 9; i++) {
    const petal = group(blossom)
    petal.rotation.z = (i * 2 * Math.PI) / 9
    ball(petal, 0xffce31, 0, 0.25, 0, 0.113, 0.214, 0.084)
  }
  ball(blossom, 0xc47033, 0, 0, 0.07, 0.205, 0.205, 0.1)
  for (const s of [-1, 1]) ball(blossom, dark, s * 0.077, 0.01, 0.161, 0.019, 0.03, 0.012)
  const bud = ball(stem, gold, -0.023, 1, 0, 0.125, 0.154, 0.125)
  return {
    pot,
    potBody,
    grow(cups: number, goal: number) {
      const scale = Math.min(cups / goal, 1)
      stem.scale.set(0.62 + scale * 0.38, 0.38 + 0.62 * scale, 0.62 + scale * 0.38)
      blossom.visible = cups >= goal
      bud.visible = scale >= 0.5 && !blossom.visible
    },
  }
}
