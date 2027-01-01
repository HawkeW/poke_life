<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import PixelPet from './PixelPet.vue'
import { createCompanion, greeting } from './companion'
import { MoonStar, Play, Footprints } from 'lucide-vue-next'
import { dateKey, goal } from '@poke-life/game-core'
import {
  onTaskCompleted,
  onSyncFeedback,
  onCancelReminder,
  onPetVisible,
  snooze,
  startRest,
  readCups,
  readLife,
  onTasksSynced,
  drink,
  onWater,
  onWaterSynced,
  onReminder,
  dragPet,
  openRoom,
  openExercise,
} from '../../services/native'

const cups = ref(0)
const exerciseCount = ref(0)
const {
  pose,
  reminder,
  prompt,
  cancel,
  bubble,
  seconds,
  visible,
  tap,
  sip,
  react,
  rest,
  celebrate,
  respond,
} = createCompanion()
let day = dateKey(),
  clock: number
let shown = true
const paused = ref(false)
function syncAnimation() {
  const hidden = document.hidden || !shown
  if (hidden === paused.value && clock) return
  paused.value = hidden
  visible(!hidden)
  window.clearTimeout(clock)
  if (!hidden) {
    const next = new Date()
    next.setHours(24, 0, 0, 0)
    clock = window.setTimeout(
      () => {
        clock = 0
        syncAnimation()
        void refresh()
      },
      next.getTime() - Date.now() + 100,
    )
  }
}
function toggleRest() {
  if (!seconds.value) void startRest().catch(() => react('小憩计时未同步'))
  rest()
}
async function later() {
  const kind = reminder.value
  if (!kind) return
  cancel(kind)
  try {
    await snooze(kind)
    if (pose.value === 'type') react('好，十分钟后再来～')
  } catch {
    react('稍后提醒设置失败')
  }
}
let drag: [number, number] | null = null
function start(e: PointerEvent) {
  if (e.button !== 0) return
  drag = [e.screenX, e.screenY]
  ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
}
function move(e: PointerEvent) {
  if (!drag || Math.hypot(e.screenX - drag[0], e.screenY - drag[1]) < 4) return
  drag = null
  ;(e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId)
  dragPet().catch(() => react('拖动失败，请重试'))
}
const room = () => openRoom().catch(() => react('小屋打开失败'))
const exercise = () => {
  cancel('rest')
  void openExercise().catch(() => react('陪练打开失败，请重试'))
}
const skipRest = () => {
  cancel('rest')
  void startRest()
}
const water = () => drink(dateKey()).catch(() => react('打卡失败，请重试'))
let revision = 0
async function refresh() {
  const request = ++revision
  try {
    const today = dateKey()
    const [count, snapshot] = await Promise.all([readCups(today), readLife()])
    if (request !== revision) return
    day = today
    cups.value = count
    exerciseCount.value = snapshot.tasks.filter((task) => task.exercise && task.done === today).length
  } catch {
    react('无法读取本机存档')
  }
}
const listeners = [
  onTasksSynced(refresh),
  onWaterSynced(refresh),
  onTaskCompleted(celebrate),
  onSyncFeedback(respond),
  onWater((event) => {
    if (event.day !== dateKey()) return
    revision++
    day = event.day
    cups.value = event.cups
    if (event.delta > 0) sip(event.cups)
  }),
  onReminder((kind) => prompt(kind, cups.value)),
  onCancelReminder(cancel),
  onPetVisible((show) => {
    shown = show
    syncAnimation()
    if (show) void refresh()
  }),
]
onMounted(async () => {
  syncAnimation()
  document.addEventListener('visibilitychange', syncAnimation)
  window.addEventListener('focus', refresh)
  await Promise.all(listeners)
  await refresh()
  if (!document.hidden && localStorage.getItem('lastGreeting') !== day && pose.value === 'type') {
    react(greeting(new Date().getHours()))
    localStorage.setItem('lastGreeting', day)
  }
})
onUnmounted(() => {
  visible(false)
  window.clearTimeout(clock)
  document.removeEventListener('visibilitychange', syncAnimation)
  window.removeEventListener('focus', refresh)
  listeners.forEach(async (listener) => (await listener)())
})
</script>
<template>
  <output :hidden="!bubble" id="bubble" aria-live="polite">{{ bubble }}</output>
  <button
    id="pet"
    :data-pose="pose"
    :class="{ paused }"
    @pointerdown="start"
    @pointermove="move"
    @lostpointercapture="drag = null"
    @pointerup="drag = null"
    @pointercancel="drag = null"
    @click="tap(cups)"
    @dblclick="room"
    @contextmenu.prevent="toggleRest"
    aria-label="小满，拖动移动，双击打开小屋"
    title="拖动移动 · 双击打开小屋 · 右键小憩"
  >
    <PixelPet :pose="pose" :paused="paused" />
  </button>
  <span v-if="pose === 'yay'" class="stars" aria-hidden="true">✦</span>
  <span v-if="pose === 'rest'" class="zzz" aria-hidden="true">z Z</span>
  <div v-if="reminder" id="actions" class="prompt">
    <button id="accept" @click="reminder === 'water' ? water() : exercise()">
      {{ reminder === 'water' ? '喝了一杯' : '一起动一动' }}
    </button>
    <button id="later" @click="later">10 分钟后</button>
    <button v-if="reminder === 'rest'" @click="skipRest">跳过</button>
  </div>
  <div v-else id="actions">
    <button id="cup" @click="water" title="喝水打卡" aria-label="喝一杯水">
      <svg viewBox="0 0 22 22">
        <path d="M11 1Q3 11 3 14a8 8 0 0 0 16 0Q19 11 11 1" fill="#4bb5da" />
        <path stroke="white" stroke-width="2" stroke-linecap="round" fill="none" d="M7 14q0 3 3 4" /></svg
      ><span id="count">{{ cups }} / {{ goal }}</span>
    </button>
    <button
      id="nap"
      :title="seconds ? '结束小憩' : '小憩 15 秒'"
      :aria-label="seconds ? '结束小憩' : '小憩 15 秒'"
      @click="toggleRest"
    >
      <Play v-if="seconds" /><MoonStar v-else />
    </button>
    <button id="room" @click="room" title="打开小屋" aria-label="打开小屋">
      <svg viewBox="0 0 24 24">
        <path d="M4 10h16v11H4Z" fill="#ffc765" />
        <path d="M2 11l10-9 10 9" fill="#eb8358" stroke="#ad5a43" stroke-linecap="round" stroke-width="2" />
        <path d="M9 21v-7h6v7" fill="#579684" />
      </svg>
    </button>
    <button
      id="exercise"
      @click="exercise"
      title="运动与今日记录"
      :aria-label="`打开运动，今日${exerciseCount}次`"
    >
      <Footprints />{{ exerciseCount }}
    </button>
  </div>
</template>
