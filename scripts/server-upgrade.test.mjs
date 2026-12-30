import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveTarget, validateConnection } from './server-upgrade.mjs'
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
