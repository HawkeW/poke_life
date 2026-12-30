import { spawnSync } from 'node:child_process'
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { validateConnection, verifyDeploymentKey } from './server-upgrade.mjs'
export { checkProtection } from './server-config-audit.mjs'

function run(command, args, extra = {}) {
  const result = spawnSync(command, args, { shell: false, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'], ...extra })
  if (result.error || result.status !== 0) throw Error('Preflight operation failed')
  return result.stdout.trim()
}
export function preflight(env = process.env, dependencies = {}) {
  const execute = dependencies.run ?? run
  if ((dependencies.platform ?? process.platform) !== 'linux') throw Error('Linux preflight runner required')
  if (env.GITHUB_REF !== 'refs/heads/main' || env.SERVER_USER !== 'poke-deploy') throw Error('main and dedicated account required')
  validateConnection(env)
  const folder = mkdtempSync(join(tmpdir(), 'poke-preflight-'))
  try {
    const key = join(folder, 'key'), hosts = join(folder, 'hosts')
    writeFileSync(key, env.SERVER_SSH_KEY + '\n', { mode: 0o600 })
    writeFileSync(hosts, env.SERVER_KNOWN_HOSTS + '\n', { mode: 0o600 })
    verifyDeploymentKey(key, execute)
    // Fixed command only, no uploads and no fallback to root.
    execute('ssh', ['-i', key, '-p', env.SERVER_PORT, '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes', '-o', 'StrictHostKeyChecking=yes', '-o', `UserKnownHostsFile=${hosts}`, '-o', 'GlobalKnownHostsFile=/dev/null', '-o', 'ConnectTimeout=15', `${env.SERVER_USER}@${env.SERVER_HOST}`, 'sudo -n /opt/poke-life/preflight.sh'], { timeout: 180000, env: { PATH: env.PATH, SystemRoot: env.SystemRoot } })
    console.log('PASS read-only server preflight')
  } finally { rmSync(folder, { recursive: true, force: true }) }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { preflight() } catch { console.error('FAIL preflight; no deployment attempted and no remote output disclosed'); process.exitCode = 1 }
}
