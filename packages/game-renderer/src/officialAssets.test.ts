import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { AnimationMixer } from 'three'
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js'
import { expect, test, vi } from 'vitest'
import { animatePerson } from './model'
import { officialManifest } from './officialManifest'

const root = new URL('../../../apps/desktop/public/packs/official/', import.meta.url)
// Khronos publishes the validator without TypeScript declarations.
const validator: {
  validateBytes(
    bytes: Uint8Array,
    options: { maxIssues: number },
  ): Promise<{
    issues: { numErrors: number; numWarnings: number; messages: unknown[] }
  }>
} = createRequire(import.meta.url)('gltf-validator')

test('official files match both manifests and pass strict glTF validation before loading', async () => {
  expect(JSON.parse(await readFile(new URL('manifest.json', root), 'utf8'))).toEqual(officialManifest)
  for (const file of officialManifest.files) {
    const bytes = await readFile(new URL(file.path, root))
    expect(bytes.length, file.path).toBe(file.bytes)
    expect(createHash('sha256').update(bytes).digest('hex'), file.path).toBe(file.sha256)
    if (!file.path.endsWith('.glb')) continue
    const { issues } = await validator.validateBytes(bytes, { maxIssues: 0 })
    expect(
      issues.numErrors + issues.numWarnings,
      file.path + JSON.stringify(issues.messages.slice(0, 5)),
    ).toBe(0)
  }
})

test.each(['sunny', 'river'])('%s plays every official clip and returns to idle', async (name) => {
  const path = 'models/person-' + name + '.glb'
  const declared = officialManifest.sprites.find((s) => s.renderers['3d'].file === path)!.renderers['3d']
    .clips
  expect(declared).toHaveLength(11)
  const bytes = await readFile(new URL(path, root))
  vi.stubGlobal('self', globalThis)
  vi.stubGlobal('createImageBitmap', async () => ({ width: 1, height: 1 }))
  try {
    const { scene, animations } = await new GLTFLoader().parseAsync(new Uint8Array(bytes).buffer, '')
    const mixer = new AnimationMixer(scene)
    const clips = new Map(animations.map((clip) => [clip.name, clip]))
    const animate = animatePerson({ root: scene, mixer, clips, nodes: new Map() })
    expect(clips.size).toBe(declared.length)
    for (const { name, start, end } of declared) {
      const clip = clips.get(name)!
      expect(clip.duration).toBeCloseTo(end - start, 4)
      animate(name, 0.3)
      expect(mixer.clipAction(clip).getEffectiveWeight()).toBe(1)
      expect(mixer.clipAction(clip).isRunning()).toBe(true)
      animate('', 0.3)
      expect(mixer.clipAction(clips.get('idle')!).getEffectiveWeight()).toBe(1)
      if (name !== 'idle') expect(mixer.clipAction(clip).getEffectiveWeight()).toBe(0)
    }
  } finally {
    vi.unstubAllGlobals()
  }
})
