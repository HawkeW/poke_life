import { invoke } from '@tauri-apps/api/core'
import { appearanceSchema, type Appearance } from '@poke-life/contracts'
export const appearancePreferences = async (value?: Appearance) =>
  appearanceSchema.parse(
    await invoke('appearance_preferences', { value: value ? appearanceSchema.parse(value) : null }),
  )
export const onAppearanceChanged = (fn: (value: Appearance) => void) =>
  listen<unknown>('appearance-changed', ({ payload }) => {
    const result = appearanceSchema.safeParse(payload)
    if (result.success) fn(result.data)
  })
import {
  exerciseRecordSchema,
  exerciseOriginSchema,
  exerciseCompletionSchema,
  type ExerciseRecord,
  type ExerciseCompletion,
} from '@poke-life/contracts'
export const beginExercise = async (record: ExerciseRecord) =>
  exerciseOriginSchema.parse(await invoke('exercise_begin', { record: exerciseRecordSchema.parse(record) }))
export const legacyExerciseSaved = (record: ExerciseRecord) =>
  invoke<boolean>('exercise_legacy_saved', { record: exerciseRecordSchema.parse(record) })
export const completeExercise = (value: ExerciseCompletion) => {
  const { record, origin } = exerciseCompletionSchema.parse(value)
  return invoke<void>('exercise_complete', { record, origin })
}
export const exercisePreferences = (enabled?: boolean) =>
  invoke<boolean>('exercise_preferences', { enabled: enabled ?? null })
export const openExercise = () => invoke<void>('exercise_open')
export const consumeExerciseOpen = () => invoke<boolean>('exercise_consume_open')
export const exerciseRest = () => invoke<void>('exercise_rest')
export const onExerciseOpen = (fn: () => void) => listen('exercise-open', fn)
export const onExercisePreferences = (fn: (enabled: boolean) => void) =>
  listen<unknown>('exercise-preferences', ({ payload }) => {
    if (typeof payload === 'boolean') fn(payload)
  })
import { listen } from '@tauri-apps/api/event'
import {
  grantSchema,
  syncStatusSchema,
  syncFeedbackSchema,
  devicesSchema,
  invitationSchema,
  backupDataSchema,
  backupHandleSchema,
  restorePreviewSchema,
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
  const result = pending.then(async () => grantSchema.array().parse(await invoke('save_room', { update })))
  pending = result.then(
    () => {},
    () => {},
  )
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
export const syncDevices = async () => devicesSchema.parse(await invoke('sync_devices'))
export const syncInvite = async () => invitationSchema.parse(await invoke('sync_invite'))
export const syncRevoke = (device: string) => invoke<void>('sync_revoke', { device })
export const syncRegister = (server: string, username: string, password: string, invite: string) =>
  invoke<void>('sync_register', { server, username, password, invite })
export async function exportBackup() {
  const { save } = await import('@tauri-apps/plugin-dialog')
  const path = await save({
    defaultPath: 'poke-life-' + new Date().toISOString().slice(0, 19).replaceAll(':', '-') + '.sqlite3',
    filters: [{ name: 'Poke Life 存档', extensions: ['sqlite3'] }],
  })
  if (!path) return false
  await invoke('backup_check_path', { path })
  const encoded = backupDataSchema.parse(await invoke('backup_export'))
  const bytes = Uint8Array.from(atob(encoded), (char) => char.charCodeAt(0))
  const { writeFile, readFile } = await import('@tauri-apps/plugin-fs')
  await writeFile(path, bytes)
  const saved = await readFile(path)
  if (saved.length !== bytes.length || saved.some((value, index) => value !== bytes[index]))
    throw new Error('备份文件复读校验失败，请另选保存位置')
  return true
}
export async function previewBackup() {
  const { open } = await import('@tauri-apps/plugin-dialog')
  const path = await open({
    multiple: false,
    filters: [{ name: 'Poke Life 存档', extensions: ['sqlite3'] }],
  })
  if (!path || Array.isArray(path)) return
  await invoke('backup_check_path', { path })
  const { readFile, stat } = await import('@tauri-apps/plugin-fs')
  if ((await stat(path)).size > 64 * 1024 * 1024) throw new Error('备份不能超过 64 MiB')
  const bytes = await readFile(path)
  if (bytes.length > 64 * 1024 * 1024) throw new Error('备份不能超过 64 MiB')
  const parts: string[] = []
  for (let i = 0; i < bytes.length; i += 8192)
    parts.push(String.fromCharCode(...bytes.subarray(i, i + 8192)))
  const handle = backupHandleSchema.parse(await invoke('backup_preview', { data: btoa(parts.join('')) }))
  try {
    return restorePreviewSchema.parse(handle)
  } catch (error) {
    await cancelBackup(handle.id)
    throw error
  }
}
export const cancelBackup = (id: string) => invoke<void>('backup_cancel', { id })
export const restoreBackup = (id: string) => invoke<string>('backup_commit', { id })
