import { defineStore } from 'pinia'
import { ref, computed, onScopeDispose } from 'vue'
import {
  goal,
  waterXP,
  dateKey,
  newLife,
  summary,
  assign,
  recordProgress,
  startDay,
  toggleTask,
} from '@poke-life/game-core'
import type { Task, Template } from '@poke-life/contracts'
import * as native from '../services/native'
import { rewardFeedback, type RewardFeedback, type RewardKind } from './rewardFeedback'
import type { Snapshot, Grant } from '@poke-life/contracts'

export const useLife = defineStore('life', () => {
  const state = ref(newLife()),
    ready = ref(false),
    now = ref(new Date())
  const day = computed(() => dateKey(now.value))
  const reward = ref<RewardFeedback & { id: number }>()
  let rewardId = 0
  let remoteRevision = 0
  const played = new Set<string>()
  function feedback(before: Snapshot, entries: Grant[], kind: RewardKind) {
    const fresh = entries.filter((g) => !played.has(g.event + '/' + g.source))
    for (const g of fresh) played.add(g.event + '/' + g.source)
    const result = rewardFeedback(before, state.value, fresh, kind)
    if (result && !document.hidden) reward.value = { ...result, id: ++rewardId }
  }
  function checkpoint(): Snapshot {
    return JSON.parse(JSON.stringify(state.value))
  }
  const stats = computed(() => summary(state.value, day.value))
  const library = computed(() => state.value.library!)
  const tasks = computed(() =>
    [...stats.value.visible].filter((t) => !t.exercise).sort((a, b) => Number(!!a.done) - Number(!!b.done)),
  )
  const notice = ref(''),
    undo = ref<(() => void) | null>(null)
  let timer: number
  function notify(text: string, reverse: (() => void) | null = null) {
    notice.value = text
    undo.value = reverse
    window.clearTimeout(timer)
    timer = window.setTimeout(dismiss, reverse ? 4800 : 2500)
  }
  function dismiss() {
    notice.value = ''
    undo.value = null
  }
  function tick() {
    const last = day.value
    now.value = new Date()
    if (last !== day.value) {
      dismiss()
      if (ready.value && startDay(state.value, day.value)) save()
    }
  }
  let updates = Promise.resolve()
  async function readCurrentLife() {
    let revision: number
    let snapshot: Awaited<ReturnType<typeof native.readLife>>
    do {
      revision = externalRevision
      snapshot = await native.readLife()
    } while (revision !== externalRevision)
    return snapshot
  }
  function syncGrants(reloadTasks = false, remote = false) {
    updates = updates
      .then(async () => {
        const list = (state.value.grants ??= [])
        const cursor = list.at(-1)?.seq ?? 0
        const snapshot = reloadTasks || remote ? await readCurrentLife() : undefined
        const entries = snapshot
          ? (snapshot.grants ?? []).filter((g) => g.seq > cursor)
          : await native.readGrants(cursor)
        if (
          !state.value.souvenir &&
          entries.some((g) => g.source === 'water/' + g.day + '/' + goal && !g.reverses)
        ) {
          state.value.souvenir = (snapshot ?? (await readCurrentLife())).souvenir
        }
        const previous = stats.value.level
        if (snapshot && (snapshot.cliRevision ?? 0) > (state.value.cliRevision ?? 0)) {
          // Keep open task editors attached to the same reactive objects.
          const existing = new Map(state.value.tasks.map((t) => [t.id, t]))
          state.value.tasks = snapshot.tasks.map((t) =>
            Object.assign(existing.get(t.id) ?? {}, { deleted: undefined }, t),
          )
          state.value.library = snapshot.library ?? { skills: [] }
          state.value.cliRevision = snapshot.cliRevision
          state.value.name = snapshot.name
          state.value.sound = snapshot.sound
          state.value.musicVolume = snapshot.musicVolume
        }
        if (remote && snapshot) {
          state.value.days = snapshot.days
          state.value.souvenir = snapshot.souvenir
        }
        list.push(...entries)
        if (remote) {
          if (stats.value.level < previous || entries.some((g) => g.reverses))
            notify('进度和奖励已更正，可在日常记录查看关联流水')
          return
        }
      })
      .catch(() => notify('成长记录读取失败，请重开小屋'))
    return updates
  }
  let externalRevision = 0
  const subscription = native.onWater(({ day: key, cups }) => {
    tick()
    externalRevision++
    state.value.days[key] = { cups }
    if (ready.value) void syncGrants()
  })
  const remoteSubscription = native.onWaterSynced(() => {
    remoteRevision++
    externalRevision++
    if (ready.value) void syncGrants(false, true)
  })
  const remoteTasks = native.onTasksSynced(() => {
    remoteRevision++
    externalRevision++
    if (ready.value) void syncGrants(true, true)
  })
  const taskSubscription = native.onTasksChanged((revision) => {
    remoteRevision++
    externalRevision++
    if (ready.value && revision > (state.value.cliRevision ?? 0)) void syncGrants(true)
  })
  async function init() {
    await Promise.all([subscription, taskSubscription, remoteSubscription, remoteTasks])
    let revision
    do {
      revision = externalRevision
      state.value = await native.readLife()
    } while (revision !== externalRevision)
    state.value.library ??= { skills: [] }
    ready.value = true
    if (startDay(state.value, day.value)) save()
  }
  onScopeDispose(() => {
    window.clearTimeout(timer)
    void taskSubscription.then((stop) => stop())
    void remoteSubscription.then((stop) => stop())
    void remoteTasks.then((stop) => stop())
    void subscription.then((stop) => stop())
  })
  function save() {
    if (!ready.value) return
    return native
      .saveRoom(state.value)
      .then(async (receipt) => {
        await syncGrants()
        return receipt
      })
      .catch(async (error) => {
        if (error === 'STALE_ROOM') {
          await syncGrants(true)
          notify('任务刚由外部更新，本次修改未保存，请重试')
        } else notify('本机存档写入失败')
      })
  }
  async function water() {
    tick()
    const key = day.value
    try {
      const before = checkpoint()
      const id = crypto.randomUUID()
      const cups = await native.drink(key, 1, id)
      await syncGrants()
      feedback(
        before,
        (state.value.grants ?? []).filter((g) => g.event === id),
        'water',
      )
      notify(
        '第 ' +
          cups +
          ' 杯' +
          (cups > goal ? ' · 已记录' : ' · 健康 +' + waterXP + (cups === goal ? ' · 八杯达标！' : '')),
        () => void undoDrink(key, id),
      )
      return cups
    } catch {
      notify('喝水记录未保存')
    }
  }
  async function undoDrink(key: string, target?: string) {
    dismiss()
    try {
      await native.drink(key, -1, undefined, target)
    } catch {
      notify('撤销失败，请重试')
    }
  }
  function create(input: Template, remember: boolean) {
    tick()
    assign(state.value, day.value, input, remember)
    save()
  }
  async function toggle(task: Task, amount?: number) {
    tick()
    const before = checkpoint(),
      revision = remoteRevision
    const wasDone = task.done
    if (task.plan) recordProgress(task, day.value, amount ?? (task.done ? -1 : 1))
    else toggleTask(state.value, day.value, task.id)
    const saved = await save()
    if (saved && !wasDone && task.done && revision === remoteRevision) {
      feedback(
        before,
        saved.filter((g) => g.source === `task/${task.done}/${task.id}`),
        'task',
      )
    }
  }
  function remove(task: Task) {
    task.deleted = true
    save()
    notify('已删除待办', () => {
      task.deleted = false
      save()
    })
  }
  return {
    state,
    reward,
    checkpoint,
    feedback,
    library,
    ready,
    now,
    day,
    stats,
    tasks,
    init,
    tick,
    async present(skip: boolean) {
      const gift = state.value.souvenir
      if (!gift || gift.status !== 'pending') return
      try {
        await native.present(gift.grant, skip)
        gift.status = skip ? 'skipped' : 'seen'
      } catch {
        notify('送礼进度未保存，请重试')
      }
    },
    save,
    water,
    create,
    rename(task: Task, title: string) {
      task.title = title.trim()
      save()
    },
    toggle,
    remove,
    notify,
    notice,
    undo,
    undoDrink,
    dismiss,
  }
})
