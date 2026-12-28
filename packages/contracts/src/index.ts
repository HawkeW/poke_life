import { z } from 'zod'
export const attributes = ['工作', '健康', '学识', '创造', '社交', '生活'] as const
export type Attribute = (typeof attributes)[number]
export const skillSchema = z.object({
  id: z.uuid(),
  name: z.string().trim().min(1).max(32),
  initial: z.number().int().min(1).max(9999).optional(),
  fields: z.array(z.enum(attributes)),
})
export type Skill = z.infer<typeof skillSchema>
const librarySchema = z.object({ skills: z.array(skillSchema) })
export const grantSchema = z.object({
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
  deleted: z.boolean().optional(),
})
export const snapshotSchema = z.object({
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
export type RoomUpdate = Pick<Snapshot, 'tasks' | 'library' | 'name' | 'sound'> & { volume: number }
export const reminderSchema = z.enum(['water', 'rest'])
export type Reminder = z.infer<typeof reminderSchema>
