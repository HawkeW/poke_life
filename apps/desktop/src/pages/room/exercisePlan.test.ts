import { describe, expect, it } from 'vitest'
import {
  exerciseConfig,
  exerciseChart,
  exerciseCues,
  ExerciseSession,
  exercisePose,
} from '@poke-life/game-core'
import { exerciseRecordSchema } from '@poke-life/contracts'
import { exerciseDurations, exercisePlan, exerciseSpeeds } from './exercisePlan'

describe('exercise playback plans', () => {
  it('rejects an imported gesture that cannot fit rather than cutting it in half', () => {
    const base = { ...exerciseConfig.charts[2]!, bpm: 40, beats: 32, prepare: 10 }
    expect(() => exercisePlan(base, 20, 0.8)).toThrow('时长不足')
  })
  for (const action of exerciseConfig.actions)
    for (const seconds of exerciseDurations)
      for (const speed of exerciseSpeeds)
        it(`${action.renderer}: ${seconds}s at ${speed}×`, () => {
          const base = exerciseChart(exerciseConfig, action.id).chart
          const original = structuredClone(base)
          const chart = exercisePlan(base, seconds, speed)
          const record = exerciseRecordSchema.parse({
            session: '2393d4fc-76b4-42d0-9f83-871f162228b7',
            day: '2026-12-29',
            action: action.id,
            label: action.name,
            duration: seconds * 1000,
          })
          const session = new ExerciseSession(chart, record)
          const cues = exerciseCues(chart)
          expect(session.duration).toBe(seconds * 1000)
          expect(chart.bpm).toBeCloseTo(base.bpm * speed)
          expect((chart.prepare * chart.bpm) / 60).toBeCloseTo(4)
          expect(chart.finish).toBeGreaterThanOrEqual(base.finish / speed - 1e-8)
          expect(chart.finish).toBeLessThan(base.finish / speed + (chart.beats * 60) / chart.bpm)
          expect(cues[0]!.at).toBeCloseTo(chart.prepare * 1000)
          const playEnd = (chart.prepare + (chart.beats * chart.loops * 60) / chart.bpm) * 1000
          const last = cues.at(-1)!
          expect(last.pose).toBe(
            action.renderer === 'hands' ? 'open' : action.renderer === 'breath' ? 'exhale' : 'lift',
          )
          expect(playEnd - last.at).toBeCloseTo(
            ((action.renderer === 'breath' ? 8 : 2) * 60000) / chart.bpm,
          )
          cues.forEach((cue) => {
            expect(cue.at).toBeLessThan(playEnd)
            expect(cue.at).toBeCloseTo(chart.prepare * 1000 + (cue.beat * 60000) / chart.bpm)
            expect(exercisePose(chart, cue.beat).event.pose).toBe(cue.pose)
          })
          session.start()
          session.advance(1234)
          session.pause()
          session.advance(90000)
          expect(session.elapsed).toBe(1234)
          session.start()
          session.advance(playEnd - session.elapsed)
          expect(session.phase).toBe('finish')
          expect(session.completion()).toBeUndefined()
          session.advance(session.duration - session.elapsed)
          expect(session.completion()).toEqual(record)
          expect(base).toEqual(original)
        })
})
