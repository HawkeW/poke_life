export const goal = 8
export const waterXP = 5
export const taskXP = 15
export function dateKey(d = new Date()) {
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((i) => String(i).padStart(2, '0')).join('-')
}

export function newLife() {
  return { days: {}, tasks: [], name: '小满', sound: true, musicVolume: 30, started: dateKey() }
}

export function summary(s, key) {
  const day = s.days[key] || {}
  const visible = s.tasks.filter((t) => !t.deleted && (!t.done || t.done === key))
  const cups = day.cups || 0
  const health = Object.values(s.days).reduce((n, d) => n + (d.cups || 0), 0) * waterXP
  const work = s.tasks.filter((t) => t.done).length * taskXP
  const xp = health + work
  return {
    cups,
    visible,
    xp,
    health,
    work,
    level: 1 + Math.floor(xp / 100),
    todayXP: cups * waterXP + s.tasks.filter((t) => t.done === key).length * taskXP,
  }
}

export function recordWater(s, key, delta) {
  const day = (s.days[key] ??= {})
  day.cups = Math.max(0, (day.cups || 0) + delta)
}

export function addTask(s, key, text) {
  const title = text.trim()
  if (title) s.tasks.push({ id: crypto.randomUUID(), title, created: key, done: null })
}

export function toggleTask(s, key, id) {
  const task = s.tasks.find((t) => t.id === id)
  if (task && !task.deleted && (!task.done || task.done === key)) task.done = task.done ? null : key
}
