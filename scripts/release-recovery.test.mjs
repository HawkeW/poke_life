import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { parse as yaml } from 'yaml'
import {
  RECOVERY as c,
  validateOrigin,
  validateArchive,
  validateRecoveryContext,
  recover,
} from './release-recovery.mjs'

const environment = {
  GITHUB_ACTIONS: 'true',
  GITHUB_REPOSITORY: c.repository,
  GITHUB_EVENT_NAME: 'workflow_dispatch',
  GITHUB_REF: 'refs/heads/main',
  GITHUB_WORKFLOW_REF: `${c.repository}/.github/workflows/release.yml@refs/heads/main`,
  RELEASE_VERSION: c.version,
  RELEASE_PUBLISH: 'true',
  RELEASE_RECOVERY: 'true',
}
function source() {
  const run = {
    id: c.run,
    workflow_id: c.workflowId,
    repository: { id: c.repositoryId, full_name: c.repository },
    head_repository: { id: c.repositoryId, full_name: c.repository },
    path: '.github/workflows/release.yml',
    event: 'push',
    head_branch: c.tag,
    head_sha: c.application,
  }
  const jobs = ['windows', 'android'].map((name) => ({
    name,
    run_id: c.run,
    head_sha: c.application,
    status: 'completed',
    conclusion: 'success',
  }))
  const artifacts = ['windows', 'android'].map((platform, index) => ({
    id: index === 0 ? c.windowsArtifact : 123456,
    name: `release-${platform}`,
    size_in_bytes: 5,
    digest: index === 0 ? c.windowsDigest : `sha256:${'a'.repeat(64)}`,
    expired: false,
    workflow_run: {
      id: c.run,
      repository_id: c.repositoryId,
      head_repository_id: c.repositoryId,
      head_branch: c.tag,
      head_sha: c.application,
    },
  }))
  return { run, jobs, artifacts }
}
test('fixed recovery accepts only protected main dispatch and immutable source metadata', () => {
  validateRecoveryContext(environment)
  for (const patch of [
    { GITHUB_REF: 'refs/tags/v0.5.4' },
    { GITHUB_REPOSITORY: 'fork/repo' },
    { GITHUB_EVENT_NAME: 'push' },
    { RELEASE_VERSION: '0.5.5' },
    { RELEASE_PUBLISH: 'false' },
    { RELEASE_RECOVERY: 'false' },
    { GITHUB_WORKFLOW_REF: 'other' },
  ])
    assert.throws(() => validateRecoveryContext({ ...environment, ...patch }))
  const s = source()
  assert.equal(validateOrigin(s.run, s.jobs, s.artifacts).length, 2)
  for (const patch of [
    { repository: { id: 1, full_name: c.repository } },
    { head_repository: { id: 1, full_name: c.repository } },
    { id: 1 },
    { path: 'another.yml' },
    { event: 'workflow_dispatch' },
    { head_branch: 'main' },
    { head_sha: c.tools },
  ])
    assert.throws(() => validateOrigin({ ...s.run, ...patch }, s.jobs, s.artifacts))
})
test('both successful jobs and unique nonexpired artifacts with exact provenance are mandatory', () => {
  for (const mutate of [
    (s) => {
      s.jobs.pop()
    },
    (s) => {
      s.jobs.push({ ...s.jobs[0] })
    },
    (s) => {
      s.jobs[1].conclusion = 'failure'
    },
    (s) => {
      s.jobs[1].status = 'waiting'
    },
    (s) => {
      s.jobs[0].run_id++
    },
    (s) => {
      s.jobs[0].head_sha = c.tools
    },
    (s) => {
      s.artifacts.pop()
    },
    (s) => {
      s.artifacts.push({ ...s.artifacts[0] })
    },
    (s) => {
      s.artifacts[0].id++
    },
    (s) => {
      s.artifacts[0].digest = `sha256:${'b'.repeat(64)}`
    },
    (s) => {
      s.artifacts[1].expired = true
    },
    (s) => {
      delete s.artifacts[1].digest
    },
    (s) => {
      s.artifacts[1].workflow_run.head_sha = c.tools
    },
    (s) => {
      s.artifacts[1].workflow_run.repository_id++
    },
    (s) => {
      s.artifacts[1].workflow_run.id++
    },
  ]) {
    const s = source()
    mutate(s)
    assert.throws(() => validateOrigin(s.run, s.jobs, s.artifacts))
  }
})
test('downloaded archive requires exact byte size and SHA256', () => {
  const bytes = Buffer.from('fixture'),
    artifact = {
      size_in_bytes: bytes.length,
      digest: `sha256:${createHash('sha256').update(bytes).digest('hex')}`,
    }
  validateArchive(bytes, artifact)
  assert.throws(() => validateArchive(Buffer.from('fixturE'), artifact))
  assert.throws(() => validateArchive(bytes, { ...artifact, size_in_bytes: 1 }))
})
function simulation(t, mutate = () => {}) {
  const base = mkdtempSync(path.join(tmpdir(), 'release-recovery-test-'))
  t.after(() => rmSync(base, { recursive: true, force: true }))
  const app = path.join(base, '.release-application'),
    tools = path.join(base, '.release-tools'),
    calls = [],
    s = source()
  for (const file of [
    'apps/desktop/package.json',
    'apps/desktop/src-tauri/tauri.conf.json',
    'docs/releases/current.json',
  ]) {
    mkdirSync(path.dirname(path.join(app, file)), { recursive: true })
    writeFileSync(path.join(app, file), JSON.stringify({ version: c.version }))
  }
  const release = {
    run: (command, args, options = {}) => {
      calls.push({ command, args, options })
      if (command === 'git') {
        if (args[0] === 'merge-base') return ''
        return options.cwd === tools ? c.tools : c.application
      }
      if (command === 'gh') {
        const endpoint = args[1]
        if (endpoint.includes('/git/ref/tags/')) {
          s.tagReads = (s.tagReads ?? 0) + 1
          return JSON.stringify({
            ref: `refs/tags/${c.tag}`,
            object: {
              type: 'commit',
              sha: s.tagReads > 1 ? (s.changedTag ?? c.application) : c.application,
            },
          })
        }
        if (endpoint.endsWith(`actions/runs/${c.run}`)) return JSON.stringify(s.run)
        if (endpoint.endsWith('actions/workflows/release.yml'))
          return JSON.stringify({ id: c.workflowId, path: '.github/workflows/release.yml' })
        if (endpoint.includes('/jobs?')) return JSON.stringify([{ jobs: s.jobs }])
        if (endpoint.includes('/artifacts?')) return JSON.stringify([{ artifacts: s.artifacts }])
        return JSON.stringify(s.artifacts.find((a) => endpoint.endsWith(`/artifacts/${a.id}`)))
      }
      if (command === 'python3') {
        const output = args[3],
          binary = args[4],
          manifest = args[5]
        writeFileSync(path.join(output, binary), 'binary')
        writeFileSync(path.join(output, manifest), '{}')
      }
      return ''
    },
    checkSources: (version) => assert.equal(version, c.version),
    validateManifest: (_manifest, context) => assert.equal(context.sourceCommit, c.application),
    validateBinary: (_file, platform) => calls.push({ binary: platform }),
    verifyArtifacts: (output, version, sha) => {
      assert.equal(sha, c.application)
      writeFileSync(path.join(output, 'release-notes.md'), '中文说明\n')
      calls.push({ verify: true })
    },
    publishDraft: (output, version, sha) => {
      assert.equal(sha, c.application)
      calls.push({ publish: true, notes: readFileSync(path.join(output, 'release-notes.md'), 'utf8') })
    },
  }
  const dependencies = {
    env: environment,
    release,
    server: {
      buildServer: (version, sha, output, execute) => {
        assert.equal(sha, c.application)
        execute('docker', ['build', '-f', 'Dockerfile.sync', '.'])
        calls.push({ build: true })
      },
    },
    download: (zip) => writeFileSync(zip, 'dummy'),
    validateArchive: (_bytes, artifact) =>
      assert.deepEqual(
        s.artifacts.find((a) => a.id === artifact.id),
        artifact,
      ),
  }
  mutate({ s, dependencies })
  return { base, dependencies, calls, app }
}
test('simulated recovery reuses both clients, builds original app and publishes with fixed module functions', async (t) => {
  const s = simulation(t)
  await recover(s.base, s.dependencies)
  assert.deepEqual(
    s.calls.filter((c) => c.binary).map((c) => c.binary),
    ['windows', 'android'],
  )
  assert.equal(s.calls.filter((c) => c.build).length, 1)
  assert.equal(s.calls.filter((c) => c.publish).length, 1)
  assert.equal(s.calls.find((c) => c.command === 'docker').options.cwd, s.app)
  const notes = s.calls.find((c) => c.publish).notes
  for (const expected of [
    c.tools,
    c.application,
    String(c.run),
    String(c.windowsArtifact),
    c.windowsDigest,
  ])
    assert(notes.includes(expected))
})
test('simulated recovery refuses missing Android or bad archives before server build/publication', async (t) => {
  for (const mutate of [
    ({ s }) => {
      s.artifacts.pop()
    },
    ({ s }) => {
      s.jobs[1].status = 'waiting'
    },
    ({ dependencies }) => {
      dependencies.validateArchive = () => {
        throw new Error('wrong digest')
      }
    },
  ]) {
    const s = simulation(t, mutate)
    await assert.rejects(recover(s.base, s.dependencies))
    assert(!s.calls.some((c) => c.publish || c.build))
  }
})
test('recovery workflow pins both checkouts and retains protected write permission without private keys', () => {
  const workflow = yaml(readFileSync(new URL('../.github/workflows/release.yml', import.meta.url), 'utf8')),
    job = workflow.jobs.recovery
  assert.equal(job.environment, 'release')
  assert.equal(job.permissions.contents, 'write')
  assert.equal(job.permissions.actions, 'read')
  assert(job.if.includes("github.ref == 'refs/heads/main'"))
  assert(job.steps.some((s) => s.with?.ref === c.tools))
  assert(job.steps.some((s) => s.with?.ref === c.application))
  assert(!JSON.stringify(job).includes('KEYSTORE'))
  assert(!JSON.stringify(job).includes('server-production'))
})
test('remote tag changing after verification prevents publication', async (t) => {
  const s = simulation(t, ({ s }) => {
    s.changedTag = c.tools
  })
  await assert.rejects(recover(s.base, s.dependencies), /remote tag changed/)
  assert(!s.calls.some((c) => c.publish))
})
