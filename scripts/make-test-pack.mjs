// Deterministic generator for the external .pokepack test fixture. It builds
// placeholder art and minimal valid GLB models; final art is produced separately.
// Run: node scripts/make-test-pack.mjs
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { deflateRawSync, deflateSync } from 'node:zlib'
import { createHash } from 'node:crypto'

const out = join(import.meta.dirname, '..', 'fixtures', 'pokepack')
const dir = join(out, 'test-replace')
mkdirSync(dir, { recursive: true })

const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c >>> 0
})
function crc32(bytes) {
  let c = 0xffffffff
  for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function sha256(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function chunk(kind, data) {
  const body = Buffer.concat([Buffer.from(kind, 'latin1'), data])
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(body))
  return Buffer.concat([len, body, crc])
}
function png(width, height, paint) {
  const raw = Buffer.alloc((width * 4 + 1) * height)
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = paint(x, y)
      const at = y * (width * 4 + 1) + 1 + x * 4
      raw[at] = r
      raw[at + 1] = g
      raw[at + 2] = b
      raw[at + 3] = a
    }
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 6
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

function glb({ nodes, animations = [], color = [0.85, 0.35, 0.55, 1] }) {
  const positions = new Float32Array([
    -0.5, 0, -0.5, 0.5, 0, -0.5, -0.5, 0.5, -0.5, 0.5, 0.5, -0.5,
    -0.5, 0, 0.5, 0.5, 0, 0.5, -0.5, 0.5, 0.5, 0.5, 0.5, 0.5,
  ])
  const indices = new Uint16Array([
    0, 1, 2, 1, 3, 2, 4, 6, 5, 5, 6, 7, 0, 4, 1, 1, 4, 5,
    2, 3, 6, 3, 7, 6, 0, 2, 4, 2, 6, 4, 1, 5, 3, 3, 5, 7,
  ])
  const times = new Float32Array([0, 1])
  const motion = new Float32Array([0, 0, 0, 0, 0.12, 0])
  const buffers = [positions, indices, times, motion]
  const views = []
  const accessors = []
  let offset = 0
  const names = ['POSITION', 'INDICES', 'TIME', 'MOTION']
  buffers.forEach((data, i) => {
    const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength)
    views.push({ buffer: 0, byteOffset: offset, byteLength: bytes.length, ...(i === 0 ? { target: 34962 } : i === 1 ? { target: 34963 } : {}) })
    offset += bytes.length
  })
  accessors.push({ bufferView: 0, componentType: 5126, count: 8, type: 'VEC3', min: [-0.5, 0, -0.5], max: [0.5, 0.5, 0.5] })
  accessors.push({ bufferView: 1, componentType: 5123, count: 36, type: 'SCALAR' })
  accessors.push({ bufferView: 2, componentType: 5126, count: 2, type: 'SCALAR', min: [0], max: [1] })
  accessors.push({ bufferView: 3, componentType: 5126, count: 2, type: 'VEC3' })
  const json = {
    asset: { version: '2.0', generator: 'poke-life test fixture' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: nodes.map((node, i) => ({
      name: node.name,
      ...(i === 0 ? { mesh: 0, children: nodes.slice(1).map((_, j) => j + 1) } : {}),
      ...(node.translation ? { translation: node.translation } : {}),
    })),
    meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1, material: 0 }] }],
    materials: [{ pbrMetallicRoughness: { baseColorFactor: color, metallicFactor: 0, roughnessFactor: 0.8 } }],
    bufferViews: views,
    accessors,
    buffers: [{ byteLength: offset }],
    ...(animations.length
      ? {
          animations: animations.map((name) => ({
            name,
            samplers: [{ input: 2, output: 3, interpolation: 'LINEAR' }],
            channels: [{ sampler: 0, target: { node: 0, path: 'translation' } }],
          })),
        }
      : {}),
  }
  let jsonBytes = Buffer.from(JSON.stringify(json))
  while (jsonBytes.length % 4) jsonBytes = Buffer.concat([jsonBytes, Buffer.from(' ')])
  const bin = Buffer.concat(buffers.map((b) => Buffer.from(b.buffer, b.byteOffset, b.byteLength)))
  const binPadded = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)])
  const header = Buffer.alloc(12)
  header.write('glTF', 0, 'latin1')
  header.writeUInt32LE(2, 4)
  header.writeUInt32LE(12 + 8 + jsonBytes.length + 8 + binPadded.length, 8)
  const jsonHead = Buffer.alloc(8)
  jsonHead.writeUInt32LE(jsonBytes.length, 0)
  jsonHead.writeUInt32LE(0x4e4f534a, 4)
  const binHead = Buffer.alloc(8)
  binHead.writeUInt32LE(binPadded.length, 0)
  binHead.writeUInt32LE(0x004e4942, 4)
  return Buffer.concat([header, jsonHead, jsonBytes, binHead, binPadded])
}

// --- 2D placeholder art (distinct from the official palette so replacement is obvious) ---
const personSheet = png(128, 352, (x, y) => {
  const col = Math.floor(x / 32)
  const row = Math.floor(y / 11 * 0 + y / 32)
  const fx = x % 32
  const fy = y % 32
  const bob = col % 2
  const inBody = fx >= 9 && fx <= 22 && fy >= 12 + bob && fy <= 29
  const inHead = fx >= 11 && fx <= 20 && fy >= 5 + bob && fy <= 13
  const inLegs = (fx >= 10 && fx <= 14 || fx >= 17 && fx <= 21) && fy >= 24 && fy <= 30
  if (inHead) return [255, 214, 170, 255]
  if (inBody) return [66, 165, 245, 255]
  if (inLegs) return [40, 60, 90, 255]
  return [0, 0, 0, 0]
})
const room = png(480, 270, (x, y) => {
  if (y < 150) return [40 + Math.floor(y / 4), 70, 140, 255]
  return [150 + Math.floor(x / 12), 95, 70, 255]
})
const roomFront = png(480, 270, (x, y) => (y >= 20 && y <= 42 ? [255, 235, 59, 180] : [0, 0, 0, 0]))

const files = new Map([
  ['person.png', personSheet],
  ['room.png', room],
  ['room-front.png', roomFront],
  ['person.glb', glb({ nodes: [{ name: 'root' }, { name: 'head', translation: [0, 1.5, 0] }], animations: ['idle', 'walk-loop'], color: [0.2, 0.6, 0.95, 1] })],
  ['room.glb', glb({ nodes: [{ name: 'root' }, { name: 'door', translation: [2, 0, -2] }, { name: 'desk', translation: [-0.6, 0, -0.4] }, { name: 'sofa', translation: [2.5, 0, 0.4] }], color: [0.45, 0.4, 0.75, 1] })],
  ['desk.glb', glb({ nodes: [{ name: 'root' }, { name: 'desk', translation: [0, 0.5, 0] }], color: [0.8, 0.6, 0.3, 1] })],
  ['cup.glb', glb({ nodes: [{ name: 'root' }, { name: 'liquid', translation: [0, 0.2, 0] }], color: [0.2, 0.8, 0.9, 1] })],
  ['cat.glb', glb({ nodes: [{ name: 'root' }, { name: 'head', translation: [0, 0.4, 0] }], color: [1, 0.6, 0.2, 1] })],
])

const fileEntries = [...files.entries()]
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([path, data]) => ({
    path,
    sha256: sha256(data),
    bytes: data.length,
    mime: path.endsWith('.png') ? 'image/png' : 'model/gltf-binary',
  }))

const FRAME = 32
const CLIPS = ['idle', 'walk', 'sit', 'work', 'rest', 'sleep', 'drink', 'wave', 'yay', 'stretch', 'cat']
const furniture = (id, kind, anchor, occludes, rect, file, position, node) => ({
  id,
  kind,
  anchor,
  occludes,
  renderers: {
    '2d': { rect },
    '3d': { file, position, node },
  },
})
const manifest = {
  schemaVersion: 2,
  id: 'test.replace',
  version: '1.0.0',
  name: '测试替换包 · 蓝衣人和星夜小屋',
  license: 'Test fixture; repository license',
  styles: [{ id: 'test.style', name: '测试粗像素', scale: 'coarse' }],
  people: [{ id: 'test.person', name: '测试人 · 蓝衣', body: 'human.standard', identity: 'test.human' }],
  interactions: [
    { id: 'test.drink', kind: 'drink', label: '测试喝水', slot: 'test.cup', anchor: [0.24, 0.7] },
    { id: 'test.cat', kind: 'cat', label: '摸摸测试猫', slot: 'test.cat', anchor: [0.72, 0.83] },
    { id: 'test.exit', kind: 'exit', label: '测试出门', slot: 'test.room', anchor: [0.93, 0.9], node: 'door' },
    { id: 'test.person', kind: 'person', label: '测试人', anchor: [0.5, 0.85] },
  ],
  slots: {
    scene: [{ id: 'test.room', kind: 'room' }],
    furniture: [
      { id: 'test.desk', kind: 'desk' },
      { id: 'test.cup', kind: 'cup' },
      { id: 'test.cat', kind: 'cat' },
      { id: 'test.sofa', kind: 'sofa' },
    ],
  },
  sprites: [
    {
      person: 'test.person',
      style: 'test.style',
      body: 'human.standard',
      renderers: {
        '2d': {
          file: 'person.png',
          frame: [FRAME, FRAME],
          columns: 4,
          rows: 11,
          transparent: true,
          directions: ['right'],
          mirrorLeft: true,
          anchor: [0.5, 0.97],
          seat: [0.5, 0.72],
          clips: Object.fromEntries(
            CLIPS.map((action, i) => [
              action,
              { row: i, frames: action === 'walk' ? 4 : 2, fps: action === 'walk' ? 8 : 4 },
            ]),
          ),
        },
        '3d': {
          file: 'person.glb',
          clips: [
            { name: 'idle', start: 0, end: 1, fps: 4 },
            { name: 'walk-loop', start: 0, end: 1, fps: 6 },
          ],
          nodes: { root: [0.5, 1], head: [0.5, 0.92] },
        },
      },
    },
  ],
  rooms: [
    {
      id: 'test.room',
      name: '测试星夜小屋',
      anchors: { idle: [0.5, 0.85], walk: [0.5, 0.85], sit: [0.2, 0.74], work: [0.2, 0.74], rest: [0.8, 0.8], sleep: [0.8, 0.8] },
      furniture: [
        furniture('test.desk', 'desk', [0.2, 0.74], true, [0.08, 0.64, 0.28, 0.04], 'desk.glb', [-0.6, 0, -0.4], 'desk'),
        furniture('test.cup', 'cup', [0.24, 0.7], false, [0, 0, 0, 0], 'cup.glb', [0.4, 1.3, 0.6], 'liquid'),
        furniture('test.cat', 'cat', [0.72, 0.83], false, [0, 0, 0, 0], 'cat.glb', [2.59, 0, 1.05], 'head'),
        furniture('test.sofa', 'sofa', [0.8, 0.8], true, [0.68, 0.7, 0.28, 0.08], 'desk.glb', [2.5, 0, 0.4], 'desk'),
      ],
      variants: [
        {
          style: 'test.style',
          body: 'human.standard',
          renderers: {
            '2d': {
              file: 'room.png',
              size: [480, 270],
              layers: [{ id: 'test.front', file: 'room-front.png', size: [480, 270], order: 'front' }],
            },
            '3d': { file: 'room.glb', nodes: { root: [0.5, 0.5], door: [0.92, 0.78] } },
          },
        },
      ],
    },
  ],
  files: fileEntries,
}

const manifestText = JSON.stringify(manifest, null, 2) + '\n'
writeFileSync(join(dir, 'manifest.json'), manifestText)
writeFileSync(join(out, 'test-replace.manifest.json'), manifestText)
for (const [path, data] of files) {
  mkdirSync(join(dir, path, '..'), { recursive: true })
  writeFileSync(join(dir, path), data)
}

// Minimal deterministic ZIP writer (deflate, fixed timestamp).
function zip(entries) {
  const local = []
  const central = []
  let offset = 0
  for (const [name, data] of entries) {
    const nameBytes = Buffer.from(name, 'utf8')
    const compressed = deflateRawSync(data, { level: 9 })
    const body = compressed.length < data.length ? compressed : data
    const method = compressed.length < data.length ? 8 : 0
    const crc = crc32(data)
    const head = Buffer.alloc(30)
    head.writeUInt32LE(0x04034b50, 0)
    head.writeUInt16LE(20, 4)
    head.writeUInt16LE(0, 6)
    head.writeUInt16LE(method, 8)
    head.writeUInt16LE(0, 10)
    head.writeUInt16LE(0x5c21, 12)
    head.writeUInt32LE(crc, 14)
    head.writeUInt32LE(body.length, 18)
    head.writeUInt32LE(data.length, 22)
    head.writeUInt16LE(nameBytes.length, 26)
    head.writeUInt16LE(0, 28)
    local.push(head, nameBytes, body)
    const cd = Buffer.alloc(46)
    cd.writeUInt32LE(0x02014b50, 0)
    cd.writeUInt16LE(20, 4)
    cd.writeUInt16LE(20, 6)
    cd.writeUInt16LE(0, 8)
    cd.writeUInt16LE(method, 10)
    cd.writeUInt16LE(0, 12)
    cd.writeUInt16LE(0x5c21, 14)
    cd.writeUInt32LE(crc, 16)
    cd.writeUInt32LE(body.length, 20)
    cd.writeUInt32LE(data.length, 24)
    cd.writeUInt16LE(nameBytes.length, 28)
    cd.writeUInt16LE(0, 30)
    cd.writeUInt16LE(0, 32)
    cd.writeUInt16LE(0, 34)
    cd.writeUInt16LE(0, 36)
    cd.writeUInt32LE(0, 38)
    cd.writeUInt32LE(offset, 42)
    central.push(cd, nameBytes)
    offset += head.length + nameBytes.length + body.length
  }
  const centralBytes = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(0, 4)
  end.writeUInt16LE(0, 6)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(centralBytes.length, 12)
  end.writeUInt32LE(offset, 16)
  end.writeUInt16LE(0, 20)
  return Buffer.concat([...local, centralBytes, end])
}
const archive = zip([['manifest.json', Buffer.from(manifestText)], ...[...files.entries()].sort(([a], [b]) => a.localeCompare(b))])
writeFileSync(join(out, 'test-replace.pokepack'), archive)
console.log(`Generated ${join(out, 'test-replace.pokepack')} (${archive.length} bytes)`)
