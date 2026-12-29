import { attributes, type Grant, type Snapshot } from '@poke-life/contracts'
import { progress, summary } from '@poke-life/game-core'

export type RewardKind = 'task' | 'water' | 'exercise'
export function rewardFeedback(before: Snapshot, after: Snapshot, entries: Grant[], kind: RewardKind) {
  const positive = entries.filter((g) => !g.reverses && Object.values(g.xp).some((v) => v > 0))
  if (!positive.length) return
  const xp: Record<string, number> = {}
  for (const g of positive)
    for (const [key, value] of Object.entries(g.xp)) xp[key] = (xp[key] ?? 0) + value
  const old = summary(before, ''),
    next = summary(after, '')
  const upgrades = [
    ...attributes.map((name) => ({ key: name, name, kind: 'attribute' as const, initial: 1 })),
    ...(after.library?.skills ?? []).map((s) => ({
      key: 'skill/' + s.id,
      name: s.name,
      kind: 'skill' as const,
      initial: s.initial ?? 1,
    })),
  ].flatMap((item) => {
    if (!(xp[item.key] > 0)) return []
    const from = progress(item.kind, old.totals.get(item.key) ?? 0, item.initial).level
    const to = progress(item.kind, next.totals.get(item.key) ?? 0, item.initial).level
    return to > from ? [{ key: item.key, name: item.name, from, to }] : []
  })
  return { kind, xp, upgrades, from: old.level, to: next.level }
}
export type RewardFeedback = NonNullable<ReturnType<typeof rewardFeedback>>
