import type { Grant } from '@poke-life/contracts'

// Sum native immutable grants and reconciliation entries, never infer an award
// from the number of rounds displayed by the UI.
export function exerciseReward(grants: readonly Grant[], sessions: readonly string[]) {
  const sources = new Set(sessions.map((id) => `exercise/${id}`))
  return grants.reduce(
    (sum, grant) => {
      if (grant.rule === 'exercise/1' && sources.has(grant.source)) {
        sum.life += grant.xp.life ?? 0
        sum.health += grant.xp['健康'] ?? 0
      }
      return sum
    },
    { life: 0, health: 0 },
  )
}
