<script setup lang="ts">
import { onMounted, onUnmounted, ref, nextTick, watch, computed } from 'vue'
import {
  Gift,
  Droplets,
  Star,
  Settings,
  Volume2,
  VolumeX,
  Eye,
  EyeOff,
  Scan,
  Footprints,
} from 'lucide-vue-next'
import { goal } from '@poke-life/game-core'
import { runPixelHome, runWorld, type Interaction, type WorldAdapter } from '@poke-life/game-renderer'
import { appearance, connectAppearance } from '../../stores/appearance'
import { connectPacks, packRegistry, packRevision } from '../../stores/packs'
import { portrait, weather, cup, book } from './art'
import { useLife } from '../../stores/life'
import { useAudio } from './useAudio'
import { android, syncNow } from '../../services/native'
import LifeDialog from './LifeDialog.vue'
import QuestList from './QuestList.vue'
import ExercisePanel from './ExercisePanel.vue'
import RewardFeedback from './RewardFeedback.vue'
import { reducedFeedback } from './feedbackPreferences'
const exercise = ref<InstanceType<typeof ExercisePanel>>()
import { startRoomLifecycle } from './lifecycle'

const life = useLife(),
  pop = useAudio()
const canvas = ref<HTMLCanvasElement>(),
  dialog = ref<InstanceType<typeof LifeDialog>>(),
  quests = ref<InstanceType<typeof QuestList>>()
const memory = ref<HTMLDialogElement>()
const delivering = ref(false)
function deliver() {
  if (delivering.value) return
  memory.value?.close()
  delivering.value = true
  const finish = async () => {
    await life.present(false)
    world?.ownGift(displayGift.value)
    delivering.value = false
    pop(880)
    memory.value?.showModal()
  }
  if (world) {
    world.show('cat', '小橘带了一份礼物！')
    world.deliver(finish)
  } else void finish()
}
// A pending grant is already earned. Unwrapping or skipping puts it on the desk.
const displayGift = computed(() => {
  const status = life.state.souvenir?.status
  return status === 'seen' || status === 'skipped'
})
watch(displayGift, (visible) => world?.ownGift(visible))
const hidden = ref(false),
  error = ref(false)
const dust = Array.from({ length: 28 }, () => ({
  left: Math.random() * 100 + '%',
  top: Math.random() * 100 + '%',
  width: 2 + Math.random() * 4 + 'px',
  aspectRatio: 1,
  animationDelay: -Math.random() * 7 + 's',
}))
let world: WorldAdapter | undefined
// The 3D room is the default. The pixel room is an option with the same behaviour.
const renderer = computed(() => (appearance.value.renderer === '2d' ? '2d' : '3d'))
let worldRenderer: '2d' | '3d' = '3d'
let worldRequest = 0
let initialized = false
async function applyAppearance(active: WorldAdapter, value = appearance.value) {
  try {
    const warning = await active.setAppearance(value)
    if (warning && world === active && !document.hidden) life.notify(warning)
  } catch {
    if (world === active) life.notify('外观资源无法读取，保留上次可用画面，请修复安装后重试。')
  }
}
// A canvas keeps the context type it was created with, so switching between the
// 3D WebGL world and the 2D canvas mounts a fresh element through Vue's key.
const worldKey = ref(0)
async function startWorld() {
  if (!life.ready) return
  const request = ++worldRequest
  delivering.value = false
  world?.dispose()
  world = undefined
  worldKey.value++
  await nextTick()
  if (request !== worldRequest) return
  const target = canvas.value
  if (!target) return
  world =
    renderer.value === '2d'
      ? runPixelHome(target, act, packRegistry.value)
      : runWorld(target, act, undefined, { registry: packRegistry.value })
  worldRenderer = renderer.value
  world.grow(life.stats.cups, goal)
  world.ownGift(displayGift.value)
  world.setTime(life.now)
  const active = world
  await applyAppearance(active)
  if (request !== worldRequest) return
}
watch(packRevision, () => {
  if (initialized) void startWorld()
})
watch(appearance, (value) => {
  if (!initialized) return
  if (value.renderer !== worldRenderer) {
    void startWorld()
    return
  }
  if (world) void applyAppearance(world, value)
})
let lifecycle: ReturnType<typeof startRoomLifecycle> | undefined
let mounted = false
watch(
  () => life.stats.cups,
  (cups) => world?.grow(cups, goal),
)
let cancelRewardScene: (() => void) | undefined
let sceneRewardId = 0
function finishReward(id: number) {
  if (sceneRewardId !== id) return
  cancelRewardScene?.()
  cancelRewardScene = undefined
}
watch(
  () => life.reward,
  (reward) => {
    if (!reward || reducedFeedback.value || matchMedia('(prefers-reduced-motion: reduce)').matches) return
    cancelRewardScene?.()
    sceneRewardId = reward.id
    const shown = world?.show('yay', '又积累了一点成长！', reward.to > reward.from ? 2000 : 1000)
    cancelRewardScene = typeof shown === 'function' ? shown : undefined
  },
)
watch(
  () => life.now,
  (time) => world?.setTime(time),
)
onMounted(async () => {
  mounted = true
  lifecycle = startRoomLifecycle(life.init, life.tick, android ? syncNow : undefined)
  try {
    await lifecycle.ready
  } catch {
    error.value = true
    return
  }
  await nextTick()
  if (!mounted) return
  try {
    try {
      await connectPacks()
    } catch {
      /* The built-in pack stays available. */
    }
    try {
      await connectAppearance()
    } catch {
      /* Default appearance remains available. */
    }
    if (!mounted) return
    initialized = true
    await startWorld()
  } catch (e) {
    console.error(e)
    dialog.value?.open('graphics')
  }
})
onUnmounted(() => {
  mounted = false
  initialized = false
  worldRequest++
  lifecycle?.stop()
  world?.dispose()
  document.body.classList.remove('clean', 'outdoors', 'travelling')
})
async function act(kind: Interaction | 'rest') {
  life.tick()
  if (kind === 'souvenir') memory.value?.showModal()
  else if (kind === 'drink') {
    const cups = await life.water()
    if (cups === undefined) return
    world?.show('drink', cups === goal ? '八杯达成！' : '咕噜咕噜～')
  } else if (kind === 'travel') pop(330)
  else if (kind === 'sea') {
    pop()
    world?.show('yay', '听，海浪的声音～')
  } else if (kind === 'cat') {
    pop(880)
    world?.show('cat', '小橘喜欢你！')
  } else if (kind === 'flower') {
    const left = goal - life.stats.cups
    world?.show('yay', left > 0 ? '再喝 ' + left + ' 杯，小花就开啦' : '今天的花开啦！')
  } else if (kind === 'rest') {
    world?.show('rest', '闭眼休息一会儿…', 15000)
    pop(270)
  } else world?.show('yay', '今天也一起加油吧！')
}
function undo() {
  const action = life.undo
  life.dismiss()
  action?.()
}
function toggleSound() {
  life.state.sound = !life.state.sound
  life.save()
  pop()
}
function toggleUI() {
  hidden.value = document.body.classList.toggle('clean')
}
</script>
<template>
  <p v-if="error" role="alert">暂时无法读取本机存档，请重新打开小屋。原存档已保留。</p>
  <template v-if="life.ready">
    <main id="world">
      <canvas
        id="room"
        :key="worldKey"
        ref="canvas"
        aria-label="像素小屋，点击书桌工作、沙发休息、空地散步，出门探索小星球"
      ></canvas>
      <div id="dust"><i v-for="(style, i) in dust" :key="i" :style="style"></i></div>
      <div id="speech" hidden></div>
      <div id="hotspots"></div>
      <div id="veil"></div>
    </main>
    <header>
      <button id="player" class="paper player" title="查看成长记录" @click="dialog?.open('growth')">
        <span id="portrait" class="portrait" v-html="portrait"></span>
        <span class="stats">
          <span class="name"
            ><b id="name">{{ life.state.name }}</b> <span id="level">Lv.{{ life.stats.level }}</span></span
          >
          <span class="meter"
            ><Star /><span
              ><b
                id="xp"
                :style="{ width: (100 * life.stats.current) / life.stats.needed + '%' }"
              ></b></span
            ><small id="points">{{ life.stats.current }}/{{ life.stats.needed }}</small></span
          >
        </span>
      </button>
      <div class="tools">
        <button id="log" class="paper clock" title="日常记录" @click="dialog?.open('journal')">
          <span id="weather" v-html="weather"></span
          ><span
            ><b id="time">{{ life.now.toTimeString().slice(0, 5) }}</b
            ><small id="date"
              >{{ life.now.getMonth() + 1 }}月{{ life.now.getDate() }}日 周{{
                '日一二三四五六'[life.now.getDay()]
              }}</small
            ></span
          >
        </button>
        <button
          id="sound"
          class="paper circle"
          aria-label="音乐和音效"
          title="开关音乐和音效"
          :aria-pressed="life.state.sound"
          @click="toggleSound"
        >
          <Volume2 v-if="life.state.sound" /><VolumeX v-else />
        </button>
        <button id="settings" class="paper circle" aria-label="设置" @click="dialog?.open('settings')">
          <Settings />
        </button>
      </div>
    </header>
    <QuestList ref="quests" @drink="act('drink')" @edit="(task) => dialog?.open('task', task)" />
    <div id="notice" :hidden="!life.notice" role="status">
      {{ life.notice }}<button v-if="life.undo" @click="undo">撤销</button>
    </div>
    <nav id="actions" aria-label="日常互动">
      <button id="drink" @click="act('drink')"><span v-html="cup"></span><b>喝水</b></button>
      <button id="write" @click="dialog?.open('task')"><span v-html="book"></span><b>记任务</b></button>
      <button id="rest" aria-label="打开运动与今日记录" @click="exercise?.open()">
        <span><Footprints /></span><b>运动</b>
      </button>
    </nav>
    <div id="view">
      <button id="back" class="paper" hidden>回办公室</button>
      <button
        id="reset"
        class="paper circle"
        aria-label="复位视角"
        title="复位视角"
        @click="world?.reset()"
      >
        <Scan />
      </button>
      <button
        id="hide"
        class="paper circle"
        :aria-label="hidden ? '显示界面' : '隐藏界面'"
        @click="toggleUI"
      >
        <EyeOff v-if="hidden" /><Eye v-else />
      </button>
    </div>
    <aside v-if="life.state.souvenir?.status === 'pending' && !delivering" class="delivery paper">
      <button id="unwrap" @click="deliver"><Gift />小橘的礼物 · 拆开</button>
      <button id="skip" @click="life.present(true)">跳过</button>
    </aside>
    <dialog v-if="life.state.souvenir" id="keepsake" ref="memory">
      <Droplets />
      <h2>第一滴坚持</h2>
      <small>水滴摆件 · {{ life.state.souvenir.memory.day }}</small>
      <p>那天，你第一次完成了八杯水的约定。<br />小橘把这颗水滴留在了你的桌上。</p>
      <div class="row">
        <button class="secondary" @click="deliver">重看送礼</button
        ><button class="primary" @click="memory?.close()">收好啦</button>
      </div>
    </dialog>
    <LifeDialog ref="dialog" @added="quests?.reveal()" />
    <ExercisePanel ref="exercise" />
    <RewardFeedback @finished="finishReward" />
  </template>
</template>
