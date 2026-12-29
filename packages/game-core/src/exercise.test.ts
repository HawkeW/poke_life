import { describe, it, expect } from 'vitest'
import { ExerciseSession, exerciseConfig, exerciseChart, exercisePose } from './exercise'
import { morningExerciseConfig } from './exercise-example'
import { exerciseConfigSchema } from '@poke-life/contracts'
const make = () =>
  new ExerciseSession(
    {
      ...exerciseConfig.charts[0],
      bpm: 72,
      beats: 8,
      loops: 3,
      prepare: 3,
      finish: 3,
      events: exerciseConfig.charts[0].events.filter((event) => event.beat < 8),
    },
    {
      session: '9ba4cb82-29c9-4ad7-8737-d1be23d2bddd',
      action: 'toe-taps',
      label: '勾脚尖',
      day: '2026-12-29',
      duration: 26000,
    },
  )
describe('陪练公开会话与配置', () => {
  it('姿势相位来自相邻谱面拍点而非固定四拍', () => {
    const chart = {
      ...exerciseConfig.charts[2],
      beats: 4,
      events: [
        { beat: 0, lane: 'center' as const, pose: 'inhale' as const },
        { beat: 2, lane: 'center' as const, pose: 'exhale' as const },
      ],
    }
    expect(exercisePose(chart, 1).progress).toBe(0.5)
    expect(exercisePose(chart, 3)).toMatchObject({ event: { pose: 'exhale' }, progress: 0.5 })
  })
  it('完整收尾后才有稳定记录，暂停及中断不计次', () => {
    const s = make()
    s.start()
    s.advance(23000)
    expect(s.completion()).toBeUndefined()
    s.pause()
    s.advance(99999)
    expect(s.elapsed).toBe(23000)
    s.start()
    s.advance(2999)
    expect(s.completion()).toBeUndefined()
    s.advance(1)
    expect(s.completion()?.duration).toBe(26000)
    expect(s.completion()).toEqual(s.completion())
    s.advance(999)
    expect(s.elapsed).toBe(26000)
    const aborted = make()
    aborted.start()
    aborted.advance(25000)
    aborted.end()
    aborted.advance(1000)
    expect(aborted.completion()).toBeUndefined()
  })
  it('新同类动作和布局由配置替换，不改计时器', () => {
    const c = structuredClone(morningExerciseConfig)
    expect(exerciseConfigSchema.safeParse(c).success).toBe(true)
    expect(exerciseChart(c, c.defaultAction).chart.bpm).toBe(84)
    const extended = new ExerciseSession(exerciseChart(c, c.defaultAction).chart, {
      ...make().record,
      action: c.defaultAction,
    })
    extended.start()
    extended.advance(26606)
    expect(extended.completion()).toBeUndefined()
    extended.advance(1)
    expect(extended.completion()?.duration).toBe(26607)
    expect(extended.completion()?.action).toBe('gentle-hands')
    c.actions[3].chart = 'missing'
    expect(exerciseConfigSchema.safeParse(c).success).toBe(false)
  })
})
