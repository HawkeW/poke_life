import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { run } from './deploy-release.mjs'

export const serverFile = (version, commit) => `poke-life-${version}-server-${commit}.tar`
export const serverTag = (commit) => `localhost/poke-life-sync:${commit}`
export function inspectImage(image, commit) {
  if (
    image.Os !== 'linux' ||
    image.Architecture !== 'amd64' ||
    image.Config?.Labels?.['org.opencontainers.image.revision'] !== commit ||
    !image.RepoTags?.includes(serverTag(commit)) ||
    !/^sha256:[a-f\d]{64}$/.test(image.Id)
  )
    throw new Error('Server image identity/platform/revision mismatch')
  return image.Id
}
export function verifyServer(file, manifest, execute = run) {
  const configId = execute('python3', ['scripts/server-image-config.py', file], { capture: true })
  if (`sha256:${configId}` !== manifest.imageId) throw new Error('Server archive config mismatch')
  execute('docker', ['load', '--input', file], { capture: true })
  const images = JSON.parse(
    execute('docker', ['image', 'inspect', serverTag(manifest.commit)], { capture: true }),
  )
  if (images.length !== 1) throw new Error('Exactly one loaded server image required')
  inspectImage(images[0], manifest.commit)
  // Containerd uses an index/manifest digest for inspect.Id, unlike the legacy config ID.
  // Re-export the loaded tag and bind its actual config bytes to the supplied archive.
  const temporary = mkdtempSync(path.join(tmpdir(), 'poke-release-loaded-'))
  try {
    const loaded = path.join(temporary, 'loaded.tar')
    execute('docker', ['save', '--output', loaded, serverTag(manifest.commit)], { capture: true })
    const loadedConfig = execute('python3', ['scripts/server-image-config.py', loaded], { capture: true })
    if (`sha256:${loadedConfig}` !== manifest.imageId) throw new Error('Server loaded image mismatch')
  } finally {
    rmSync(temporary, { recursive: true, force: true })
  }
}
export function buildServer(version, commit, output, execute = run) {
  if (!/^[a-f\d]{40}$/.test(commit) || !/^\d+\.\d+\.\d+$/.test(version))
    throw new Error('Invalid server build context')
  mkdirSync(output, { recursive: true })
  const tag = serverTag(commit),
    file = serverFile(version, commit)
  execute('docker', [
    'build',
    '--platform',
    'linux/amd64',
    '--label',
    `org.opencontainers.image.revision=${commit}`,
    '-f',
    'Dockerfile.sync',
    '-t',
    tag,
    '.',
  ])
  const images = JSON.parse(execute('docker', ['image', 'inspect', tag], { capture: true }))
  if (images.length !== 1) throw new Error('Exactly one server image required')
  inspectImage(images[0], commit)
  execute('docker', ['save', '--output', path.join(output, file), tag])
  const imageId = `sha256:${execute('python3', ['scripts/server-image-config.py', path.join(output, file)], { capture: true })}`
  const manifest = {
    schema: 1,
    platform: 'server',
    identifier: 'com.oncew.pokelife',
    version,
    commit,
    file,
    sha256: createHash('sha256')
      .update(readFileSync(path.join(output, file)))
      .digest('hex'),
    imageId,
    imageTag: tag,
  }
  verifyServer(path.join(output, file), manifest, execute)
  writeFileSync(path.join(output, 'server.json'), JSON.stringify(manifest, null, 2) + '\n')
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    buildServer(
      process.env.RELEASE_VERSION,
      run('git', ['rev-parse', 'HEAD'], { capture: true }),
      'dist/release',
    )
  } catch (error) {
    console.error(error.message)
    process.exitCode = 1
  }
}
