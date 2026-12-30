import test from 'node:test'
import assert from 'node:assert/strict'
import { checkProtection, preflight } from './server-preflight.mjs'
test('protection and environment-specific key are mandatory', () => {
  const environment = { can_admins_bypass: false, deployment_branch_policy: { custom_branch_policies: true }, protection_rules: [{ type: 'required_reviewers', prevent_self_review: false, reviewers: [{ reviewer: { login: 'HawkeW' } }] }] }
  const policy = { branch_policies: [{ name: 'main', type: 'branch' }] }, names = { secrets: [{ name: 'SERVER_SSH_KEY' }] }
  checkProtection(environment, policy, names)
  for (const bad of [{}, { ...environment, can_admins_bypass: true }, { ...environment, protection_rules: [] }]) assert.throws(() => checkProtection(bad, policy, names))
  assert.throws(() => checkProtection(environment, policy, { secrets: [] }))
  assert.throws(() => checkProtection({ ...environment, protection_rules: [{ ...environment.protection_rules[0], prevent_self_review: true }] }, policy, names))
  assert.throws(() => checkProtection({ ...environment, protection_rules: [{ ...environment.protection_rules[0], reviewers: [{ reviewer: { login: 'other' } }] }] }, policy, names))
  assert.throws(() => checkProtection(environment, { branch_policies: [{ name: '*' }] }, names))
})
test('root or missing metadata reader stops before all SSH and key handling', () => {
  assert.throws(() => preflight({ GITHUB_REF: 'refs/heads/main', SERVER_USER: 'root' }))
  assert.throws(() => preflight({ GITHUB_REF: 'refs/heads/main', SERVER_USER: 'poke-deploy' }))
})
test('simulated success and SSH failure never upload, deploy or pass credentials to SSH environment', () => {
  const environment = { can_admins_bypass: false, deployment_branch_policy: { custom_branch_policies: true }, protection_rules: [{ type: 'required_reviewers', prevent_self_review: false, reviewers: [{ reviewer: { login: 'HawkeW' } }] }] }
  const env = { GITHUB_REF: 'refs/heads/main', SERVER_USER: 'poke-deploy', SERVER_CONFIG_READ_TOKEN: 'synthetic-reader', SERVER_SSH_KEY: 'synthetic-not-a-key', SERVER_HOST: 'isolated.invalid', SERVER_PORT: '22', SERVER_KNOWN_HOSTS: 'synthetic-host-record' }
  for (const fail of [false, true]) {
    const calls = []
    const execute = (command, args, options) => {
      calls.push(command)
      if (command === 'ssh-keygen') return 'ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIArMO9mkHcE8FJnqXdDcS5VoPBF8iOo1EZtJxps8YnGR'
      assert.equal(command, 'ssh')
      assert.equal(args.at(-1), 'sudo -n /opt/poke-life/preflight.sh')
      assert(args.includes('StrictHostKeyChecking=yes'))
      assert.equal(options.env.GH_TOKEN, undefined)
      assert.equal(options.env.SERVER_SSH_KEY, undefined)
      if (fail) throw Error('simulated SSH failure')
      return ''
    }
    if (fail) assert.throws(() => preflight(env, { platform: 'linux', run: execute }))
    else preflight(env, { platform: 'linux', run: execute })
    assert.deepEqual(calls, ['ssh-keygen', 'ssh'])
  }
})
test('wrong, missing or malformed key export fails before SSH', () => {
  const env = { GITHUB_REF: 'refs/heads/main', SERVER_USER: 'poke-deploy', SERVER_SSH_KEY: 'synthetic', SERVER_HOST: 'isolated.invalid', SERVER_PORT: '22', SERVER_KNOWN_HOSTS: 'fixture' }
  for (const value of ['', 'ssh-rsa AAAA', 'ssh-ed25519 AAAA']) {
    const calls = []
    assert.throws(() => preflight(env, { platform: 'linux', run: (command) => { calls.push(command); return value } }))
    assert.deepEqual(calls, ['ssh-keygen'])
  }
})
