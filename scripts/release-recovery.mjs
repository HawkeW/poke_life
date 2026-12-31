import { createHash } from 'node:crypto'
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { publishDraft as publishExistingDraft } from './deploy-release.mjs'

export const RECOVERY = Object.freeze({
  repository: 'HawkeW/poke_life',
  repositoryId: 1513750049,
  workflowId: 473838321,
  version: '0.5.4',
  tag: 'v0.5.4',
  run: 52906576077,
  tools: '9523b1c9abe4bea18bb36f522e80369f7bc57429',
  application: '97cadb36fba37d9cef2876eb2bf8897490057f33',
  windowsArtifact: 18305268668,
  windowsDigest: 'sha256:debf3509e428a98734bb02a950d8935011cab0d1506950f8ea5ec9e395387ea2',
})
export function validateOrigin(run, jobs, artifacts) {
  const c = RECOVERY
  if (
    run?.id !== c.run ||
    run.workflow_id !== c.workflowId ||
    run.repository?.id !== c.repositoryId ||
    run.repository?.full_name !== c.repository ||
    run.head_repository?.id !== c.repositoryId ||
    run.head_repository?.full_name !== c.repository ||
    run.path !== '.github/workflows/release.yml' ||
    run.event !== 'push' ||
    run.head_branch !== c.tag ||
    run.head_sha !== c.application
  )
    throw new Error('Recovery source run mismatch')
  return ['windows', 'android'].map((platform) => {
    const matchingJobs = jobs.filter((job) => job.name === platform)
    if (
      matchingJobs.length !== 1 ||
      matchingJobs[0].run_id !== c.run ||
      matchingJobs[0].head_sha !== c.application ||
      matchingJobs[0].status !== 'completed' ||
      matchingJobs[0].conclusion !== 'success'
    )
      throw new Error(`Recovery ${platform} job missing, ambiguous or unsuccessful`)
    const matchingArtifacts = artifacts.filter((artifact) => artifact.name === `release-${platform}`)
    if (matchingArtifacts.length !== 1)
      throw new Error(`Recovery ${platform} artifact missing or ambiguous`)
    const artifact = matchingArtifacts[0],
      origin = artifact.workflow_run
    if (
      !Number.isSafeInteger(artifact.id) ||
      artifact.id <= 0 ||
      artifact.expired !== false ||
      !Number.isSafeInteger(artifact.size_in_bytes) ||
      artifact.size_in_bytes <= 0 ||
      !/^sha256:[a-f\d]{64}$/.test(artifact.digest) ||
      origin?.id !== c.run ||
      origin.repository_id !== c.repositoryId ||
      origin.head_repository_id !== c.repositoryId ||
      origin.head_branch !== c.tag ||
      origin.head_sha !== c.application ||
      (platform === 'windows' && (artifact.id !== c.windowsArtifact || artifact.digest !== c.windowsDigest))
    )
      throw new Error(`Recovery ${platform} artifact provenance mismatch`)
    return { platform, artifact }
  })
}
export function validateArchive(bytes, artifact) {
  if (
    bytes.length !== artifact.size_in_bytes ||
    `sha256:${createHash('sha256').update(bytes).digest('hex')}` !== artifact.digest
  )
    throw new Error('Recovery artifact archive size/digest mismatch')
}
export function validateRecoveryContext(env) {
  if (
    env.GITHUB_ACTIONS !== 'true' ||
    env.GITHUB_REPOSITORY !== RECOVERY.repository ||
    env.GITHUB_EVENT_NAME !== 'workflow_dispatch' ||
    env.GITHUB_REF !== 'refs/heads/main' ||
    env.GITHUB_WORKFLOW_REF !== `${RECOVERY.repository}/.github/workflows/release.yml@refs/heads/main` ||
    env.RELEASE_VERSION !== RECOVERY.version ||
    env.RELEASE_PUBLISH !== 'true' ||
    env.RELEASE_RECOVERY !== 'true'
  )
    throw new Error('Recovery only supports the fixed v0.5.4 source from protected main Release dispatch')
}
const extractScript = `import sys,zipfile,stat,os
archive,destination,*expected=sys.argv[1:]
with zipfile.ZipFile(archive) as z:
 entries=z.infolist()
 if len(entries)!=len(expected) or sorted(e.filename for e in entries)!=sorted(expected): raise ValueError('unexpected artifact entries')
 for e in entries:
  mode=e.external_attr>>16
  if e.is_dir() or stat.S_ISLNK(mode) or e.file_size>1073741824: raise ValueError('invalid artifact entry')
 for e in entries:
  with open(os.path.join(destination,e.filename),'xb') as out: out.write(z.read(e))
`
export async function recover(base = process.cwd(), dependencies = {}) {
  const env = dependencies.env ?? process.env
  validateRecoveryContext(env)
  const c = RECOVERY,
    app = path.resolve(base, '.release-application'),
    tools = path.resolve(base, '.release-tools')
  const { run, checkSources, validateManifest, validateBinary, verifyArtifacts, publishDraft } =
    dependencies.release ?? (await import(pathToFileURL(path.join(tools, 'scripts/deploy-release.mjs'))))
  const { buildServer } =
    dependencies.server ?? (await import(pathToFileURL(path.join(tools, 'scripts/release-server.mjs'))))
  const git = (cwd, args) => run('git', args, { cwd, capture: true })
  if (
    git(tools, ['rev-parse', 'HEAD']) !== c.tools ||
    git(app, ['rev-parse', 'HEAD']) !== c.application ||
    git(app, ['rev-parse', `refs/tags/${c.tag}^{commit}`]) !== c.application
  )
    throw new Error('Recovery checkout/tag mismatch')
  git(base, ['merge-base', '--is-ancestor', c.tools, 'HEAD'])
  checkSources(c.version)
  for (const file of [
    'apps/desktop/package.json',
    'apps/desktop/src-tauri/tauri.conf.json',
    'docs/releases/current.json',
  ])
    if (JSON.parse(readFileSync(path.join(app, file))).version !== c.version)
      throw new Error('Application version mismatch')
  const api = (endpoint, args = []) =>
    JSON.parse(run('gh', ['api', `repos/${c.repository}/${endpoint}`, ...args], { capture: true }))
  const checkRemoteTag = () => {
    const ref = api(`git/ref/tags/${c.tag}`)
    if (
      ref?.ref !== `refs/tags/${c.tag}` ||
      ref.object?.type !== 'commit' ||
      ref.object?.sha !== c.application
    )
      throw new Error('Recovery remote tag changed')
  }
  checkRemoteTag()
  const pages = (endpoint, key) => {
    const result = api(endpoint, ['--paginate', '--slurp'])
    if (!Array.isArray(result) || result.some((page) => !Array.isArray(page?.[key])))
      throw new Error('Invalid recovery API pagination')
    return result.flatMap((page) => page[key])
  }
  const runInfo = api(`actions/runs/${c.run}`)
  const workflow = api('actions/workflows/release.yml')
  if (workflow.path !== '.github/workflows/release.yml' || runInfo.workflow_id !== workflow.id)
    throw new Error('Recovery workflow identity mismatch')
  const selected = validateOrigin(
    runInfo,
    pages(`actions/runs/${c.run}/jobs?filter=latest&per_page=100`, 'jobs'),
    pages(`actions/runs/${c.run}/artifacts?per_page=100`, 'artifacts'),
  )
  const output = path.resolve(base, 'dist/recovery'),
    archives = path.resolve(base, 'dist/recovery-archives')
  mkdirSync(output, { recursive: true })
  mkdirSync(archives, { recursive: true })
  for (const { platform, artifact } of selected) {
    const detail = api(`actions/artifacts/${artifact.id}`)
    if (JSON.stringify(detail) !== JSON.stringify(artifact)) {
      // API representations may add fields; all provenance and archive identity must still agree.
      validateOrigin(
        runInfo,
        pages(`actions/runs/${c.run}/jobs?filter=latest&per_page=100`, 'jobs'),
        selected.map((item) => (item.platform === platform ? detail : item.artifact)),
      )
      if (
        detail.id !== artifact.id ||
        detail.digest !== artifact.digest ||
        detail.size_in_bytes !== artifact.size_in_bytes
      )
        throw new Error('Artifact changed during recovery')
    }
    const zip = path.join(archives, `${artifact.id}.zip`)
    if (dependencies.download) dependencies.download(zip, artifact)
    else {
      const fd = openSync(zip, 'wx')
      try {
        const response = spawnSync(
          'gh',
          ['api', `repos/${c.repository}/actions/artifacts/${artifact.id}/zip`, '--allow-escape-sequences'],
          { stdio: ['ignore', fd, 'pipe'], windowsHide: true },
        )
        if (response.error || response.status !== 0) throw new Error('Recovery artifact download failed')
      } finally {
        closeSync(fd)
      }
    }
    ;(dependencies.validateArchive ?? validateArchive)(readFileSync(zip), artifact)
    const binary = `poke-life-${c.version}-${platform}.${platform === 'windows' ? 'exe' : 'apk'}`
    run('python3', ['-c', extractScript, zip, output, binary, `${platform}.json`], { capture: true })
    const manifest = JSON.parse(readFileSync(path.join(output, `${platform}.json`)))
    validateManifest(manifest, { version: c.version, platform, sourceCommit: c.application })
    validateBinary(path.join(output, binary), platform, c.version)
  }
  // All Docker build context and revision metadata come from the original application checkout.
  buildServer(c.version, c.application, output, (command, args, options = {}) =>
    run(command, command === 'python3' ? [path.join(tools, args[0]), ...args.slice(1)] : args, {
      ...options,
      cwd: app,
    }),
  )
  verifyArtifacts(output, c.version, c.application)
  const provenance = {
    application: c.application,
    tools: c.tools,
    orchestration: env.GITHUB_SHA,
    sourceRun: c.run,
    artifacts: selected.map(({ platform, artifact }) => ({
      platform,
      id: artifact.id,
      digest: artifact.digest,
      size: artifact.size_in_bytes,
    })),
  }
  const notes = path.join(output, 'release-notes.md')
  writeFileSync(
    notes,
    readFileSync(notes, 'utf8') +
      '\n恢复来源（应用与受信工具分离）：\n```json\n' +
      JSON.stringify(provenance, null, 2) +
      '\n```\n',
  )
  if (env.GITHUB_STEP_SUMMARY) writeFileSync(env.GITHUB_STEP_SUMMARY, readFileSync(notes))
  checkRemoteTag()
  writeFileSync(path.resolve(base, 'dist/recovery-ready'), 'verified\n')
  if (dependencies.release) publishDraft(output, c.version, c.application)
  else publishExistingDraft(output, c.version, c.application, run, true)
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  recover().catch((error) => {
    console.error(error.message)
    process.exitCode = 1
  })
