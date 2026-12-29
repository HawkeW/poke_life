import type { ExerciseConfig, Task } from '@poke-life/contracts'

export function exerciseCues(chart: ExerciseConfig['charts'][number]) {
  return Array.from({ length: chart.loops }, (_, loop) =>
    chart.events.map((event, index) => ({
      ...event,
      key: `${loop}-${index}`,
      beat: loop * chart.beats + event.beat,
      at: chart.prepare * 1000 + ((loop * chart.beats + event.beat) * 60000) / chart.bpm,
      strong: event.beat % 4 === 0,
    })),
  ).flat()
}

export function exerciseUpcoming(chart: ExerciseConfig['charts'][number], elapsed: number) {
  const lead = (4 * 60000) / chart.bpm
  return exerciseCues(chart)
    .filter((cue) => cue.at - elapsed >= -140 && cue.at - elapsed <= lead)
    .map((cue) => ({ ...cue, x: 20 + ((cue.at - elapsed) / lead) * 75 }))
}

export function exerciseHistory(tasks: readonly Task[]) {
  const seen = new Set<string>()
  const days = new Map<
    string,
    {
      day: string
      count: number
      duration: number
      actions: Map<string, { id: string; label: string; count: number; duration: number }>
    }
  >()
  for (const task of tasks) {
    const record = task.exercise
    if (!task.done || !record || seen.has(record.session)) continue
    seen.add(record.session)
    const day = days.get(record.day) ?? { day: record.day, count: 0, duration: 0, actions: new Map() }
    const action = day.actions.get(record.action) ?? {
      id: record.action,
      label: record.label,
      count: 0,
      duration: 0,
    }
    action.count++
    action.duration += record.duration
    day.actions.set(record.action, action)
    day.count++
    day.duration += record.duration
    days.set(record.day, day)
  }
  return [...days.values()]
    .sort((a, b) => b.day.localeCompare(a.day))
    .map((day) => ({ ...day, actions: [...day.actions.values()] }))
}
