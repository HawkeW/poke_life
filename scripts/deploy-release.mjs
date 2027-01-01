import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  existsSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
  readdirSync,
  copyFileSync,
  mkdtempSync,
  rmSync,
  statSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createRequire } from 'node:module'
import { serverFile, serverTag, verifyServer, buildServer } from './release-server.mjs'

export const ROOT = fileURLToPath(new URL('../', import.meta.url))
export const ID = 'com.oncew.pokelife'
const TAURI = 'apps/desktop/src-tauri'
const MANIFEST = `${TAURI}/Cargo.toml`
const REPO = 'HawkeW/poke_life'
const sevenZip = () => createRequire(import.meta.url)('7zip-bin-full').path7z
const read = (file) => readFileSync(path.resolve(ROOT, file), 'utf8')
const json = (file) => JSON.parse(read(file))
export function run(
  command,
  args = [],
  { capture = false, cwd = ROOT, env = process.env, sensitive = false } = {},
) {
  // Resolve pnpm's JS entry instead of invoking a .cmd file through a shell.
  if (command === 'pnpm') {
    command = process.execPath
    const entry = process.env.npm_execpath
    if (!entry || !path.basename(entry).startsWith('pnpm'))
      throw new Error('Run this entry through pnpm deploy:release (pnpm JS launcher required)')
    args = [entry, ...args]
  }
  const result = spawnSync(command, args, {
    cwd,
    env,
    encoding: 'utf8',
    shell: false,
    windowsHide: true,
    stdio: capture || sensitive ? 'pipe' : 'inherit',
    maxBuffer: 16 * 1024 * 1024,
  })
  if (result.error || result.status !== 0)
    throw new Error(
      `${path.basename(command)} failed (${result.status ?? 'unavailable'})${sensitive ? '' : ': ' + (result.error?.message ?? result.stderr?.slice(-1200) ?? '')}`,
    )
  return result.stdout?.trim() ?? ''
}
export function parse(argv) {
  const options = { mode: '', version: '', platform: '', artifacts: 'dist/release' }
  const modes = [
    'preflight',
    'dry-run',
    'local',
    'publish',
    'ci-build',
    'ci-publish',
    'ci-verify',
    'verify',
  ]
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, '')
    if (modes.includes(key)) {
      if (options.mode) throw new Error('Choose exactly one mode')
      options.mode = key
    } else if (
      ['version', 'platform', 'artifacts'].includes(key) &&
      argv[i + 1] &&
      !argv[i + 1].startsWith('--')
    ) {
      options[key] = argv[++i]
    } else throw new Error(`Unknown or incomplete argument: ${argv[i]}`)
  }
  if (!options.mode)
    throw new Error(
      'Required: --preflight | --dry-run | --local | --publish | --ci-build | --ci-publish | --verify',
    )
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(options.version))
    throw new Error('Explicit stable --version X.Y.Z required')
  if (options.platform && !['windows', 'android'].includes(options.platform))
    throw new Error('Platform must be windows or android')
  if (options.mode === 'ci-build' && !options.platform) throw new Error('--ci-build needs --platform')
  return options
}
export function versionCode(version) {
  const [major, minor, patch] = version.split('.').map(Number)
  const code = major * 1000000 + minor * 1000 + patch
  if (minor > 999 || patch > 999 || code < 1 || code > 2100000000)
    throw new Error('Android version components out of range')
  return code
}
export function checkSources(version) {
  versionCode(version)
  const config = json(`${TAURI}/tauri.conf.json`)
  if (
    config.identifier !== ID ||
    config.version !== version ||
    json('apps/desktop/package.json').version !== version
  )
    throw new Error('Tauri/package version or identifier mismatch; bump source metadata first')
  const release = json('docs/releases/current.json')
  if (
    release.version !== version ||
    release.desktopIdentifier !== ID ||
    release.androidApplicationId !== ID ||
    release.androidVersionCode !== versionCode(version)
  )
    throw new Error('Current release metadata mismatch')
  for (const file of [
    MANIFEST,
    ...readdirSync(path.join(ROOT, TAURI, 'crates')).map((name) => `${TAURI}/crates/${name}/Cargo.toml`),
  ]) {
    if (!existsSync(path.join(ROOT, file))) continue
    const ownVersion = read(file)
      .split('[dependencies]')[0]
      .match(/^version = "([^"]+)"/m)?.[1]
    if (ownVersion !== version) throw new Error(`Version mismatch: ${file}`)
  }
  if (
    !read(`${TAURI}/android/MainActivity.kt`).startsWith(`package ${ID}\n`) &&
    !read(`${TAURI}/android/MainActivity.kt`).startsWith(`package ${ID}\r\n`)
  )
    throw new Error('Kotlin package mismatch')
  if (!read(`${TAURI}/crates/life-store/src/main.rs`).includes(`.join("${ID}")`))
    throw new Error('CLI data directory mismatch')
  for (const file of ['icons/icon.png', 'icons/icon.ico', 'icons/icon.icns'])
    if (!statSync(path.join(ROOT, TAURI, file)).size) throw new Error(`Missing icon: ${file}`)
}
function tools(platform) {
  run('cargo', ['--version'], { capture: true })
  run('rustup', ['--version'], { capture: true })
  if (platform === 'windows') {
    if (process.platform !== 'win32' || process.arch !== 'x64')
      throw new Error('Windows NSIS requires Windows x64 with MSVC/WebView2/Windows SDK')
    run(sevenZip(), ['i'], { capture: true })
  }
  if (platform === 'android') {
    run('java', ['-version'], { capture: true })
    run('jar', ['--version'], { capture: true })
    for (const key of ['ANDROID_HOME', 'NDK_HOME'])
      if (!process.env[key] || !existsSync(process.env[key])) throw new Error(`Missing ${key}`)
    androidTool('aapt2')
    androidTool('apksigner')
    for (const key of [
      'ANDROID_KEYSTORE_PATH',
      'ANDROID_KEYSTORE_PASSWORD',
      'ANDROID_KEY_ALIAS',
      'ANDROID_KEY_PASSWORD',
      'ANDROID_CERT_SHA256',
    ])
      if (!process.env[key]) throw new Error(`Missing ${key}`)
    if (!existsSync(process.env.ANDROID_KEYSTORE_PATH)) throw new Error('Keystore file missing')
    if (!/^[a-f\d]{64}$/i.test(process.env.ANDROID_CERT_SHA256.replaceAll(':', '')))
      throw new Error('Invalid expected Android certificate SHA256')
    const certificate = run(
      'keytool',
      [
        '-list',
        '-v',
        '-keystore',
        process.env.ANDROID_KEYSTORE_PATH,
        '-alias',
        process.env.ANDROID_KEY_ALIAS,
        '-storepass:env',
        'ANDROID_KEYSTORE_PASSWORD',
        '-J-Duser.language=en',
      ],
      { capture: true, sensitive: true },
    )
    const fingerprint = certificate
      .match(/SHA256:\s*([a-f\d:]+)/i)?.[1]
      ?.replaceAll(':', '')
      .toLowerCase()
    if (fingerprint !== process.env.ANDROID_CERT_SHA256.replaceAll(':', '').toLowerCase())
      throw new Error('Keystore certificate differs from ANDROID_CERT_SHA256')
  }
}
function androidTool(name) {
  const folder = path.join(process.env.ANDROID_HOME ?? '', 'build-tools', '37.0.0')
  const file = path.join(
    folder,
    name + (process.platform === 'win32' ? (name === 'apksigner' ? '.bat' : '.exe') : ''),
  )
  if (!existsSync(file)) throw new Error(`Missing Android Build Tools 37.0.0 ${name}`)
  return file
}
function apkSigner(args, options = {}) {
  // The SDK's Windows launcher is a .bat; invoke its Java jar directly on every OS.
  return run(
    'java',
    ['-jar', path.join(path.dirname(androidTool('apksigner')), 'lib', 'apksigner.jar'), ...args],
    options,
  )
}
export function filesUnder(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((item) =>
    item.isDirectory() ? filesUnder(path.join(folder, item.name)) : [path.join(folder, item.name)],
  )
}
const sha = (file) => createHash('sha256').update(readFileSync(file)).digest('hex')
export function inspectApk(output, version) {
  if (
    !output.includes(`package: name='${ID}'`) ||
    !output.includes(`versionName='${version}'`) ||
    !output.includes(`versionCode='${versionCode(version)}'`)
  )
    throw new Error('APK identity/version mismatch')
  const abis =
    output
      .match(/^native-code:\s*(.*)$/m)?.[1]
      ?.match(/'([^']+)'/g)
      ?.map((s) => s.slice(1, -1)) ?? []
  if (abis.length !== 2 || !abis.includes('arm64-v8a') || !abis.includes('x86_64'))
    throw new Error('APK must be universal ARM64 + x86_64')
  if (output.includes('application-debuggable')) throw new Error('Debuggable APK rejected')
}
export function inspectPe(bytes, version) {
  if (bytes.length < 64 || bytes.toString('ascii', 0, 2) !== 'MZ') throw new Error('Invalid PE')
  const offset = bytes.readUInt32LE(0x3c)
  if (
    offset + 6 > bytes.length ||
    bytes.toString('ascii', offset, offset + 4) !== 'PE\0\0' ||
    bytes.readUInt16LE(offset + 4) !== 0x8664
  )
    throw new Error('Expected Windows x64 PE')
  if (!bytes.includes(Buffer.from(ID)) && !bytes.includes(Buffer.from(ID, 'utf16le')))
    throw new Error('Packaged executable identifier mismatch')
  if (version) {
    const fixed = bytes.indexOf(Buffer.from([0xbd, 0x04, 0xef, 0xfe]))
    if (fixed < 0 || fixed + 16 > bytes.length) throw new Error('Missing PE version resource')
    const ms = bytes.readUInt32LE(fixed + 8),
      ls = bytes.readUInt32LE(fixed + 12)
    if (`${ms >>> 16}.${ms & 65535}.${ls >>> 16}` !== version)
      throw new Error('Packaged Windows version mismatch')
  }
}
export function inspectElf(bytes, architecture) {
  const machine = { 'arm64-v8a': 183, x86_64: 62 }[architecture]
  if (
    !machine ||
    bytes.length < 20 ||
    bytes.toString('hex', 0, 4) !== '7f454c46' ||
    bytes[4] !== 2 ||
    bytes[5] !== 1 ||
    bytes.readUInt16LE(18) !== machine
  )
    throw new Error(`APK native library architecture mismatch: ${architecture}`)
}
export function certificateDigest(output) {
  const matches = [
    ...output.matchAll(
      /^(?:Signer #\d+|V\d(?:\.\d+)? Signer):? certificate SHA-256 digest:\s*([a-f\d:]+)/gim,
    ),
  ]
  const digests = new Set(matches.map((match) => match[1].replaceAll(':', '').toLowerCase()))
  if (
    digests.size !== 1 ||
    [...digests].some((digest) => !/^[a-f\d]{64}$/.test(digest)) ||
    /Number of signers:\s*(?!1\b)\d+/i.test(output)
  )
    throw new Error('APK signer certificate is missing or ambiguous')
  return [...digests][0]
}
export function validateBinary(
  file,
  platform,
  version,
  expectedCertificate = process.env.ANDROID_CERT_SHA256,
) {
  if (platform === 'android') {
    inspectApk(run(androidTool('aapt2'), ['dump', 'badging', file], { capture: true }), version)
    const cert = apkSigner(['verify', '--verbose', '--print-certs', file], { capture: true })
    const digest = certificateDigest(cert)
    if (!digest || digest !== expectedCertificate?.replaceAll(':', '').toLowerCase())
      throw new Error('APK signing certificate mismatch')
    const native = mkdtempSync(path.join(tmpdir(), 'poke-life-apk-'))
    try {
      const dexEntries = run('jar', ['tf', path.resolve(file)], { capture: true })
        .split(/\r?\n/)
        .filter((entry) => /^classes\d*\.dex$/.test(entry))
      if (!dexEntries.length) throw new Error('APK missing DEX payload')
      run('jar', ['xf', path.resolve(file), ...dexEntries], { cwd: native, capture: true })
      if (
        !dexEntries.some((entry) =>
          readFileSync(path.join(native, entry)).includes(
            Buffer.from(`L${ID.replaceAll('.', '/')}/MainActivity;`),
          ),
        )
      )
        throw new Error('APK compiled MainActivity package mismatch')
      for (const architecture of ['arm64-v8a', 'x86_64']) {
        const entry = `lib/${architecture}/libpoke_life_lib.so`
        run('jar', ['xf', path.resolve(file), entry], { cwd: native, capture: true })
        inspectElf(readFileSync(path.join(native, entry)), architecture)
      }
    } finally {
      rmSync(native, { recursive: true, force: true })
    }
    return { certificateSha256: digest, architectures: ['arm64-v8a', 'x86_64'] }
  }
  const dir = mkdtempSync(path.join(tmpdir(), 'poke-life-nsis-'))
  try {
    run(sevenZip(), ['x', file, `-o${dir}`, '-y'], { capture: true })
    const candidates = filesUnder(dir).filter((p) => path.basename(p).toLowerCase() === 'poke-life.exe')
    if (candidates.length !== 1) throw new Error('NSIS must contain one poke-life.exe')
    inspectPe(readFileSync(candidates[0]), version)
    return { architectures: ['x86_64'], windowsSigning: 'unsigned' }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}
function commit() {
  return run('git', ['rev-parse', 'HEAD'], { capture: true })
}
export function validateManifest(manifest, { version, platform, sourceCommit }) {
  const extension = platform === 'windows' ? 'exe' : 'apk'
  if (
    manifest.schema !== 1 ||
    manifest.identifier !== ID ||
    manifest.version !== version ||
    manifest.platform !== platform ||
    manifest.commit !== sourceCommit ||
    manifest.file !==
      (platform === 'server'
        ? serverFile(version, sourceCommit)
        : `poke-life-${version}-${platform}.${extension}`) ||
    (platform === 'server' &&
      (manifest.imageTag !== serverTag(sourceCommit) || !/^sha256:[a-f\d]{64}$/.test(manifest.imageId))) ||
    !/^[a-f\d]{64}$/.test(manifest.sha256)
  )
    throw new Error(`Invalid ${platform} artifact manifest`)
}
function build(platform, version, output) {
  tools(platform)
  const pnpm = (...args) => run('pnpm', args)
  let artifact
  if (platform === 'windows') {
    const folder = path.join(ROOT, TAURI, 'target/x86_64-pc-windows-msvc/release/bundle/nsis')
    rmSync(folder, { recursive: true, force: true })
    pnpm('build', '--target', 'x86_64-pc-windows-msvc', '--bundles', 'nsis')
    const candidates = filesUnder(folder).filter((p) => p.endsWith('.exe'))
    if (candidates.length !== 1) throw new Error('Expected exactly one fresh NSIS installer')
    artifact = candidates[0]
  } else {
    if (!existsSync(path.join(ROOT, TAURI, 'gen/android/app/build.gradle.kts'))) pnpm('android:init')
    run(process.execPath, ['scripts/prepare-android.mjs'])
    const folder = path.join(ROOT, TAURI, 'gen/android/app/build/outputs/apk')
    rmSync(folder, { recursive: true, force: true })
    console.log('正在构建 Android 正式签名通用 APK；为保护凭据隐藏构建输出，首次编译可能需要数分钟。')
    run(
      'pnpm',
      [
        '--filter',
        '@poke-life/desktop',
        'android',
        'build',
        '--apk',
        '--ci',
        '--target',
        'aarch64',
        'x86_64',
      ],
      { sensitive: true },
    )
    const candidates = filesUnder(folder).filter(
      (p) => /[\\/]universal[\\/]release[\\/].*\.apk$/.test(p) && !p.includes('unsigned'),
    )
    if (candidates.length !== 1) throw new Error('Expected one signed universal release APK')
    artifact = candidates[0]
  }
  console.log(`正在验证 ${platform} 实际产物的标识、版本和架构。`)
  const evidence = validateBinary(artifact, platform, version)
  mkdirSync(output, { recursive: true })
  const file = `poke-life-${version}-${platform}.${platform === 'windows' ? 'exe' : 'apk'}`
  copyFileSync(artifact, path.join(output, file))
  writeFileSync(
    path.join(output, `${platform}.json`),
    JSON.stringify(
      {
        schema: 1,
        platform,
        identifier: ID,
        version,
        commit: commit(),
        file,
        sha256: sha(artifact),
        ...evidence,
      },
      null,
      2,
    ) + '\n',
  )
}
export function verifyArtifacts(
  output,
  version,
  sourceCommit,
  inspect = validateBinary,
  trustedSigner = false,
) {
  const manifests = ['windows', 'android', 'server'].map((platform) => {
    const manifest = JSON.parse(readFileSync(path.join(output, `${platform}.json`), 'utf8'))
    validateManifest(manifest, { platform, version, sourceCommit })
    const file = path.join(output, manifest.file)
    if (sha(file) !== manifest.sha256) throw new Error(`${platform} checksum mismatch`)
    // Publication host has no Windows runtime; Windows was inspected on its builder.
    // SHA256 binds the tested binary to its manifest, then Actions artifact provenance binds the job.
    const expectedCertificate = trustedSigner ? manifest.certificateSha256 : process.env.ANDROID_CERT_SHA256
    if (platform === 'android' && trustedSigner && !/^[a-f\d]{64}$/.test(expectedCertificate ?? ''))
      throw new Error('Missing protected builder certificate evidence')
    if (platform === 'server') {
      if (inspect === validateBinary) verifyServer(file, manifest)
      else inspect(file, platform, version)
    } else if (platform === 'android' || process.platform === 'win32')
      inspect(file, platform, version, expectedCertificate)
    return manifest
  })
  writeFileSync(
    path.join(output, 'SHA256SUMS.txt'),
    manifests.map((m) => `${m.sha256}  ${m.file}`).join('\n') + '\n',
  )
  writeFileSync(
    path.join(output, 'release-notes.md'),
    `# 小满日常 v${version}\n\n默认小屋采用 3D 场景，可切换到 2D 像素风格。更新了人物、房间和家具外观。桌面端可在小屋设置的「资源包」中导入、启用和卸载本地 .pokepack 文件。\n\nWindows x64：下载 NSIS .exe 安装包。Android：下载沿用旧正式证书的通用 APK（ARM64 / x86_64，versionCode ${versionCode(version)}）。\n\n双端沿用 v0.5.4 的应用标识 \`${ID}\`。升级前建议先同步并导出备份。若旧应用使用不同包名，本地数据无自动迁移功能，请另行安装并通过云同步恢复进度。\n\n服务端：\`${serverFile(version, sourceCommit)}\` 是 Dockerfile.sync 构建的 Linux amd64 Docker save 归档，可用 \`podman load -i ${serverFile(version, sourceCommit)}\` 加载，镜像标签 \`${serverTag(sourceCommit)}\`。仅提供镜像；生产切换继续暂停，本流程不连接生产。\n\n校验：下载 SHA256SUMS.txt，比对三个产物 SHA-256。Windows 安装包尚无 Authenticode 签名，可能出现 SmartScreen 提示。\n\n源码：${sourceCommit}\n`,
  )
  return manifests
}
export function publishDraft(output, version, sourceCommit, execute = run, existingTag = false) {
  const tag = `v${version}`
  const checkTag = () => {
    if (!existingTag) return
    const ref = JSON.parse(execute('gh', ['api', `repos/${REPO}/git/ref/tags/${tag}`], { capture: true }))
    if (ref?.ref !== `refs/tags/${tag}` || ref.object?.type !== 'commit' || ref.object.sha !== sourceCommit)
      throw new Error('Existing release tag mismatch')
  }
  checkTag()
  const assets = [
    `poke-life-${version}-windows.exe`,
    `poke-life-${version}-android.apk`,
    'SHA256SUMS.txt',
    'windows.json',
    'android.json',
    serverFile(version, sourceCommit),
    'server.json',
  ]
  const expectedAssets = assets.map((name) => {
    const file = path.join(output, name)
    return { name, size: statSync(file).size, digest: `sha256:${sha(file)}` }
  })
  // Existing release (including a failed draft) is never overwritten implicitly.
  // Authorized release listings include drafts; the tag endpoint only guarantees published releases.
  const listReleases = () => {
    const pages = JSON.parse(
      execute('gh', ['api', `repos/${REPO}/releases?per_page=100`, '--paginate', '--slurp'], {
        capture: true,
      }),
    )
    if (!Array.isArray(pages) || pages.some((page) => !Array.isArray(page)))
      throw new Error('Invalid release listing; draft kept private')
    return pages.flat()
  }
  const existing = listReleases()
  if (existing.some((release) => release.tag_name === tag))
    throw new Error('Release already exists; inspect/remove failed draft explicitly before retry')
  execute('gh', [
    'release',
    'create',
    tag,
    '--repo',
    REPO,
    '--verify-tag',
    ...(existingTag ? [] : ['--target', sourceCommit]),
    '--draft',
    '--title',
    `小满日常 v${version}`,
    '--notes-file',
    path.join(output, 'release-notes.md'),
    ...assets.map((p) => path.join(output, p)),
  ])
  const matches = listReleases().filter((release) => release?.tag_name === tag)
  if (
    matches.length !== 1 ||
    !Number.isSafeInteger(matches[0].id) ||
    matches[0].id <= 0 ||
    matches[0].draft !== true ||
    (!existingTag && matches[0].target_commitish !== sourceCommit)
  )
    throw new Error('Draft identity ambiguous or mismatched; draft kept private')
  const releaseId = matches[0].id
  const endpoint = `repos/${REPO}/releases/${releaseId}`
  const draft = JSON.parse(
    execute('gh', ['api', endpoint], {
      capture: true,
    }),
  )
  if (
    draft?.draft !== true ||
    draft.id !== releaseId ||
    draft.tag_name !== tag ||
    (!existingTag && draft.target_commitish !== sourceCommit) ||
    !Array.isArray(draft.assets) ||
    draft.assets.length !== assets.length ||
    expectedAssets.some((expected) => {
      const matches = draft.assets.filter((asset) => asset?.name === expected.name)
      return (
        matches.length !== 1 ||
        matches[0].state !== 'uploaded' ||
        expected.size <= 0 ||
        matches[0].size !== expected.size ||
        matches[0].digest !== expected.digest
      )
    })
  )
    throw new Error('Draft asset integrity mismatch; draft kept private')
  checkTag()
  execute('gh', ['api', endpoint, '--method', 'PATCH', '--field', 'draft=false'])
  checkTag()
  return sourceCommit
}
function checks() {
  run('pnpm', ['test:release'])
  run('pnpm', ['check'])
  run('pnpm', ['web'])
  run('cargo', ['fmt', '--all', '--manifest-path', MANIFEST, '--check'])
  run('cargo', [
    'clippy',
    '--workspace',
    '--locked',
    '--manifest-path',
    MANIFEST,
    '--all-targets',
    '--',
    '-D',
    'warnings',
  ])
  run('cargo', ['test', '--workspace', '--locked', '--manifest-path', MANIFEST])
}
async function launchRelease(version) {
  if (run('git', ['status', '--porcelain'], { capture: true }))
    throw new Error('Commit all changes before --publish')
  run('gh', ['auth', 'status'], { capture: true, sensitive: true })
  const remote = run('git', ['remote', 'get-url', 'origin'], { capture: true })
  if (!/^((https:\/\/github\.com\/)|(git@github\.com:))HawkeW\/poke_life(?:\.git)?$/i.test(remote))
    throw new Error('origin must be HawkeW/poke_life')
  const head = commit()
  run('git', ['fetch', 'origin', 'main', '--tags'])
  run('git', ['merge-base', '--is-ancestor', 'origin/main', head])
  if (run('git', ['tag', '--list', `v${version}`], { capture: true })) throw new Error('Tag already exists')
  checks()
  run('git', ['tag', `v${version}`, head])
  // A non-fast-forward main or duplicate remote tag rejects the whole push.
  run('git', ['push', '--atomic', 'origin', `${head}:refs/heads/main`, `refs/tags/v${version}`])
  console.log('已推送 main 与版本标签；等待同一 CI 脚本完成双端构建和发布。')
  for (let attempt = 0; attempt < 60; attempt++) {
    const runs = JSON.parse(
      run(
        'gh',
        [
          'run',
          'list',
          '--repo',
          REPO,
          '--workflow',
          'release.yml',
          '--commit',
          head,
          '--event',
          'push',
          '--json',
          'databaseId,headBranch',
        ],
        { capture: true },
      ),
    )
    const workflow = runs.find((r) => r.headBranch === `v${version}`)
    if (workflow) {
      run('gh', ['run', 'watch', String(workflow.databaseId), '--repo', REPO, '--exit-status'])
      const release = JSON.parse(
        run('gh', ['release', 'view', `v${version}`, '--repo', REPO, '--json', 'isDraft,url'], {
          capture: true,
        }),
      )
      if (release.isDraft) throw new Error('CI finished with a draft only')
      console.log(release.url)
      return
    }
    await new Promise((resolve) => setTimeout(resolve, 10000))
  }
  throw new Error('CI not found within 10 minutes; inspect GitHub Actions (do not repush tag)')
}
export async function main(argv = process.argv.slice(2)) {
  const options = parse(argv)
  const { version, mode } = options
  checkSources(version)
  const output = path.resolve(ROOT, options.artifacts)
  if (mode === 'dry-run') {
    console.log(
      JSON.stringify(
        {
          version,
          identifier: ID,
          androidVersionCode: versionCode(version),
          output,
          local:
            'checks -> Windows NSIS -> signed universal APK -> Linux amd64 server archive -> verify -> checksums',
          publish:
            'checks -> atomic push main + tag -> Actions isolated builds -> verify -> draft -> complete assets -> publish',
          commandsRun: [],
          networkOrWrites: false,
        },
        null,
        2,
      ),
    )
    return
  }
  if (mode === 'preflight') {
    for (const platform of options.platform ? [options.platform] : ['windows', 'android']) tools(platform)
    console.log('预检通过（未构建、未推送）')
    return
  }
  if (mode === 'publish') {
    await launchRelease(version)
    return
  }
  if (mode === 'local') {
    for (const platform of options.platform ? [options.platform] : ['windows', 'android']) tools(platform)
    checks()
    for (const platform of options.platform ? [options.platform] : ['windows', 'android'])
      build(platform, version, output)
    if (!options.platform) buildServer(version, commit(), output)
    if (!options.platform) verifyArtifacts(output, version, commit())
    return
  }
  if (mode === 'ci-build') {
    build(options.platform, version, output)
    return
  }
  if (mode === 'ci-publish' || mode === 'ci-verify') {
    if (
      process.env.GITHUB_ACTIONS !== 'true' ||
      process.env.GITHUB_REPOSITORY?.toLowerCase() !== REPO.toLowerCase()
    )
      throw new Error('CI verification/publication only allowed in repository Actions')
  }
  const manifests = verifyArtifacts(output, version, commit(), validateBinary, mode === 'ci-verify')
  if (mode === 'ci-publish') {
    const tagCommit = run('git', ['rev-list', '-n', '1', `v${version}`], { capture: true })
    if (tagCommit !== commit() || manifests.some((m) => m.commit !== tagCommit))
      throw new Error('Tag/checkout/artifact commit mismatch')
    publishDraft(output, version, tagCommit)
  }
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
