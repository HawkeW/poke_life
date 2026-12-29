import type { ExerciseConfig } from '@poke-life/contracts'

export const exerciseDurations = [20, 60, 180, 300] as const
export const exerciseSpeeds = [0.8, 1, 1.2] as const
export type ExerciseDuration = (typeof exerciseDurations)[number]
export type ExerciseSpeed = (typeof exerciseSpeeds)[number]
type Chart = ExerciseConfig['charts'][number]

// Derived playback data, not an imported config: long sessions can repeat more
// than the config editor's eight loops. Finish on a complete repeating gesture.
export function exercisePlan(base: Chart, seconds: ExerciseDuration, speed: ExerciseSpeed): Chart {
  const beats =
    Array.from({ length: base.beats }, (_, i) => i + 1).find((period) => {
      if (period < 4 || base.beats % period !== 0) return false
      const pattern = base.events.filter((event) => event.beat < period)
      return (
        pattern.length * (base.beats / period) === base.events.length &&
        base.events.every((event) =>
          pattern.some(
            (first) =>
              first.beat === event.beat % period && first.pose === event.pose && first.lane === event.lane,
          ),
        )
      )
    }) ?? base.beats
  const bpm = base.bpm * speed
  const prepare = base.prepare / speed
  const cycle = (60 / bpm) * beats
  const loops = Math.floor((seconds - prepare - base.finish / speed + 1e-9) / cycle)
  if (loops < 1) throw Error('时长不足以完成一个动作周期')
  return {
    ...base,
    bpm,
    beats,
    loops,
    prepare,
    finish: seconds - prepare - cycle * loops,
    events: base.events.filter((event) => event.beat < beats),
  }
}
