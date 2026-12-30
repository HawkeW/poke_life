// Approval-time administrator read-only audit, using the existing gh identity.
import { execFileSync } from 'node:child_process'
import { pathToFileURL } from 'node:url'
export function checkProtection(environment, policy, names) {
  const review = environment.protection_rules?.find(rule => rule.type === 'required_reviewers')
  if (review?.prevent_self_review !== false || review.reviewers?.length !== 1 || review.reviewers[0].reviewer?.login?.toLowerCase() !== 'hawkew' || environment.can_admins_bypass !== false || !environment.deployment_branch_policy?.custom_branch_policies || policy.branch_policies?.length !== 1 || policy.branch_policies[0].name !== 'main' || policy.branch_policies[0].type !== 'branch' || !names.secrets?.some(secret => secret.name === 'SERVER_SSH_KEY')) throw Error('User-approved single-reviewer policy and environment-specific key required')
}
export function audit(execute = (command, args) => execFileSync(command, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })) {
  const api = suffix => JSON.parse(execute('gh', ['api', `repos/HawkeW/poke_life/environments/server-production${suffix}`]))
  checkProtection(api(''), api('/deployment-branch-policies'), api('/secrets'))
  console.log('PASS approval-time metadata audit only; secret expression scope is not automatically proven. Manual HawkeW approval is still required on every run; self-review is user-authorized.')
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { audit() } catch { console.error('FAIL administrator audit; no configuration changed'); process.exitCode = 1 }
}
