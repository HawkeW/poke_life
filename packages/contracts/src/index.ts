import { z } from 'zod'
export * from './appearance'
export * from './pack'
import { exerciseRecordSchema } from './exercise'
export * from './exercise'
export const attributes = ['工作', '健康', '学识', '创造', '社交', '生活'] as const
export type Attribute = (typeof attributes)[number]
export const skillSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(32),
  initial: z.number().int().min(1).max(9999).optional(),
  fields: z.array(z.enum(attributes)),
})
export type Skill = z.infer<typeof skillSchema>
const amount = z.number().int().min(0).max(100000)
export const templateSchema = z
  .strictObject({
    title: z.string().trim().min(1).max(48),
    repeat: z.enum(['once', 'daily']),
    mode: z.enum(['check', 'count', 'minutes']),
    target: z.number().int().positive().max(10000),
    life: amount,
    attributes: z.partialRecord(z.enum(attributes), amount),
    skills: z.array(z.strictObject({ name: skillSchema.shape.name, xp: amount.min(1) })).max(12),
  })
  .refine((t) => t.mode !== 'check' || t.target === 1, { message: '单次完成的目标应为 1' })
  .refine(
    (t) => new Set(t.skills.map((x) => x.name.normalize('NFKC').toLowerCase())).size === t.skills.length,
    { message: '同一技能只能出现一次' },
  )
export type Template = z.infer<typeof templateSchema>
const librarySchema = z.object({
  skills: z.array(skillSchema),
  templates: z.array(templateSchema).optional(),
})
export const grantSchema = z.object({
  source: z.string(),
  seq: z.number().int().positive(),
  event: z.string(),
  day: z.iso.date(),
  at: z.string(),
  label: z.string(),
  rule: z.string(),
  reverses: z.string().nullable(),
  xp: z.record(z.string(), z.number().int()),
})
export type Grant = z.infer<typeof grantSchema>
const cups = z.number().int().nonnegative()
export const taskSchema = z.looseObject({
  id: z.string().min(1),
  title: z.string(),
  created: z.iso.date(),
  done: z.iso.date().nullable(),
  plan: z
    .object({
      series: z.uuid().optional(),
      mode: z.enum(['check', 'count', 'minutes']),
      target: z.number().int().positive().max(10000),
      value: z.number().int().min(0).max(1_000_000_000),
      xp: z.record(z.string(), amount),
    })
    .optional(),
  deleted: z.boolean().optional(),
  exercise: z.lazy(() => exerciseRecordSchema).optional(),
  exerciseLocal: z.boolean().optional(),
  exerciseReward: z
    .strictObject({ version: z.literal(1), at: z.iso.datetime({ offset: true }) })
    .optional(),
})
export const revisionSchema = z.number().int().nonnegative()
export const snapshotSchema = z.object({
  cliRevision: revisionSchema.optional(),
  souvenir: z
    .object({
      grant: z.string(),
      rule: z.literal('first-eight/1'),
      status: z.enum(['pending', 'seen', 'skipped']),
      memory: z.object({ id: z.uuid(), day: z.iso.date() }),
      item: z.object({ id: z.uuid(), kind: z.literal('water-drop'), position: z.literal('office/desk') }),
    })
    .optional(),
  library: librarySchema.optional(),
  grants: z.array(grantSchema).optional(),
  started: z.iso.date(),
  name: z.string(),
  sound: z.boolean(),
  musicVolume: z.number().int().min(0).max(100),
  days: z.record(z.iso.date(), z.object({ cups })),
  tasks: z.array(taskSchema),
})
export const waterEventSchema = z.object({
  day: z.iso.date(),
  cups,
  delta: z.union([z.literal(-1), z.literal(1)]),
})
export type WaterEvent = z.infer<typeof waterEventSchema>
export type Snapshot = z.infer<typeof snapshotSchema>
export type Task = z.infer<typeof taskSchema>
export type RoomUpdate = Pick<Snapshot, 'tasks' | 'library' | 'name' | 'sound'> & {
  volume: number
  revision: number
}
export const reminderSchema = z.enum(['water', 'rest'])
export type Reminder = z.infer<typeof reminderSchema>

export const syncStatusSchema = z.object({
  server: z.string(),
  username: z.string(),
  connected: z.boolean(),
  pending: revisionSchema,
  lastSync: z.iso.datetime({ offset: true }).nullable(),
  error: z.string().nullable(),
  live: z.boolean(),
})
export type SyncStatus = z.infer<typeof syncStatusSchema>
export const pairingCodeSchema = z.string().regex(/^[a-f0-9]{16}$/)
export const syncFeedbackSchema = z.object({
  completed: z.boolean(),
  level: z.number().int().positive().nullable(),
})
export type SyncFeedback = z.infer<typeof syncFeedbackSchema>
const serverUrlSchema = z.url().refine(
  (value) => {
    try {
      const url = new URL(value)
      return (
        (url.protocol === 'https:' ||
          (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))) &&
        !url.username &&
        !url.password &&
        !url.search &&
        !url.hash
      )
    } catch {
      return false
    }
  },
  { message: '请使用 HTTPS 地址，本机调试可使用回环地址' },
)
export const devicePairSchema = z.strictObject({
  kind: z.literal('poke-life-device'),
  version: z.literal(1),
  server: serverUrlSchema,
  code: pairingCodeSchema,
})
export type DevicePair = z.infer<typeof devicePairSchema>
export const devicesSchema = z.object({
  admin: z.boolean(),
  devices: z.array(
    z.object({ id: z.uuid(), current: z.boolean(), created: z.number().int().nonnegative() }),
  ),
})
export type Devices = z.infer<typeof devicesSchema>
export const invitationSchema = z.object({
  code: z.string().regex(/^invite_[a-f0-9]{64}$/),
  expires: z.number().int().positive(),
})
export const backupDataSchema = z
  .string()
  .max(90 * 1024 * 1024)
  .regex(/^[A-Za-z0-9+/]*={0,2}$/)
export const backupHandleSchema = z.object({ id: z.uuid(), snapshot: z.unknown() })
export const restorePreviewSchema = z.object({ id: z.uuid(), snapshot: snapshotSchema })
export type RestorePreview = z.infer<typeof restorePreviewSchema>
