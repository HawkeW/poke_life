import type { ExerciseConfig, ExerciseRecord } from '@poke-life/contracts'
export { exerciseConfig } from './exercise-config'
export function exercisePose(chart: ExerciseConfig['charts'][number], beat: number) {
  const local = Math.max(0, beat) % chart.beats
  const event = [...chart.events].reverse().find((e) => e.beat <= local) ?? chart.events[0]
  const next = chart.events.find((e) => e.beat > event.beat)?.beat ?? chart.beats
  return { event, progress: Math.max(0, Math.min(1, (local - event.beat) / (next - event.beat))) }
}
export function exerciseChart(config: ExerciseConfig, id: string) {
  const action = config.actions.find((a) => a.id === id)
  const chart = config.charts.find((c) => c.id === action?.chart)
  if (!action || !chart) throw Error('动作配置不存在')
  return { action, chart }
}
export class ExerciseSession {
  elapsed = 0
  status: 'preview' | 'running' | 'paused' | 'completed' | 'ended' = 'preview'
  constructor(
    readonly chart: ExerciseConfig['charts'][number],
    readonly record: ExerciseRecord,
  ) {}
  get duration() {
    return Math.round(
      (this.chart.prepare +
        this.chart.finish +
        (60 / this.chart.bpm) * this.chart.beats * this.chart.loops) *
        1000,
    )
  }
  get phase() {
    return this.elapsed < this.chart.prepare * 1000
      ? 'prepare'
      : this.elapsed < this.duration - this.chart.finish * 1000
        ? 'play'
        : 'finish'
  }
  get beat() {
    return Math.max(0, (this.elapsed - this.chart.prepare * 1000) / (60000 / this.chart.bpm))
  }
  start() {
    if (this.status === 'preview' || this.status === 'paused') this.status = 'running'
  }
  pause() {
    if (this.status === 'running') this.status = 'paused'
  }
  end() {
    if (this.status !== 'completed') this.status = 'ended'
  }
  advance(ms: number) {
    if (this.status !== 'running' || !Number.isFinite(ms) || ms < 0) return
    this.elapsed = Math.min(this.duration, this.elapsed + ms)
    if (this.elapsed === this.duration) this.status = 'completed'
  }
  completion() {
    return this.status === 'completed' ? { ...this.record, duration: this.duration } : undefined
  }
}
