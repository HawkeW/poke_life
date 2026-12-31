import { execFileSync } from 'node:child_process'
import { appendFileSync, chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'

export const DEPLOYMENT_FINGERPRINT = 'SHA256:qiK+2WniQrtLrqX8GZbUuSByY22NmkETLm43ggYCGIs'
export function requireDeploymentFingerprint(value) {
  if (value !== DEPLOYMENT_FINGERPRINT) throw Error('Dedicated deployment key fingerprint mismatch')
}
export function verifyDeploymentKey(keyPath, execute = run) {
  const publicKey = execute('ssh-keygen', ['-y', '-P', '', '-f', keyPath], { timeout: 10000 })
  const fields = publicKey.trim().split(/\s+/)
  if (fields[0] !== 'ssh-ed25519' || !/^[A-Za-z0-9+/]+={0,2}$/.test(fields[1] ?? '')) throw Error('Invalid dedicated public key')
  requireDeploymentFingerprint('SHA256:' + createHash('sha256').update(Buffer.from(fields[1], 'base64')).digest('base64').replace(/=+$/, ''))
}

const run = (command, args, options = {}) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], ...options }).trim()
export function configId(value) {
  if (typeof value !== 'string' || !/^(?:sha256:)?[a-f0-9]{64}$/.test(value)) throw new Error('Invalid image config ID')
  return value.replace(/^sha256:/, '')
}
export function upgradeRequest(sha, checksum, image) {
  if (!/^[a-f0-9]{40}$/.test(sha) || !/^[a-f0-9]{64}$/.test(checksum)) throw Error('Invalid upgrade identity')
  return { command: 'sudo -n /opt/poke-life/upgrade.sh', input: `${sha} ${checksum} ${configId(image)}\n` }
}
export function resolveTarget(value, git = run) {
  if (!/^(?:[a-f0-9]{40}|refs\/tags\/[A-Za-z0-9][A-Za-z0-9._/-]{0,120})$/.test(value) || value.includes('..') || value.includes('//')) throw new Error('Use a full commit SHA or refs/tags/<tag>')
  const sha = git('git', ['rev-parse', '--verify', '--end-of-options', `${value}^{commit}`])
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error('Invalid resolved commit')
  return sha
}
export function validateConnection(env) {
  if (!/^(?:[A-Za-z0-9](?:[A-Za-z0-9.-]{0,251}[A-Za-z0-9])?)$/.test(env.SERVER_HOST ?? '') || !/^[a-z_][a-z0-9_-]{0,31}$/.test(env.SERVER_USER ?? '') || env.SERVER_USER === 'root' || !/^\d{1,5}$/.test(env.SERVER_PORT ?? '') || +env.SERVER_PORT < 1 || +env.SERVER_PORT > 65535 || !env.SERVER_KNOWN_HOSTS?.trim() || !env.SERVER_SSH_KEY?.trim()) throw new Error('Missing or invalid dedicated SSH configuration')
}
export function deploy(env = process.env) {
  if (process.platform !== 'linux') throw Error('Linux deployment runner required')
  validateConnection(env)
  const manifest = JSON.parse(readFileSync('artifact/manifest.json', 'utf8'))
  if (!/^[a-f0-9]{40}$/.test(manifest.sha) || manifest.sha !== env.EXPECTED_SHA || !/^[a-f0-9]{64}$/.test(manifest.sha256)) throw new Error('Invalid artifact identity')
  const imageConfigId = configId(manifest.config_id) // Never substitute manifest digest/RepoDigest.
  const folder = mkdtempSync(join(tmpdir(), 'poke-life-ssh-'))
  chmodSync(folder, 0o700)
  try {
    const key = join(folder, 'key'), hosts = join(folder, 'known_hosts')
    writeFileSync(key, env.SERVER_SSH_KEY + '\n', { mode: 0o600 })
    writeFileSync(hosts, env.SERVER_KNOWN_HOSTS + '\n', { mode: 0o600 })
    verifyDeploymentKey(key)
    const options = ['-i', key, '-o', 'IdentitiesOnly=yes', '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', `UserKnownHostsFile=${hosts}`, '-o', 'GlobalKnownHostsFile=/dev/null', '-o', 'ConnectTimeout=15']
    const host = `${env.SERVER_USER}@${env.SERVER_HOST}`
    // Only validated hex enters the remote shell. No selected source is executed here.
    run('scp', [...options, '-P', env.SERVER_PORT, 'artifact/image.tar', `${host}:/opt/poke-life/staging/${manifest.sha}.tar`])
    const request = upgradeRequest(manifest.sha, manifest.sha256, imageConfigId)
    run('ssh', [...options, '-p', env.SERVER_PORT, host, request.command], { timeout: 900000, input: request.input, stdio: ['pipe', 'pipe', 'pipe'] })
  } finally { rmSync(folder, { recursive: true, force: true }) }
}
if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv[2] === 'resolve') appendFileSync(process.env.GITHUB_OUTPUT, `sha=${resolveTarget(process.env.SERVER_TARGET)}\n`)
    else if (process.argv[2] === 'deploy') deploy()
    else throw new Error('Use resolve or deploy')
  } catch { console.error('Server upgrade command failed; no credentials or remote output are logged.'); process.exitCode = 1 }
}
