import type { Snapshot } from '@poke-life/contracts'
export const goal = 8
export const waterXP = 5
export const taskXP = 15
export function dateKey(d = new Date()) {
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((i) => String(i).padStart(2, '0')).join('-')
}

export function newLife(): Snapshot {
  return { days: {}, tasks: [], name: '小满', sound: true, musicVolume: 30, started: dateKey() }
}

const curves = { life: [100, 20], attribute: [80, 15], skill: [50, 10] } as const
export function progress(kind: keyof typeof curves, xp: number, initial = 1) {
  const [base, step] = curves[kind]
  const first = base + (initial - 1) * step
  const earned = Math.max(0, xp)
  const linear = 2 * first - step
  const levels = Math.floor((Math.sqrt(linear ** 2 + 8 * step * earned) - linear) / (2 * step))
  const current = earned - levels * first - (step * levels * (levels - 1)) / 2
  return { level: initial + levels, current, needed: first + levels * step }
}
export function summary(s: Snapshot, key: string) {
  const visible = s.tasks.filter((t) => !t.deleted && (!t.done || t.done === key))
  const totals = new Map<string, number>()
  let todayXP = 0
  for (const grant of s.grants ?? []) {
    for (const [target, xp] of Object.entries(grant.xp)) {
      totals.set(target, (totals.get(target) ?? 0) + xp)
    }
    if (grant.day === key && grant.rule !== 'v0.2') todayXP += grant.xp.life ?? 0
  }
  const xp = totals.get('life') ?? 0
  return {
    cups: s.days[key]?.cups ?? 0,
    visible,
    xp,
    totals,
    health: totals.get('健康') ?? 0,
    work: totals.get('工作') ?? 0,
    todayXP,
    ...progress('life', xp),
  }
}

export function addTask(s: Snapshot, key: string, text: string) {
  const title = text.trim()
  if (title) s.tasks.push({ id: crypto.randomUUID(), title, created: key, done: null })
}

export function toggleTask(s: Snapshot, key: string, id: string) {
  const task = s.tasks.find((t) => t.id === id)
  if (task && !task.deleted && (!task.done || task.done === key)) task.done = task.done ? null : key
}
