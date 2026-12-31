import test from 'node:test'
import assert from 'node:assert/strict'
import { upgradeRequest } from './server-upgrade.mjs'

test('fixed no-argument SSH entry carries only strict identities over stdin', () => {
  const request = upgradeRequest('a'.repeat(40), 'b'.repeat(64), 'sha256:' + 'c'.repeat(64))
  assert.equal(request.command, 'sudo -n /opt/poke-life/upgrade.sh')
  assert.equal(request.input, 'a'.repeat(40) + ' ' + 'b'.repeat(64) + ' ' + 'c'.repeat(64) + '\n')
  for (const value of ['x', 'a'.repeat(40) + '\n', ';id']) assert.throws(() => upgradeRequest(value, 'b'.repeat(64), 'c'.repeat(64)))
})
import { configId, resolveTarget, validateConnection, verifyDeploymentKey, requireDeploymentFingerprint, DEPLOYMENT_FINGERPRINT } from './server-upgrade.mjs'
test('shared upgrade/preflight fingerprint guard pins exact dedicated public key', () => {
  requireDeploymentFingerprint(DEPLOYMENT_FINGERPRINT)
  for (const fingerprint of ['', undefined, DEPLOYMENT_FINGERPRINT + ' ', 'SHA256:old-root-key']) assert.throws(() => requireDeploymentFingerprint(fingerprint))
  verifyDeploymentKey('fixture', () => 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIArMO9mkHcE8FJnqXdDcS5VoPBF8iOo1EZtJxps8YnGR')
  for (const value of ['', 'ssh-ed25519 AAAA', 'ssh-rsa AAAA']) assert.throws(() => verifyDeploymentKey('fixture', () => value))
})
test('config ID accepts Docker/Podman forms and strictly normalizes to bare hex', () => {
  const id = 'a'.repeat(64)
  assert.equal(configId(id), id)
  assert.equal(configId(`sha256:${id}`), id)
  for (const value of [undefined, id + '\n', `SHA256:${id}`, 'a'.repeat(63), `repo@sha256:${id}`, { Digest: `sha256:${id}` }]) assert.throws(() => configId(value))
})
test('resolve only immutable SHA or explicit tag and peel to a full commit', () => {
  const sha = 'a'.repeat(40)
  assert.equal(resolveTarget('refs/tags/v1.2.3', (_cmd, args) => {
    assert.deepEqual(args, ['rev-parse', '--verify', '--end-of-options', 'refs/tags/v1.2.3^{commit}'])
    return sha
  }), sha)
  for (const value of ['main', '--help', 'abc', 'refs/tags/a..b', 'refs/tags/a;id', 'refs/tags/a\nX=y']) assert.throws(() => resolveTarget(value))
  assert.throws(() => resolveTarget(sha, () => 'not-a-commit'))
})
test('SSH fails closed and rejects privileged or injected targets', () => {
  const env = { SERVER_HOST: '8.155.13.240', SERVER_PORT: '22', SERVER_USER: 'poke-deploy', SERVER_KNOWN_HOSTS: 'verified-record', SERVER_SSH_KEY: 'fixture' }
  validateConnection(env)
  for (const field of Object.keys(env)) assert.throws(() => validateConnection({ ...env, [field]: '' }))
  for (const [field, value] of [['SERVER_USER', 'root'], ['SERVER_HOST', '-oProxyCommand=id'], ['SERVER_PORT', '0'], ['SERVER_PORT', '65536']]) assert.throws(() => validateConnection({ ...env, [field]: value }))
})
