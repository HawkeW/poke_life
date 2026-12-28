import { defineStore } from 'pinia'
import { ref, computed, onScopeDispose } from 'vue'
import { goal, waterXP, dateKey, newLife, summary, addTask, toggleTask } from '@poke-life/game-core'
import type { Task } from '@poke-life/contracts'
import * as native from '../services/native'

export const useLife = defineStore('life', () => {
  const state = ref(newLife()),
    ready = ref(false),
    now = ref(new Date())
  const day = computed(() => dateKey(now.value))
  const stats = computed(() => summary(state.value, day.value))
  const library = computed(() => state.value.library!)
  const tasks = computed(() => [...stats.value.visible].sort((a, b) => Number(!!a.done) - Number(!!b.done)))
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
    if (last !== day.value) dismiss()
  }
  let updates = Promise.resolve()
  function syncGrants() {
    updates = updates
      .then(async () => {
        const list = (state.value.grants ??= [])
        const entries = await native.readGrants(list.at(-1)?.seq ?? 0)
        const previous = stats.value.level
        list.push(...entries)
        if (stats.value.level > previous) notify('升级啦！人生 Lv.' + stats.value.level)
      })
      .catch(() => notify('成长记录读取失败，请重开小屋'))
    return updates
  }
  const subscription = native.onWater(({ day: key, cups }) => {
    tick()
    state.value.days[key] = { cups }
    if (ready.value) void syncGrants()
  })
  async function init() {
    await subscription
    state.value = await native.readLife()
    state.value.library ??= { skills: [] }
    ready.value = true
  }
  onScopeDispose(() => {
    window.clearTimeout(timer)
    void subscription.then((stop) => stop())
  })
  function save() {
    if (!ready.value) return
    return native
      .saveRoom(state.value)
      .then(syncGrants)
      .catch(() => notify('本机存档写入失败'))
  }
  async function water() {
    tick()
    const key = day.value
    try {
      const cups = await native.drink(key)
      notify(
        '第 ' +
          cups +
          ' 杯' +
          (cups > goal ? ' · 已记录' : ' · 健康 +' + waterXP + (cups === goal ? ' · 八杯达标！' : '')),
        () => void undoDrink(key),
      )
      return cups
    } catch {
      notify('喝水记录未保存')
    }
  }
  async function undoDrink(key: string) {
    dismiss()
    try {
      await native.drink(key, -1)
    } catch {
      notify('撤销失败，请重试')
    }
  }
  function edit(title: string, task?: Task) {
    tick()
    if (task) task.title = title.trim()
    else addTask(state.value, day.value, title)
    save()
  }
  function toggle(task: Task) {
    tick()
    toggleTask(state.value, day.value, task.id)
    save()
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
    library,
    ready,
    now,
    day,
    stats,
    tasks,
    init,
    tick,
    save,
    water,
    edit,
    toggle,
    remove,
    notify,
    notice,
    undo,
    undoDrink,
    dismiss,
  }
})
