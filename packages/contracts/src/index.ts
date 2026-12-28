import { z } from 'zod'
const cups = z.number().int().nonnegative()
export const taskSchema = z.looseObject({
  id: z.string().min(1),
  title: z.string(),
  created: z.iso.date(),
  done: z.iso.date().nullable(),
  deleted: z.boolean().optional(),
})
export const snapshotSchema = z.object({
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
export type RoomUpdate = Pick<Snapshot, 'tasks' | 'name' | 'sound'> & { volume: number }
export const reminderSchema = z.enum(['water', 'rest'])
export type Reminder = z.infer<typeof reminderSchema>
