import { describe, it, expect } from 'vitest'
import { exerciseCues, exerciseUpcoming, exerciseHistory } from './exercise-feedback'
import { exerciseConfig } from './exercise-config'
import { exerciseConfigSchema, type Task } from '@poke-life/contracts'

describe('运动的提前量与历史投影', () => {
  it('四拍预拍内已显示首个动作，所有左右交替落点准确到同一音频网格', () => {
    const chart = exerciseConfig.charts[0],
      cues = exerciseCues(chart)
    expect(cues[0].at).toBe(2500)
    expect(cues[1].at).toBe(3750)
    expect(cues.slice(0, 4).map((cue) => cue.lane)).toEqual(['left', 'right', 'left', 'right'])
    expect(exerciseUpcoming(chart, 0)[0].x).toBe(95)
    for (const cue of cues)
      expect(exerciseUpcoming(chart, cue.at).find((note) => note.key === cue.key)?.x).toBe(20)
    expect(exerciseUpcoming(chart, 2500 + 141).some((note) => note.key === cues[0].key)).toBe(false)
  })
  it('呼吸每半句五秒，不随逐拍音效快速抢拍，音轨只可引用本地资源', () => {
    const cues = exerciseCues(exerciseConfig.charts[2])
    expect(cues.map((cue) => cue.pose)).toEqual(['inhale', 'exhale', 'inhale', 'exhale'])
    expect(cues[1].at - cues[0].at).toBe(5000)
    const config = structuredClone(exerciseConfig)
    expect(exerciseConfigSchema.safeParse(config).success).toBe(true)
    config.actions[0].music!.src = 'https://example.com/song.wav'
    expect(exerciseConfigSchema.safeParse(config).success).toBe(false)
  })
  it('按完成时保存的日期和动作汇总次数、时长，同一session只计一次，中断没有历史', () => {
    const record = {
      session: '9ba4cb82-29c9-4ad7-8737-d1be23d2bddd',
      action: 'toe-taps',
      label: '抬脚',
      day: '2026-12-29',
      duration: 23750,
    }
    const task: Task = {
      id: 'exercise/one',
      title: '运动',
      created: record.day,
      done: record.day,
      exercise: record,
    }
    const result = exerciseHistory([
      task,
      { ...task, id: 'duplicate' },
      {
        ...task,
        id: 'next',
        done: '2026-12-30',
        exercise: {
          ...record,
          session: '2393d4fc-76b4-42d0-9f83-871f162228b7',
          day: '2026-12-30',
          action: 'hand-flow',
          label: '握拳',
        },
      },
      { ...task, id: 'unfinished', done: null },
    ])
    expect(result.map((day) => [day.day, day.count, day.duration])).toEqual([
      ['2026-12-30', 1, 23750],
      ['2026-12-29', 1, 23750],
    ])
    expect(result[0].actions[0]).toMatchObject({
      id: 'hand-flow',
      label: '握拳',
      count: 1,
      duration: 23750,
    })
  })
})
