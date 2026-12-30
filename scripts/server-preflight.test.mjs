import test from 'node:test'
import assert from 'node:assert/strict'
import { checkProtection, preflight } from './server-preflight.mjs'
test('protection and environment-specific key are mandatory', () => {
  const environment = { can_admins_bypass: false, deployment_branch_policy: { custom_branch_policies: true }, protection_rules: [{ type: 'required_reviewers', prevent_self_review: true, reviewers: [{ reviewer: { login: 'HawkeW' } }] }] }
  const policy = { branch_policies: [{ name: 'main', type: 'branch' }] }, names = { secrets: [{ name: 'SERVER_SSH_KEY' }] }
  checkProtection(environment, policy, names)
  for (const bad of [{}, { ...environment, can_admins_bypass: true }, { ...environment, protection_rules: [] }]) assert.throws(() => checkProtection(bad, policy, names))
  assert.throws(() => checkProtection(environment, policy, { secrets: [] }))
  assert.throws(() => checkProtection(environment, { branch_policies: [{ name: '*' }] }, names))
})
test('root or missing metadata reader stops before all SSH and key handling', () => {
  assert.throws(() => preflight({ GITHUB_REF: 'refs/heads/main', SERVER_USER: 'root' }))
  assert.throws(() => preflight({ GITHUB_REF: 'refs/heads/main', SERVER_USER: 'poke-deploy' }))
})
