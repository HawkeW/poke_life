import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  rmSync,
  existsSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { parse as yaml } from 'yaml'
import {
  ID,
  ROOT,
  parse,
  versionCode,
  checkSources,
  inspectApk,
  inspectPe,
  inspectElf,
  certificateDigest,
  validateManifest,
  verifyArtifacts,
  publishDraft,
  run,
} from './deploy-release.mjs'
import { configureAndroidProject } from './android-project.mjs'
import sevenZip from '7zip-bin-full'
import { checkSdkPackages, SDK_PACKAGES } from './android-sdk.mjs'
import { buildServer, inspectImage, serverFile, serverTag, verifyServer } from './release-server.mjs'

const version = JSON.parse(readFileSync(path.join(ROOT, 'apps/desktop/package.json'))).version
const commit = 'a'.repeat(40)
test('SDK preflight requires the real stable package names, not an assumed API alias', () => {
  const listing = SDK_PACKAGES.map((name) => ` ${name} | 1 | package`).join('\n')
  checkSdkPackages(listing)
  assert.throws(
    () => checkSdkPackages(listing.replace('platforms;android-37.0', 'platforms;android-37')),
    /unavailable/,
  )
})
test('pnpm commands use the Node launcher without a shell on this platform', () => {
  assert.equal(run('pnpm', ['--version'], { capture: true }), '10.28.2')
})
test('bundled extractor supports NSIS rather than a limited 7za build', () => {
  assert.match(run(sevenZip.path7z, ['i'], { capture: true }), /Nsis/i)
})
function temporary(t) {
  const dir = mkdtempSync(path.join(tmpdir(), 'poke-release-test-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  return dir
}
test('requires explicit mode and stable version; rejects ambiguous/unsafe arguments', () => {
  for (const args of [
    [],
    ['--local'],
    ['--publish', '--version', '../1'],
    ['--local', '--publish', '--version', version],
    ['--ci-build', '--version', version],
    ['--local', '--version', version, '--platform', 'macos'],
    ['--local', '--version', version, '--unknown'],
  ])
    assert.throws(() => parse(args))
  assert.equal(parse(['--dry-run', '--version', version]).mode, 'dry-run')
})
test('version matches the Tauri Android formula and rejects overflow/collisions', () => {
  assert.equal(versionCode('0.5.3'), 5003)
  assert.equal(versionCode('1.2.3'), 1002003)
  for (const value of ['0.0.0', '1.1000.1', '1.1.1000', '2101.0.0']) assert.throws(() => versionCode(value))
})
test('all shipping source versions, IDs, CLI directory and icons agree', () => {
  checkSources(version)
  assert.throws(() => checkSources('0.0.1'))
  const manifest = JSON.parse(readFileSync(path.join(ROOT, 'docs/releases/current.json')))
  assert.equal(manifest.desktopIdentifier, ID)
  assert.equal(manifest.androidApplicationId, ID)
  assert.equal(manifest.version, version)
  assert.equal(manifest.androidVersionCode, versionCode(version))
})
test('generated Gradle and native paths are corrected idempotently without storing secrets', (t) => {
  const dir = temporary(t),
    old = 'com.example.stale'
  mkdirSync(path.join(dir, 'app/src/main/java/com/example/stale'), { recursive: true })
  writeFileSync(
    path.join(dir, 'app/build.gradle.kts'),
    `android { namespace = "${old}"\n defaultConfig { applicationId = "${old}" } }`,
  )
  writeFileSync(
    path.join(dir, 'app/src/main/java/com/example/stale/MainActivity.kt'),
    `package ${old}\nclass MainActivity`,
  )
  configureAndroidProject(dir)
  const once = readFileSync(path.join(dir, 'app/build.gradle.kts'), 'utf8')
  configureAndroidProject(dir)
  assert.equal(readFileSync(path.join(dir, 'app/build.gradle.kts'), 'utf8'), once)
  assert.match(once, /namespace = "com.oncew.pokelife"/)
  assert.match(once, /applicationId = "com.oncew.pokelife"/)
  assert.match(once, /System.getenv\("ANDROID_KEYSTORE_PASSWORD"\)/)
  assert.match(
    readFileSync(path.join(dir, 'app/src/main/java/com/oncew/pokelife/MainActivity.kt'), 'utf8'),
    /^package com.oncew.pokelife/,
  )
  assert.equal(existsSync(path.join(dir, 'app/src/main/java/com/example/stale/MainActivity.kt')), false)
})
test('incompatible Android templates fail rather than silently produce the wrong ID', (t) => {
  const dir = temporary(t)
  mkdirSync(path.join(dir, 'app'))
  writeFileSync(path.join(dir, 'app/build.gradle.kts'), 'android {}')
  assert.throws(() => configureAndroidProject(dir), /namespace/)
})
const badging = (v = version) =>
  `package: name='${ID}' versionCode='${versionCode(v)}' versionName='${v}'\nnative-code: 'arm64-v8a' 'x86_64'\n`
test('real APK badging contract rejects wrong ID/version, ABI omissions and debug builds', () => {
  inspectApk(badging(), version)
  for (const data of [
    badging().replace(ID, 'com.example.wrong'),
    badging('0.0.1'),
    badging().replace(" 'x86_64'", ''),
    badging() + 'application-debuggable',
  ])
    assert.throws(() => inspectApk(data, version))
})
test('PE validation checks x64, embedded identifier and fixed version resource', () => {
  const bytes = Buffer.alloc(256)
  bytes.write('MZ')
  bytes.writeUInt32LE(64, 0x3c)
  bytes.write('PE\0\0', 64)
  bytes.writeUInt16LE(0x8664, 68)
  bytes.write(ID, 80)
  bytes.writeUInt32LE(0xfeef04bd, 128)
  const [major, minor, patch] = version.split('.').map(Number)
  bytes.writeUInt32LE((major << 16) + minor, 136)
  bytes.writeUInt32LE(patch << 16, 140)
  inspectPe(bytes, version)
  assert.throws(() => inspectPe(bytes, '0.0.1'), /version/)
  bytes.writeUInt16LE(0x14c, 68)
  assert.throws(() => inspectPe(bytes, version), /x64/)
})
test('APK native payload must contain real little-endian 64-bit ELF for each ABI', () => {
  const bytes = Buffer.alloc(20)
  bytes.write('7f454c46', 0, 'hex')
  bytes[4] = 2
  bytes[5] = 1
  for (const [architecture, machine] of [
    ['arm64-v8a', 183],
    ['x86_64', 62],
  ]) {
    bytes.writeUInt16LE(machine, 18)
    inspectElf(bytes, architecture)
    assert.throws(() => inspectElf(bytes, architecture === 'x86_64' ? 'arm64-v8a' : 'x86_64'))
  }
  bytes[4] = 1
  assert.throws(() => inspectElf(bytes, 'x86_64'))
})
test('certificate parsing accepts legacy and SDK 37 signer labels but rejects ambiguity', () => {
  const digest = 'b'.repeat(64)
  for (const label of ['Signer #1', 'V2 Signer:', 'V3 Signer:', 'V3.1 Signer:']) {
    assert.equal(
      certificateDigest(`Number of signers: 1\n${label} certificate SHA-256 digest: ${digest}\n`),
      digest,
    )
  }
  assert.throws(() => certificateDigest('no certificate'))
  assert.throws(() =>
    certificateDigest(`Number of signers: 2\nSigner #1 certificate SHA-256 digest: ${digest}`),
  )
  assert.throws(() =>
    certificateDigest(
      `V2 Signer: certificate SHA-256 digest: ${digest}\nV3 Signer: certificate SHA-256 digest: ${'a'.repeat(64)}`,
    ),
  )
})
function artifactSet(dir) {
  for (const platform of ['windows', 'android', 'server']) {
    const file =
      platform === 'server'
        ? serverFile(version, commit)
        : `poke-life-${version}-${platform}.${platform === 'windows' ? 'exe' : 'apk'}`
    writeFileSync(path.join(dir, file), platform)
    writeFileSync(
      path.join(dir, `${platform}.json`),
      JSON.stringify({
        schema: 1,
        platform,
        identifier: ID,
        version,
        commit,
        file,
        sha256: createHash('sha256').update(platform).digest('hex'),
        ...(platform === 'android' ? { certificateSha256: 'c'.repeat(64) } : {}),
        ...(platform === 'server'
          ? { imageId: `sha256:${'d'.repeat(64)}`, imageTag: serverTag(commit) }
          : {}),
      }),
    )
  }
}
test('assembly writes Chinese notes/checksums only after all three artifacts verify', (t) => {
  const dir = temporary(t)
  artifactSet(dir)
  const inspected = []
  verifyArtifacts(dir, version, commit, (file, platform) => inspected.push(platform))
  assert(inspected.includes('android'))
  assert.match(readFileSync(path.join(dir, 'release-notes.md'), 'utf8'), /小满日常/)
  assert(inspected.includes('server'))
  assert.equal(readFileSync(path.join(dir, 'SHA256SUMS.txt'), 'utf8').trim().split('\n').length, 3)
  assert.match(readFileSync(path.join(dir, 'release-notes.md'), 'utf8'), /无自动迁移/)
})
test('assembly rejects checksum changes, mixed commits and missing partner artifacts', (t) => {
  const dir = temporary(t)
  artifactSet(dir)
  assert.throws(() => verifyArtifacts(dir, version, 'b'.repeat(40), () => {}), /manifest/)
  writeFileSync(path.join(dir, `poke-life-${version}-android.apk`), 'tampered')
  assert.throws(() => verifyArtifacts(dir, version, commit, () => {}), /checksum/)
  rmSync(path.join(dir, 'android.json'))
  assert.throws(() => verifyArtifacts(dir, version, commit, () => {}))
  assert.equal(existsSync(path.join(dir, 'SHA256SUMS.txt')), false)
})
test('untrusted artifact manifests cannot select arbitrary filesystem assets', () => {
  assert.throws(() =>
    validateManifest(
      {
        schema: 1,
        platform: 'android',
        identifier: ID,
        version,
        commit,
        file: '../secret',
        sha256: 'a'.repeat(64),
      },
      { platform: 'android', version, sourceCommit: commit },
    ),
  )
})
test('CI-only verification requires protected-builder signer evidence and repository Actions', (t) => {
  const dir = temporary(t)
  artifactSet(dir)
  let checked = false
  verifyArtifacts(
    dir,
    version,
    commit,
    (_file, platform, _version, expected) => {
      if (platform === 'android') {
        assert(expected === 'c'.repeat(64))
        checked = true
      }
    },
    true,
  )
  assert(checked)
  const file = path.join(dir, 'android.json')
  const manifest = JSON.parse(readFileSync(file, 'utf8'))
  delete manifest.certificateSha256
  writeFileSync(file, JSON.stringify(manifest))
  assert.throws(() => verifyArtifacts(dir, version, commit, () => {}, true), /protected builder/)
  const result = spawnSync(
    process.execPath,
    ['scripts/deploy-release.mjs', '--ci-verify', '--version', version],
    {
      cwd: ROOT,
      env: { ...process.env, GITHUB_ACTIONS: 'false', GITHUB_REPOSITORY: '' },
      encoding: 'utf8',
    },
  )
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /only allowed in repository Actions/)
})
function mockPublisher(
  t,
  {
    existing = false,
    incomplete = false,
    uploadFailure = false,
    mutate = () => {},
    listing = (draft) => [draft],
    getFailure = false,
  } = {},
) {
  const calls = []
  const output = temporary(t)
  artifactSet(output)
  verifyArtifacts(output, version, commit, () => {})
  const assets = readdirSync(output)
    .filter((name) => name !== 'release-notes.md')
    .map((name) => {
      const bytes = readFileSync(path.join(output, name))
      return {
        name,
        size: bytes.length,
        state: 'uploaded',
        digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}`,
      }
    })
  const draft = {
    id: 123,
    tag_name: `v${version}`,
    target_commitish: commit,
    draft: true,
    assets: incomplete ? [] : assets,
  }
  mutate(draft)
  let created = false
  const execute = (_command, args) => {
    calls.push(args)
    if (args[0] === 'api') {
      if (args[1].includes('/releases/tags/')) throw new Error('HTTP 404: draft unavailable by tag')
      if (args.includes('PATCH')) return ''
      if (args.includes('--paginate'))
        return JSON.stringify([created ? listing(draft) : existing ? [{ tag_name: `v${version}` }] : []])
      if (getFailure) throw new Error('HTTP 404: release unavailable')
      assert.equal(args[1], 'repos/HawkeW/poke_life/releases/123')
      return JSON.stringify(draft)
    }
    if (args[1] === 'create' && uploadFailure) throw new Error('simulated network failure')
    if (args[1] === 'create') created = true
    return ''
  }
  return { calls, execute, output }
}
test('simulated publication creates draft, verifies complete assets, then publishes once', (t) => {
  const { calls, execute, output } = mockPublisher(t)
  assert.throws(
    () => execute('gh', ['api', `repos/HawkeW/poke_life/releases/tags/v${version}`]),
    /HTTP 404/,
  )
  calls.length = 0
  publishDraft(output, version, commit, execute)
  assert(calls.find((args) => args[1] === 'create').includes('--draft'))
  assert.deepEqual(calls.at(-1), [
    'api',
    'repos/HawkeW/poke_life/releases/123',
    '--method',
    'PATCH',
    '--field',
    'draft=false',
  ])
  assert.equal(calls.filter((args) => args.includes('PATCH')).length, 1)
  assert(!calls.some((args) => args[1]?.includes('/releases/tags/')))
  const create = calls.find((args) => args[1] === 'create')
  assert.equal(create[create.indexOf('--target') + 1], commit)
})
test('duplicate release, partial upload or missing assets never reach public publication', (t) => {
  for (const options of [{ existing: true }, { incomplete: true }, { uploadFailure: true }]) {
    const { calls, execute, output } = mockPublisher(t, options)
    assert.throws(() => publishDraft(output, version, commit, execute))
    assert.equal(
      calls.some((args) => args.includes('PATCH')),
      false,
    )
  }
})
test('all seven remote assets require unique uploaded names, exact sizes and local SHA256 digests', (t) => {
  for (let index = 0; index < 7; index++) {
    for (const change of [
      (asset) => {
        asset.digest = `sha256:${'0'.repeat(64)}`
      },
      (asset) => {
        delete asset.digest
      },
      (asset) => {
        asset.state = 'new'
      },
      (asset) => {
        delete asset.state
      },
      (asset) => {
        asset.size++
      },
    ]) {
      const { calls, execute, output } = mockPublisher(t, {
        mutate: (draft) => change(draft.assets[index]),
      })
      assert.throws(() => publishDraft(output, version, commit, execute), /integrity mismatch/)
      assert.equal(
        calls.some((args) => args.includes('PATCH')),
        false,
      )
    }
  }
  for (const mutate of [
    (draft) => {
      for (const asset of draft.assets) asset.digest = `sha256:${'0'.repeat(64)}`
    },
    (draft) => {
      draft.assets[1] = { ...draft.assets[0] }
    },
    (draft) => {
      delete draft.assets
    },
    (draft) => {
      draft.assets = null
    },
    (draft) => {
      draft.assets[0] = null
    },
    (draft) => {
      draft.draft = false
    },
  ]) {
    const { calls, execute, output } = mockPublisher(t, { mutate })
    assert.throws(() => publishDraft(output, version, commit, execute), /draft kept private/)
    assert.equal(
      calls.some((args) => args.includes('PATCH')),
      false,
    )
  }
})
test('dry-run executes without tools, credentials, network or artifacts', (t) => {
  const dir = path.join(temporary(t), 'never-created')
  const result = spawnSync(
    process.execPath,
    ['scripts/deploy-release.mjs', '--dry-run', '--version', version, '--artifacts', dir],
    { cwd: ROOT, encoding: 'utf8' },
  )
  assert.equal(result.status, 0, result.stderr)
  assert.equal(JSON.parse(result.stdout).networkOrWrites, false)
  assert.equal(existsSync(dir), false)
})
test('existing-tag recovery omits old target but retains tag identity and seven asset checks', (t) => {
  const { calls, execute, output } = mockPublisher(t)
  const wrapped = (command, args, options) =>
    args[1]?.includes('/git/ref/tags/')
      ? JSON.stringify({ ref: `refs/tags/v${version}`, object: { type: 'commit', sha: commit } })
      : execute(command, args, options)
  publishDraft(output, version, commit, wrapped, true)
  assert(!calls.find((args) => args[1] === 'create').includes('--target'))
  assert(calls.at(-1).includes('PATCH'))
})
test('draft discovery and ID read failures never publish or fall back to tag lookup', (t) => {
  for (const options of [
    { listing: () => [] },
    { listing: (draft) => [draft, { ...draft, id: 456 }] },
    { listing: (draft) => [{ ...draft, id: '123' }] },
    { listing: (draft) => [{ ...draft, draft: false }] },
    { listing: (draft) => [{ ...draft, target_commitish: 'main' }] },
    { listing: (draft) => [{ ...draft, tag_name: 'v0.0.1' }] },
    { getFailure: true },
    {
      mutate: (draft) => {
        draft.id = 456
      },
      listing: (draft) => [{ ...draft, id: 123 }],
    },
    {
      mutate: (draft) => {
        draft.tag_name = 'v0.0.1'
      },
      listing: (draft) => [{ ...draft, tag_name: `v${version}` }],
    },
    {
      mutate: (draft) => {
        draft.target_commitish = 'main'
      },
      listing: (draft) => [{ ...draft, target_commitish: commit }],
    },
  ]) {
    const { calls, execute, output } = mockPublisher(t, options)
    assert.throws(() => publishDraft(output, version, commit, execute))
    assert(!calls.some((args) => args.includes('PATCH')))
    assert(!calls.some((args) => args[1]?.includes('/releases/tags/')))
  }
})
test('CI signing helper isolates and cleans temporary keystore without logging its content', (t) => {
  const dir = temporary(t)
  const content = 'isolated-test-keystore-not-a-real-key'
  const env = {
    ...process.env,
    RUNNER_TEMP: dir,
    GITHUB_ENV: path.join(dir, 'github-env'),
    ANDROID_KEYSTORE_BASE64: Buffer.from(content).toString('base64'),
  }
  const invoke = (mode) =>
    spawnSync(process.execPath, ['scripts/release-ci.mjs', mode], { cwd: ROOT, env, encoding: 'utf8' })
  const created = invoke('keystore')
  assert.equal(created.status, 0, created.stderr)
  assert.equal(created.stdout + created.stderr, '')
  assert.equal(readFileSync(path.join(dir, 'poke-life-release.jks'), 'utf8'), content)
  assert.equal(readFileSync(env.GITHUB_ENV, 'utf8').includes(content), false)
  assert.notEqual(invoke('keystore').status, 0, 'Never overwrite an existing private key')
  assert.equal(invoke('clean-keystore').status, 0)
  assert.equal(existsSync(path.join(dir, 'poke-life-release.jks')), false)
})
test('CI context rejects PRs and malformed versions before any git/network operations', () => {
  for (const env of [
    { GITHUB_EVENT_NAME: 'pull_request', GITHUB_REF: 'refs/pull/1/merge', RELEASE_VERSION: version },
    { GITHUB_EVENT_NAME: 'push', GITHUB_REF: 'refs/tags/v1.0.0;anything' },
  ]) {
    const result = spawnSync(process.execPath, ['scripts/release-ci.mjs', 'context'], {
      cwd: ROOT,
      env: { ...process.env, ...env },
      encoding: 'utf8',
    })
    assert.notEqual(result.status, 0)
    assert.match(result.stderr, /Invalid release version|Manual builds must run from main/)
  }
})
test('workflow YAML is valid, check gates both builds and publication; secrets stay isolated', () => {
  const checks = yaml(readFileSync(path.join(ROOT, '.github/workflows/check.yml'), 'utf8'))
  const release = yaml(readFileSync(path.join(ROOT, '.github/workflows/release.yml'), 'utf8'))
  assert('pull_request' in checks.on && 'main' === checks.on.push.branches[0])
  assert.equal(checks.permissions.contents, 'read')
  assert.equal(release.concurrency['cancel-in-progress'], false)
  assert.match(release.concurrency.group, /format\('v\{0\}'/)
  for (const platform of ['windows', 'android']) assert(release.jobs[platform].needs.includes('checks'))
  assert.deepEqual(release.jobs.verify.needs, ['context', 'windows', 'android', 'server'])
  assert.equal(release.jobs['android-sdk'], undefined)
  assert.deepEqual(release.jobs.server.needs, ['context', 'checks'])
  assert.equal(release.jobs.server.environment, undefined)
  assert.equal(JSON.stringify(release.jobs.server).includes('secrets.'), false)
  assert.equal(JSON.stringify(release).includes('server-production'), false)
  assert.deepEqual(release.jobs.publish.needs, ['context', 'verify'])
  assert.equal(JSON.stringify(release.jobs.verify).includes('secrets.'), false)
  assert.equal(release.jobs.verify.environment, undefined)
  assert(release.jobs.verify.steps.some((step) => step.run?.includes('--ci-verify --version')))
  assert.equal(release.jobs.publish.permissions.contents, 'write')
  assert.equal(release.jobs.publish.if, "needs.context.outputs.publish == 'true'")
  assert.equal(JSON.stringify(release.jobs.windows).includes('secrets.'), false)
  assert.equal(JSON.stringify(checks).includes('secrets.'), false)
  assert.equal(JSON.stringify(release.jobs.publish).includes('KEYSTORE'), false)
  assert(
    release.jobs.android.steps.some(
      (step) => step.if === 'always()' && step.run.includes('clean-keystore'),
    ),
  )
  for (const workflow of [checks, release])
    for (const job of Object.values(workflow.jobs))
      for (const step of job.steps ?? []) {
        if (step.uses)
          assert.match(step.uses, /@[a-f\d]{40}$/, 'Actions must use immutable reviewed commits')
        assert(!/powershell|pwsh|\.ps1/i.test(step.run ?? ''))
        assert(!step.run?.includes('${{'), 'Untrusted context must be passed via environment')
      }
})
test('server archive binds loaded config, Linux amd64, SHA tag and revision', () => {
  const image = {
    Os: 'linux',
    Architecture: 'amd64',
    Id: `sha256:${'d'.repeat(64)}`,
    RepoTags: [serverTag(commit)],
    Config: { Labels: { 'org.opencontainers.image.revision': commit } },
  }
  assert.equal(inspectImage(image, commit), image.Id)
  for (const change of [
    { Architecture: 'arm64' },
    { Os: 'windows' },
    { RepoTags: ['latest'] },
    { Config: {} },
  ])
    assert.throws(() => inspectImage({ ...image, ...change }, commit))
  const calls = []
  const execute = (command, args) => {
    calls.push([command, args])
    if (command === 'python3') return 'd'.repeat(64)
    if (args[0] === 'image') return JSON.stringify([image])
    return ''
  }
  verifyServer('archive.tar', { commit, imageId: image.Id }, execute)
  assert(calls.some(([cmd, args]) => cmd === 'docker' && args[0] === 'load'))
  assert.throws(
    () => verifyServer('archive.tar', { commit, imageId: `sha256:${'e'.repeat(64)}` }, execute),
    /config mismatch/,
  )
})
test('missing or altered server evidence prevents assembling the unified release', (t) => {
  const dir = temporary(t)
  artifactSet(dir)
  const manifestFile = path.join(dir, 'server.json')
  const manifest = JSON.parse(readFileSync(manifestFile))
  writeFileSync(manifestFile, JSON.stringify({ ...manifest, commit: 'b'.repeat(40) }))
  assert.throws(() => verifyArtifacts(dir, version, commit, () => {}), /manifest/)
  writeFileSync(manifestFile, JSON.stringify(manifest))
  writeFileSync(path.join(dir, manifest.file), 'tampered')
  assert.throws(() => verifyArtifacts(dir, version, commit, () => {}), /checksum/)
  rmSync(manifestFile)
  assert.throws(() => verifyArtifacts(dir, version, commit, () => {}))
})
test('containerd descriptor IDs differ from config IDs without weakening loaded config checks', () => {
  const configId = 'd'.repeat(64)
  const image = {
    Os: 'linux',
    Architecture: 'amd64',
    Id: `sha256:${'e'.repeat(64)}`,
    RepoTags: [serverTag(commit)],
    Config: { Labels: { 'org.opencontainers.image.revision': commit } },
  }
  let configReads = 0
  let wrongLoadedConfig = false
  const execute = (command, args) => {
    if (command === 'python3') {
      configReads++
      return wrongLoadedConfig && configReads % 2 === 0 ? 'f'.repeat(64) : configId
    }
    if (args[0] === 'image') return JSON.stringify([image])
    return ''
  }
  const manifest = { commit, imageId: `sha256:${configId}` }
  verifyServer('isolated.tar', manifest, execute)
  assert.equal(configReads, 2)
  wrongLoadedConfig = true
  assert.throws(() => verifyServer('isolated.tar', manifest, execute), /loaded image mismatch/)
})
test('server builder exports the exact SHA image without deployment or signing operations', (t) => {
  const dir = temporary(t)
  const image = {
    Os: 'linux',
    Architecture: 'amd64',
    Id: `sha256:${'d'.repeat(64)}`,
    RepoTags: [serverTag(commit)],
    Config: { Labels: { 'org.opencontainers.image.revision': commit } },
  }
  const calls = []
  const execute = (command, args) => {
    calls.push([command, args])
    if (command === 'python3') return 'd'.repeat(64)
    if (args[0] === 'image') return JSON.stringify([image])
    if (args[0] === 'save') writeFileSync(args[2], 'test-docker-save')
    return ''
  }
  buildServer(version, commit, dir, execute)
  const build = calls.find(([, args]) => args[0] === 'build')[1]
  assert(build.includes('linux/amd64'))
  assert(build.includes('Dockerfile.sync'))
  assert(build.includes(`org.opencontainers.image.revision=${commit}`))
  assert(build.includes(serverTag(commit)))
  validateManifest(JSON.parse(readFileSync(path.join(dir, 'server.json'))), {
    version,
    platform: 'server',
    sourceCommit: commit,
  })
  assert(
    calls.every(
      ([command, args]) =>
        command === 'python3' ||
        (command === 'docker' && ['build', 'image', 'save', 'load'].includes(args[0])),
    ),
  )
})
