<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { dateKey, goal } from '@poke-life/game-core'
import { readLife, drink, onWater, onReminder, dragPet, openRoom } from '../../services/native'

const cups = ref(0),
  bubble = ref(''),
  frame = ref(0)
const position = computed(
  () => ((frame.value % 4) * 100) / 3 + '% ' + Math.floor(frame.value / 4) * 50 + '%',
)
let day = dateKey(),
  until = 0,
  idle = 0
function react(text: string, pose = 10, ms = 2200) {
  bubble.value = text
  frame.value = pose
  until = Date.now() + ms
}
let animation: number, clock: number
function syncAnimation() {
  window.clearInterval(animation)
  if (!document.hidden)
    animation = window.setInterval(() => {
      if (Date.now() < until) return
      bubble.value = ''
      frame.value = idle++ % 8
    }, 125)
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
const water = () => drink(dateKey()).catch(() => react('打卡失败，请重试'))
async function refresh() {
  try {
    const state = await readLife()
    day = dateKey()
    cups.value = state.days[day]?.cups ?? 0
  } catch {
    react('无法读取本机存档')
  }
}
const listeners = [
  onWater((event) => {
    if (event.day !== dateKey()) return
    day = event.day
    cups.value = event.cups
    if (event.delta > 0) react(event.cups === goal ? '八杯达成！' : '咕噜～ 第 ' + event.cups + ' 杯', 8)
  }),
  onReminder(() => react('喝口水，歇一歇吧', 8, 15000)),
]
onMounted(async () => {
  syncAnimation()
  document.addEventListener('visibilitychange', syncAnimation)
  window.addEventListener('focus', refresh)
  clock = window.setInterval(() => {
    if (day !== dateKey()) void refresh()
  }, 15000)
  await Promise.all(listeners)
  await refresh()
})
onUnmounted(() => {
  window.clearInterval(animation)
  window.clearInterval(clock)
  document.removeEventListener('visibilitychange', syncAnimation)
  window.removeEventListener('focus', refresh)
  listeners.forEach(async (listener) => (await listener)())
})
</script>
<template>
  <output :hidden="!bubble" id="bubble" aria-live="polite">{{ bubble }}</output>
  <button
    id="pet"
    :style="{ backgroundPosition: position }"
    @pointerdown="start"
    @pointermove="move"
    @lostpointercapture="drag = null"
    @pointerup="drag = null"
    @pointercancel="drag = null"
    @click="react('今天也一起加油吧！')"
    @dblclick="room"
    @contextmenu.prevent="react('闭眼休息一下～', 9, 15000)"
    aria-label="小满，拖动移动，双击打开小屋"
    title="拖动移动 · 双击打开小屋 · 右键小憩"
  ></button>
  <div id="actions">
    <button id="cup" @click="water" title="喝水打卡" aria-label="喝一杯水">
      <svg viewBox="0 0 22 22">
        <path d="M11 1Q3 11 3 14a8 8 0 0 0 16 0Q19 11 11 1" fill="#4bb5da" />
        <path stroke="white" stroke-width="2" stroke-linecap="round" fill="none" d="M7 14q0 3 3 4" /></svg
      ><span id="count">{{ cups }} / {{ goal }}</span>
    </button>
    <button id="room" @click="room" title="打开小屋" aria-label="打开小屋">
      <svg viewBox="0 0 24 24">
        <path d="M4 10h16v11H4Z" fill="#ffc765" />
        <path d="M2 11l10-9 10 9" fill="#eb8358" stroke="#ad5a43" stroke-linecap="round" stroke-width="2" />
        <path d="M9 21v-7h6v7" fill="#579684" />
      </svg>
    </button>
  </div>
</template>
