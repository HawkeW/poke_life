import { z } from 'zod'
const id = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/)
export const exerciseRecordSchema = z.strictObject({
  session: z.uuid(),
  action: id,
  label: z.string().min(1).max(32),
  day: z.iso.date(),
  duration: z.number().int().min(1000).max(300000),
})
export type ExerciseRecord = z.infer<typeof exerciseRecordSchema>
export const exerciseOriginSchema = z.strictObject({
  world: z.uuid(),
  binding: z.strictObject({ server: z.string().min(1), account: z.uuid() }).nullable(),
})
export const exerciseCompletionSchema = z.strictObject({
  version: z.literal(2),
  record: exerciseRecordSchema,
  origin: exerciseOriginSchema,
})
export type ExerciseCompletion = z.infer<typeof exerciseCompletionSchema>
export type ExerciseOrigin = z.infer<typeof exerciseOriginSchema>
export const exerciseConfigSchema = z
  .strictObject({
    defaultPage: id,
    defaultAction: id,
    pages: z
      .array(z.strictObject({ id, name: z.string().min(1).max(32), layout: z.enum(['stage', 'desk']) }))
      .min(1),
    actions: z
      .array(
        z.strictObject({
          id,
          name: z.string().min(1).max(32),
          instruction: z.string().min(1).max(180),
          hint: z.string().max(180),
          renderer: z.enum(['feet', 'hands', 'breath']),
          icon: z.enum(['feet', 'hands', 'breath']),
          art: id,
          chart: id,
          music: z
            .strictObject({
              src: z.string().regex(/^\/exercise\/[a-z0-9-]+\.wav$/),
              bpm: z.number().min(40).max(160),
              offset: z.number().nonnegative(),
              length: z.number().positive().max(180),
            })
            .optional(),
        }),
      )
      .min(1),
    charts: z
      .array(
        z.strictObject({
          id,
          bpm: z.number().min(40).max(120),
          beats: z.number().int().min(4).max(32),
          loops: z.number().int().min(1).max(8),
          prepare: z.number().min(1).max(10),
          finish: z.number().min(1).max(10),
          events: z
            .array(
              z.strictObject({
                beat: z.number().nonnegative(),
                lane: z.enum(['left', 'right', 'both', 'center']),
                pose: z.enum(['lift', 'open', 'close', 'inhale', 'exhale']),
              }),
            )
            .min(1),
        }),
      )
      .min(1),
  })
  .superRefine((config, ctx) => {
    const fail = (message: string) => ctx.addIssue({ code: 'custom', message })
    for (const list of [config.pages, config.actions, config.charts])
      if (new Set(list.map((x) => x.id)).size !== list.length) fail('ID不能重复')
    if (
      !config.pages.some((p) => p.id === config.defaultPage) ||
      !config.actions.some((a) => a.id === config.defaultAction)
    )
      fail('默认入口不存在')
    for (const chart of config.charts) {
      if (
        chart.prepare * 1000 + chart.finish * 1000 + (60000 / chart.bpm) * chart.beats * chart.loops >
        300000
      )
        fail('练习不能超过五分钟')
      if (
        chart.events.some((e, i) => e.beat >= chart.beats || (i > 0 && e.beat <= chart.events[i - 1].beat))
      )
        fail('拍点必须递增且在小节内')
    }
    for (const action of config.actions) {
      const chart = config.charts.find((c) => c.id === action.chart)
      if (!chart) {
        fail('动作引用了不存在的谱面')
        continue
      }
      if (
        chart.events.some((e) =>
          action.renderer === 'feet'
            ? e.lane === 'center' || e.pose !== 'lift'
            : e.lane !== 'center' ||
              !(action.renderer === 'hands' ? ['open', 'close'] : ['inhale', 'exhale']).includes(e.pose),
        )
      )
        fail('示意图与轨道或动作不兼容')
    }
  })
export type ExerciseConfig = z.infer<typeof exerciseConfigSchema>
