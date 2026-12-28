import { attributes, templateSchema, type Task, type Template, type Snapshot } from '@poke-life/contracts'
import { register } from './skills'

export const presets: Template[] = [
  { title: '随手记', repeat: 'once', mode: 'check', target: 1, life: 15, attributes: {}, skills: [] },
  {
    title: '起身活动',
    repeat: 'daily',
    mode: 'count',
    target: 3,
    life: 15,
    attributes: { 健康: 15 },
    skills: [],
  },
  {
    title: '读书 20 分钟',
    repeat: 'daily',
    mode: 'minutes',
    target: 20,
    life: 30,
    attributes: { 学识: 20 },
    skills: [{ name: '阅读', xp: 15 }],
  },
  {
    title: '拍一张日落',
    repeat: 'once',
    mode: 'check',
    target: 1,
    life: 30,
    attributes: { 创造: 20 },
    skills: [{ name: '摄影', xp: 30 }],
  },
]
export function assign(s: Snapshot, day: string, input: unknown, remember = false) {
  const t = templateSchema.parse(input)
  const library = (s.library ??= { skills: [] })
  if (remember) {
    const templates = (library.templates ??= [])
    const index = templates.findIndex((item) => item.title === t.title)
    if (index >= 0) templates[index] = t
    else templates.push(t)
  }
  const xp: Record<string, number> = { life: t.life }
  const fields = attributes.filter((a) => t.attributes[a])
  for (const f of fields) xp[f] = t.attributes[f]!
  for (const item of t.skills) {
    const skill = register(library.skills, item.name, fields)
    xp['skill/' + skill.id] = item.xp
  }
  const series = t.repeat === 'daily' ? crypto.randomUUID() : undefined
  const task: Task = {
    id: series ? `daily/${series}/${day}` : crypto.randomUUID(),
    created: day,
    title: t.title,
    done: null,
    plan: {
      series,
      mode: t.mode,
      target: t.target,
      value: 0,
      xp,
    },
  }
  s.tasks.push(task)
  return task
}

// Only instantiate today. Days away do not generate unfinished tasks.
export function startDay(s: Snapshot, day: string) {
  const recent = new Map<string, Task>()
  for (const task of s.tasks) {
    const id = task.plan?.series
    if (id && (!recent.has(id) || recent.get(id)!.created < task.created)) recent.set(id, task)
  }
  let added = false
  for (const task of recent.values()) {
    if (task.deleted || task.created >= day || !task.plan) continue
    s.tasks.push({
      id: `daily/${task.plan.series}/${day}`,
      created: day,
      title: task.title,
      done: null,
      plan: { ...task.plan, xp: { ...task.plan.xp }, value: 0 },
    })
    added = true
  }
  return added
}

export function recordProgress(task: Task, day: string, amount: number) {
  const plan = task.plan
  if (
    !plan ||
    task.deleted ||
    (plan.series && day !== task.created) ||
    (task.done && task.done !== day) ||
    !Number.isSafeInteger(amount)
  )
    return
  plan.value = Math.max(0, Math.min(1_000_000_000, plan.value + amount))
  task.done = plan.value >= plan.target ? day : null
}
