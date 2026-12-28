import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import {
  grantSchema,
  syncStatusSchema,
  syncFeedbackSchema,
  type SyncFeedback,
  pairingCodeSchema,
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
export const drink = (day: string, delta: 1 | -1 = 1, id = crypto.randomUUID(), target?: string) =>
  invoke<number>('water', { day, delta, id, target })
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

export const android = typeof navigator !== 'undefined' && /Android/i.test(navigator.userAgent)
const reminderId = 3501
export async function scheduleReminder(minutes: 0 | 45 | 60) {
  const notifications = await import('@tauri-apps/plugin-notification')
  if (
    minutes > 0 &&
    !(await notifications.isPermissionGranted()) &&
    (await notifications.requestPermission()) !== 'granted'
  ) {
    throw new Error('请在系统设置中允许小满日常发送通知')
  }
  await notifications.cancel([reminderId])
  if (!minutes) return
  const body = minutes === 60 ? '喝口水吧，回小屋记一杯。' : '站起来走走，让眼睛休息一下吧。'
  const schedule = notifications.Schedule.at(new Date(Date.now() + minutes * 60000))
  await invoke('plugin:notification|notify', {
    options: { id: reminderId, title: '小满日常', body, schedule },
  })
}
export const onWaterSynced = (fn: () => void) => listen('water-synced', fn)
export const onTasksSynced = (fn: () => void) => listen('tasks-synced', fn)
export const onSyncFeedback = (fn: (feedback: SyncFeedback) => void) =>
  listen<unknown>('sync-feedback', ({ payload }) => fn(syncFeedbackSchema.parse(payload)))
export const syncStatus = async () => syncStatusSchema.parse(await invoke('sync_status'))
export const syncLogin = (server: string, username: string, password: string, code: string) =>
  invoke<void>('sync_login', { server, username, password, code })
export const syncLogout = () => invoke<void>('sync_logout')
export const syncCode = async () => pairingCodeSchema.parse(await invoke('sync_code'))
export const syncNow = (active = true) => invoke<void>('sync_now', { active })
