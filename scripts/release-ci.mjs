import { appendFileSync, writeFileSync, rmSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { checkSources, run } from './deploy-release.mjs'

// No event text is interpolated into a shell command. No signing data is logged.
const mode = process.argv[2]
try {
  if (mode === 'context') {
    const event = process.env.GITHUB_EVENT_NAME
    const ref = process.env.GITHUB_REF ?? ''
    const version =
      event === 'push'
        ? ref.match(/^refs\/tags\/v((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/)?.[1]
        : process.env.RELEASE_VERSION
    if (!version || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(version))
      throw new Error('Invalid release version/tag')
    if (event !== 'push' && (event !== 'workflow_dispatch' || ref !== 'refs/heads/main'))
      throw new Error('Manual builds must run from main')
    checkSources(version)
    run('git', ['fetch', 'origin', 'main', '--tags'], { capture: true })
    run('git', ['merge-base', '--is-ancestor', 'HEAD', 'origin/main'], { capture: true })
    const publish = event === 'push' || process.env.RELEASE_PUBLISH === 'true'
    if (
      publish &&
      run('git', ['rev-list', '-n', '1', `v${version}`], { capture: true }) !==
        run('git', ['rev-parse', 'HEAD'], { capture: true })
    )
      throw new Error('Publishing requires an existing version tag at HEAD')
    const certificate = JSON.parse(
      readFileSync('docs/releases/current.json', 'utf8'),
    ).androidCertificateSha256
    if (!/^[a-f\d]{64}$/.test(certificate ?? '')) throw new Error('Missing public certificate pin')
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      `version=${version}\npublish=${publish}\ncertificate=${certificate}\n`,
    )
  } else if (mode === 'android-env') {
    if (!process.env.ANDROID_HOME) throw new Error('ANDROID_HOME missing')
    appendFileSync(
      process.env.GITHUB_ENV,
      `NDK_HOME=${path.join(process.env.ANDROID_HOME, 'ndk/28.2.13676358')}\n`,
    )
  } else if (mode === 'keystore') {
    const encoded = process.env.ANDROID_KEYSTORE_BASE64
    if (!encoded || !/^[A-Za-z\d+/=\r\n]+$/.test(encoded))
      throw new Error('Missing/invalid ANDROID_KEYSTORE_BASE64')
    const file = path.join(process.env.RUNNER_TEMP, 'poke-life-release.jks')
    writeFileSync(file, Buffer.from(encoded, 'base64'), { mode: 0o600, flag: 'wx' })
    appendFileSync(process.env.GITHUB_ENV, `ANDROID_KEYSTORE_PATH=${file}\n`)
  } else if (mode === 'clean-keystore') {
    rmSync(path.join(process.env.RUNNER_TEMP, 'poke-life-release.jks'), { force: true })
  } else throw new Error('Unknown CI helper mode')
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
