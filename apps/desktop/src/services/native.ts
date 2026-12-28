import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import {
  grantSchema,
  revisionSchema,
  snapshotSchema,
  reminderSchema,
  type Reminder,
  waterEventSchema,
  type Snapshot,
  type WaterEvent,
  type RoomUpdate,
} from '@poke-life/contracts'

export const readGrants = async (after: number) =>
  grantSchema.array().parse(await invoke('grants', { after }))
export const readLife = async () => snapshotSchema.parse(await invoke('snapshot'))
export const readCups = (day: string) => invoke<number>('daily_cups', { day })
export const drink = (day: string, delta: 1 | -1 = 1) =>
  invoke<number>('water', { day, delta, id: crypto.randomUUID() })
export const openRoom = () => invoke<void>('open_room')
export const dragPet = () => invoke<void>('drag_pet')
export const onTasksChanged = (fn: (revision: number) => void) =>
  listen<unknown>('tasks-changed', ({ payload }) => fn(revisionSchema.parse(payload)))
export const onTaskCompleted = (fn: () => void) => listen('task-completed', fn)
export const onReminder = (fn: (kind: Reminder) => void) =>
  listen<unknown>('companion-reminder', ({ payload }) => fn(reminderSchema.parse(payload)))
export const onCancelReminder = (fn: (kind: Reminder) => void) =>
  listen<unknown>('cancel-reminder', ({ payload }) => fn(reminderSchema.parse(payload)))
export const snooze = (kind: Reminder) => invoke<void>('snooze', { kind })
export const startRest = () => invoke<void>('rest_started')
export const onPetVisible = (fn: (show: boolean) => void) =>
  listen<boolean>('pet-visible', ({ payload }) => fn(payload))
export const onWater = (fn: (event: WaterEvent) => void) =>
  listen<unknown>('water-changed', ({ payload }) => fn(waterEventSchema.parse(payload)))

// Snapshot each edit before queuing it. Never overwrite water from another window.
let pending = Promise.resolve()
export function saveRoom({ cliRevision, library, tasks, name, sound, musicVolume }: Snapshot) {
  const update: RoomUpdate = {
    revision: cliRevision ?? 0,
    library: JSON.parse(JSON.stringify(library ?? { skills: [] })),
    tasks: JSON.parse(JSON.stringify(tasks)),
    name,
    sound,
    volume: musicVolume,
  }
  const result = pending.then(() => invoke<void>('save_room', { update }))
  pending = result.catch(() => {})
  return result
}
export const present = (grant: string, skip: boolean) => invoke<void>('present', { grant, skip })
