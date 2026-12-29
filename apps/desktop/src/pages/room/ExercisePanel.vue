<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, shallowRef, reactive } from 'vue'
import { X, Volume2, VolumeX, Footprints, Hand, Wind, Shuffle, Pause, Play } from 'lucide-vue-next'
import { ExerciseSession, exerciseConfig, exerciseChart, exercisePose, dateKey } from '@poke-life/game-core'
import {
  exerciseConfigSchema,
  exerciseRecordSchema,
  exerciseCompletionSchema,
  type ExerciseConfig,
  type ExerciseOrigin,
} from '@poke-life/contracts'
import { ExerciseDraft } from '@poke-life/game-core'
const draft = reactive(new ExerciseDraft())
let origin: ExerciseOrigin | undefined
import * as native from '../../services/native'
import { useLife } from '../../stores/life'
const petImage = new URL('../pet/pet.webp', import.meta.url).href
const life = useLife(),
  dialog = ref<HTMLDialogElement>(),
  config = shallowRef<ExerciseConfig>(exerciseConfig),
  page = ref(config.value.defaultPage),
  actionId = ref(config.value.defaultAction),
  session = shallowRef<ExerciseSession>(),
  position = ref(0),
  status = ref('preview'),
  muted = ref(true),
  message = ref(''),
  busy = ref(false),
  recoveryPending = ref(false),
  enabled = ref(true),
  offer = ref(false),
  failedArt = ref(false)
const selected = computed(() => exerciseChart(config.value, actionId.value)),
  layout = computed(() => config.value.pages.find((p) => p.id === page.value)?.layout ?? 'stage')
const today = computed(() => life.state.tasks.filter((t) => t.exercise && t.done === life.day).length)
const icons = { feet: Footprints, hands: Hand, breath: Wind }
const total = computed(() => {
  const c = selected.value.chart
  return (c.prepare + c.finish + (60 / c.bpm) * c.beats * c.loops) * 1000
})
const phase = computed(() =>
  position.value < selected.value.chart.prepare * 1000
    ? 'prepare'
    : position.value < total.value - selected.value.chart.finish * 1000
      ? 'play'
      : 'finish',
)
const beat = computed(() =>
  Math.max(0, (position.value - selected.value.chart.prepare * 1000) / (60000 / selected.value.chart.bpm)),
)
const poseSample = computed(() => exercisePose(selected.value.chart, beat.value))
const current = computed(() => poseSample.value.event)
const poseName = computed(() =>
  phase.value === 'prepare'
    ? '准备好，跟小满慢慢来'
    : phase.value === 'finish'
      ? '放松落下，收尾中…'
      : {
          lift:
            current.value.lane === 'left'
              ? '左脚尖抬起'
              : current.value.lane === 'right'
                ? '右脚尖抬起'
                : '两脚尖一起抬起',
          open: '舒展手掌',
          close: '轻轻握拳',
          inhale: '自然吸气',
          exhale: '缓缓呼气',
        }[current.value.pose],
)
const frame = computed(() => {
  if (phase.value !== 'play') return 0
  const f = Math.min(5, Math.floor(poseSample.value.progress * 6))
  return selected.value.action.renderer === 'feet'
    ? (current.value.lane === 'right' ? 6 : current.value.lane === 'both' ? 12 : 0) + f
    : current.value.pose === 'open' || current.value.pose === 'inhale'
      ? f
      : 5 - f
})
const notes = computed(() => {
  const c = selected.value.chart
  const events = []
  for (let loop = 0; loop < c.loops; loop++)
    for (const e of c.events) {
      const distance = loop * c.beats + e.beat - beat.value
      if (distance >= -0.4 && distance < 5)
        events.push({ ...e, key: loop + '-' + e.beat, x: 20 + distance * 16 })
    }
  return events
})
let raf = 0,
  last = 0,
  audio: AudioContext | undefined,
  lastBeat = -1,
  mounted = true,
  active = 0,
  check = 0
function clickBeat() {
  if (muted.value || !window.AudioContext) return
  audio ??= new AudioContext()
  const source = audio.createBufferSource(),
    buffer = audio.createBuffer(1, Math.floor(audio.sampleRate * 0.035), audio.sampleRate),
    data = buffer.getChannelData(0)
  for (let i = 0; i < data.length; i++)
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (data.length / 7)) * 0.08
  source.buffer = buffer
  source.connect(audio.destination)
  source.start()
}
function toggleBeat() {
  muted.value = !muted.value
  if (!window.AudioContext) {
    muted.value = true
    message.value = '此设备暂不支持节拍音效，图形提示仍可使用。'
    return
  }
  if (!muted.value) {
    audio ??= new AudioContext()
    void audio.resume()
  } else void audio?.suspend()
}
function reset() {
  if (draft.locked) return
  session.value?.end()
  session.value = undefined
  position.value = 0
  status.value = 'preview'
  lastBeat = -1
  message.value = ''
  failedArt.value = false
}
function choose(id: string) {
  if (busy.value || recoveryPending.value || draft.locked) {
    message.value = '请先重试保存上一轮完整练习。'
    return
  }
  if (localStorage.getItem('poke-life/exercise-pending')) {
    message.value = '请先重试保存上一轮完整练习。'
    return
  }
  reset()
  actionId.value = id
  preload()
}
function preload() {
  for (let i = 0; i < (selected.value.action.renderer === 'feet' ? 18 : 6); i++) {
    const image = new Image()
    image.src = `/exercise/${selected.value.action.art}-${i}.webp`
  }
}
async function save() {
  if (busy.value || draft.busy) return
  if (!draft.pending) {
    const record = session.value?.completion()
    if (record && origin) draft.capture({ version: 2, record, origin })
  }
  if (!draft.pending) return
  busy.value = true
  try {
    await draft.save(async (value) => {
      localStorage.setItem('poke-life/exercise-pending', JSON.stringify(value))
      await native.completeExercise(value)
      localStorage.removeItem('poke-life/exercise-pending')
    })
    await life.init()
    message.value = '完整陪练已记下，今天第 ' + today.value + ' 次。'
  } catch {
    message.value = draft.pending
      ? '本次已完整结束，记录待重试。请点重试保存。'
      : '记录已保存，界面刷新失败，请重新打开小屋。'
  } finally {
    busy.value = false
  }
}
async function start() {
  if (busy.value || recoveryPending.value || draft.locked) {
    message.value = '请先重试保存上一轮完整练习。'
    return
  }
  if (localStorage.getItem('poke-life/exercise-pending')) {
    message.value = '请先重试保存上一轮完整练习。'
    return
  }
  offer.value = false
  active = 0
  void native.exerciseRest()
  if (!session.value || status.value === 'completed' || status.value === 'ended') {
    const r = {
      session: crypto.randomUUID(),
      day: dateKey(),
      action: actionId.value,
      label: selected.value.action.name,
      duration: Math.round(total.value),
    }
    busy.value = true
    draft.busy = true
    try {
      origin = await native.beginExercise(r)
      session.value = new ExerciseSession(selected.value.chart, r)
    } catch {
      message.value = '练习归属读取失败，尚未开始，请重试。'
      return
    } finally {
      busy.value = false
      draft.busy = false
    }
    position.value = 0
  }
  session.value.start()
  if (document.hidden) session.value.pause()
  status.value = session.value.status
  last = performance.now()
  if (!muted.value && status.value === 'running') {
    audio ??= new AudioContext()
    void audio.resume()
  }
}
function pause() {
  session.value?.pause()
  status.value = session.value?.status ?? 'preview'
  void audio?.suspend()
}
function end() {
  if (session.value?.status === 'completed') return
  session.value?.end()
  status.value = 'ended'
  message.value = '这一轮先休息，不记完成次数。'
  void audio?.suspend()
}
function visibility() {
  if (document.hidden) {
    pause()
    active = 0
  } else last = performance.now()
}
function open(random = false) {
  if (random) choose(config.value.actions[Math.floor(Math.random() * config.value.actions.length)].id)
  dialog.value?.showModal()
  preload()
  offer.value = false
  void native.exerciseRest()
}
function close() {
  if (busy.value) return
  if (status.value === 'running' || status.value === 'paused') end()
  dialog.value?.close()
}
function tick(now: number) {
  if (!mounted) return
  const delta = now - last
  last = now
  if (session.value?.status === 'running') {
    if (document.hidden || delta > 1000) {
      pause()
      message.value = '离开页面或播放中断，已暂停。'
    } else {
      session.value.advance(delta)
      position.value = session.value.elapsed
      status.value = session.value.status
      const b = Math.floor(beat.value)
      if (phase.value === 'play' && b !== lastBeat) {
        lastBeat = b
        clickBeat()
      }
      if (status.value === 'completed') void save()
    }
  }
  raf = requestAnimationFrame(tick)
}
async function preferences() {
  try {
    enabled.value = await native.exercisePreferences(!enabled.value)
  } catch {
    message.value = '提醒设置保存失败，请重试。'
  }
  active = 0
}
async function postpone(skip = false) {
  offer.value = false
  active = skip ? 0 : 35 * 60 * 1000
  if (skip) await native.exerciseRest()
  else if (!native.android) await native.snooze('rest')
}
async function consume() {
  try {
    enabled.value = await native.exercisePreferences()
    if (await native.consumeExerciseOpen()) {
      if (!dialog.value?.open) open(true)
    }
  } catch {
    message.value = '陪练入口读取失败，请重新打开。'
  }
}
const listeners = [
  native.onExercisePreferences((value) => {
    enabled.value = value
    active = 0
    if (!value) offer.value = false
  }),
  native.onExerciseOpen(consume),
  native.onReminder((k) => {
    if (k === 'rest' && !dialog.value?.open) offer.value = true
  }),
  native.onCancelReminder((k) => {
    if (k === 'rest') offer.value = false
  }),
]
async function recoverPending() {
  if (busy.value || draft.busy) return
  busy.value = true
  recoveryPending.value = true
  try {
    const pending = localStorage.getItem('poke-life/exercise-pending')
    if (pending) {
      const parsed = JSON.parse(pending)
      if (parsed.version === 2) {
        draft.capture(exerciseCompletionSchema.parse(parsed))
      } else {
        const record = exerciseRecordSchema.parse(parsed)
        if (await native.legacyExerciseSaved(record)) {
          localStorage.removeItem('poke-life/exercise-pending')
          message.value = '旧记录已核对，原有完成记录仍保留，没有重复写入。'
        } else {
          const prior = JSON.parse(localStorage.getItem('poke-life/exercise-legacy-pending') ?? '[]')
          localStorage.setItem(
            'poke-life/exercise-legacy-pending',
            JSON.stringify(
              prior.some((entry: unknown) => JSON.stringify(entry) === JSON.stringify(parsed))
                ? prior
                : [...prior, parsed],
            ),
          )
          localStorage.removeItem('poke-life/exercise-pending')
          message.value = '旧待保存记录归属未知，已保留待人工核对，未写入或上传。'
        }
      }
    }
    recoveryPending.value = false
  } catch {
    message.value = '旧记录核对或隔离失败，原记录已保留，请重试核对。'
  } finally {
    busy.value = false
  }
  if (!recoveryPending.value && draft.pending) await save()
}
onMounted(async () => {
  last = performance.now()
  raf = requestAnimationFrame(tick)
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('focus', consume)
  enabled.value = await native.exercisePreferences()
  await Promise.all(listeners)
  await consume()
  check = window.setInterval(() => {
    if (native.android && !document.hidden && !dialog.value?.open && enabled.value) {
      active += 1000
      if (active >= 45 * 60 * 1000) {
        active = 0
        offer.value = true
      }
    }
  }, 1000)
  await recoverPending()
})
onUnmounted(() => {
  mounted = false
  cancelAnimationFrame(raf)
  clearInterval(check)
  void audio?.close()
  document.removeEventListener('visibilitychange', visibility)
  window.removeEventListener('focus', consume)
  void Promise.all(listeners).then((stops) => stops.forEach((stop) => stop()))
})
function applyConfig(value: unknown) {
  if (busy.value || recoveryPending.value || draft.locked) {
    message.value = '请先重试保存上一轮完整练习。'
    return false
  }
  return draft.change(() => {
    const parsed = exerciseConfigSchema.parse(value)
    reset()
    config.value = parsed
    page.value = parsed.defaultPage
    actionId.value = parsed.defaultAction
  })
}
defineExpose({ open, applyConfig })
</script>
<template>
  <aside v-if="offer" class="exercise-offer paper">
    <b>小满：坐了好一会儿，一起松一松？</b>
    <div>
      <button class="primary" @click="open(true)">随机动一动</button
      ><button class="secondary" @click="postpone()">稍后10分钟</button
      ><button class="secondary" @click="postpone(true)">跳过</button>
    </div>
  </aside>
  <dialog ref="dialog" class="exercise-panel" :data-layout="layout" @cancel.prevent="close">
    <header class="exercise-heading">
      <div>
        <small>小满的休息时间</small>
        <h2>节奏陪练</h2>
      </div>
      <button aria-label="关闭陪练" @click="close"><X /></button>
    </header>
    <p class="exercise-intro">不用点拍，也不需要摄像头。跟着提示舒服地动一动。</p>
    <nav class="exercise-tabs" aria-label="选择动作">
      <button
        v-for="a in config.actions"
        :key="a.id"
        :aria-pressed="actionId === a.id"
        :disabled="busy"
        @click="choose(a.id)"
      >
        <component :is="icons[a.icon]" />{{ a.name }}
      </button>
    </nav>
    <div class="exercise-body">
      <section class="exercise-stage" :data-renderer="selected.action.renderer">
        <div class="exercise-companion">
          <i
            :style="{
              backgroundImage: `url(${petImage})`,
              backgroundPositionX: (Math.floor((beat % 1) * 8) / 7) * 100 + '%',
              backgroundPositionY: phase === 'play' ? '40%' : status === 'completed' ? '100%' : '20%',
            }"
          ></i
          ><span
            >小满陪着你<br /><b>{{ poseName }}</b></span
          >
        </div>
        <div class="exercise-demo" role="img" :aria-label="poseName">
          <img
            v-if="!failedArt"
            :src="`/exercise/${selected.action.art}-${frame}.webp`"
            alt=""
            @error="failedArt = true"
          />
          <div v-else class="exercise-fallback">
            <component :is="icons[selected.action.icon]" /><strong>{{ poseName }}</strong>
            <p>{{ selected.action.instruction }}</p>
          </div>
          <span v-if="selected.action.renderer === 'feet'" class="exercise-sides"
            >左脚 · 脚跟不离地 · 右脚</span
          >
          <div
            v-if="selected.action.renderer === 'breath'"
            class="breath-ring"
            :style="{
              transform: `scale(${0.72 + 0.24 * (current.pose === 'inhale' ? poseSample.progress : 1 - poseSample.progress)})`,
            }"
          ></div>
        </div>
        <div
          class="exercise-tracks"
          :class="{ dual: selected.action.renderer === 'feet' }"
          aria-label="节奏提示，不需要点击"
        >
          <div
            v-for="lane in selected.action.renderer === 'feet' ? ['left', 'right'] : ['center']"
            :key="lane"
            class="exercise-lane"
          >
            <small>{{ lane === 'left' ? '左' : lane === 'right' ? '右' : '跟着呼吸' }}</small><i
              class="exercise-line"
            ></i
            ><b
              v-for="note in notes.filter((n) => n.lane === lane || n.lane === 'both')"
              :key="note.key"
              :style="{ left: note.x + '%' }"
              ><component :is="icons[selected.action.icon]"
            /></b>
          </div>
        </div>
        <div class="exercise-progress">
          <span :style="{ width: (100 * position) / total + '%' }"></span>
        </div>
        <p class="exercise-time">
          {{ Math.floor(position / 1000) }} / {{ Math.round(total / 1000) }} 秒 ·
          {{
            status === 'paused'
              ? '已暂停'
              : status === 'completed'
                ? '完成'
                : phase === 'prepare'
                  ? '准备'
                  : phase === 'finish'
                    ? '收尾'
                    : '跟练'
          }}
        </p>
      </section>
      <section class="exercise-controls">
        <h3>{{ selected.action.name }}</h3>
        <p>{{ selected.action.instruction }}</p>
        <p class="exercise-hint">{{ selected.action.hint }}<br />不舒服就停下，不必追求幅度。</p>
        <div class="exercise-buttons">
          <button v-if="status !== 'running'" class="primary" :disabled="busy" @click="start">
            <Play />{{ status === 'paused' ? '继续' : '开始这一轮' }}</button
          ><button v-else class="primary" @click="pause"><Pause />暂停</button
          ><button
            class="secondary"
            :disabled="busy"
            @click="
              choose(
                config.actions[
                  (config.actions.findIndex((a) => a.id === actionId) + 1) % config.actions.length
                ].id,
              )
            "
          >
            <Shuffle />换动作</button
          ><button class="secondary" :disabled="busy" @click="end">提前结束</button>
        </div>
        <button class="exercise-mute secondary" :aria-pressed="muted" @click="toggleBeat">
          <VolumeX v-if="muted" /><Volume2 v-else />{{ muted ? '节拍静音' : '节拍已开启' }}
        </button>
        <label
          >页面布局<select v-model="page">
            <option v-for="p in config.pages" :key="p.id" :value="p.id">{{ p.name }}</option>
          </select></label
        >
        <p class="exercise-today">
          今天已完整陪练 <strong>{{ today }}</strong> 次
        </p>
        <p role="status">{{ message }}</p>
        <button v-if="recoveryPending" :disabled="busy" class="primary" @click="recoverPending">
          重试核对旧记录
        </button>
        <button v-else-if="draft.pending" :disabled="busy" class="primary" @click="save">重试保存</button>
        <label class="exercise-setting"
          ><input
            type="checkbox"
            :checked="enabled"
            @change="preferences"
          />每45分钟活跃时间邀请动一动</label
        ><small>只在完整跟练并播放完收尾后记一次；不结算经验。</small>
      </section>
    </div>
  </dialog>
</template>
<style scoped>
.exercise-panel {
  width: min(880px, calc(100vw - 24px));
  max-width: none;
  max-height: calc(100dvh - 24px);
  padding: 24px;
  border: 2px solid var(--line);
  border-radius: 24px;
  background: var(--cream);
  color: #5c4936;
  box-shadow: var(--shadow);
  overflow: auto;
}
.exercise-panel::backdrop {
  background: #45594170;
  backdrop-filter: blur(5px);
}
.exercise-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  position: static;
}
.exercise-heading h2 {
  margin: 4px 0;
}
.exercise-heading button {
  width: 28px;
  height: 28px;
}
.exercise-intro {
  font-size: 14px;
  color: #88745b;
}
.exercise-tabs {
  position: static !important;
  left: auto !important;
  bottom: auto !important;
  transform: none !important;
  width: auto !important;
  display: flex;
  gap: 8px;
  margin: 18px 0;
  flex-wrap: wrap;
}
.exercise-tabs button {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 14px;
  border: 2px solid #e9ddbd;
  border-radius: 14px;
  background: #f5edcf;
  font-size: 14px;
}
.exercise-tabs button[aria-pressed='true'] {
  background: #dceacb;
  border-color: #80a964;
}
.exercise-tabs svg,
.exercise-buttons svg,
.exercise-mute svg {
  width: 18px;
  height: 18px;
}
.exercise-body {
  display: grid;
  grid-template-columns: minmax(0, 1.4fr) minmax(220px, 1fr);
  gap: 24px;
}
.exercise-stage {
  border: 2px solid #e9ddbd;
  border-radius: 18px;
  background: #f5f0d9;
  padding: 14px;
  min-width: 0;
}
.exercise-companion {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
}
.exercise-companion i {
  width: 84px;
  height: 84px;
  flex-shrink: 0;
  background-size: 800% 600%;
  image-rendering: pixelated;
}
.exercise-companion .moving {
  animation: companion-step 0.8s steps(8) infinite;
}
.exercise-demo {
  position: relative;
  height: 220px;
  display: grid;
  place-items: center;
}
.exercise-demo img {
  width: 100%;
  height: 220px;
  object-fit: contain;
  z-index: 1;
}
.exercise-sides {
  position: absolute;
  bottom: 4px;
  font-size: 12px;
}
.breath-ring {
  position: absolute;
  border: 3px dashed #9bb77d;
  border-radius: 50%;
  width: 180px;
  height: 180px;
  opacity: 0.6;
}
.exercise-fallback {
  text-align: center;
}
.exercise-fallback svg {
  width: 90px;
  height: 90px;
  margin: auto;
}
.exercise-tracks {
  margin-top: 12px;
  overflow: hidden;
  border-radius: 10px;
  background: #e7ddbd;
}
.exercise-lane {
  height: 42px;
  position: relative;
  border-bottom: 1px dashed #b8a782;
}
.exercise-lane small {
  position: absolute;
  left: 3px;
  top: 12px;
  font-size: 10px;
}
.exercise-line {
  position: absolute;
  left: 20%;
  top: 0;
  bottom: 0;
  width: 3px;
  background: #78a364;
}
.exercise-lane b {
  position: absolute;
  top: 5px;
  transform: translateX(-50%);
  width: 30px;
  height: 30px;
  padding: 5px;
  border-radius: 9px;
  background: #fffbea;
  box-shadow: 0 2px 0 #bfa373;
}
.exercise-progress {
  height: 7px;
  background: #daceab;
  border-radius: 8px;
  overflow: hidden;
  margin-top: 16px;
}
.exercise-progress span {
  display: block;
  height: 100%;
  background: #7ca65d;
}
.exercise-time {
  text-align: center;
  font-size: 12px;
  margin: 8px 0 0;
}
.exercise-controls h3 {
  margin: 10px 0;
}
.exercise-controls p {
  font-size: 14px;
  line-height: 1.7;
}
.exercise-hint {
  color: #877452;
}
.exercise-buttons {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
.exercise-buttons .primary {
  flex: 1 0 100%;
  white-space: nowrap;
}
.exercise-buttons .secondary {
  flex: 1;
}
.exercise-setting {
  display: flex !important;
  align-items: center;
  gap: 8px;
}
.exercise-setting input {
  width: auto !important;
  margin: 0;
}
.exercise-buttons button,
.exercise-mute {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  padding: 10px 14px !important;
}
.exercise-mute {
  margin: 12px 0;
}
.exercise-controls label {
  display: block;
  font-size: 13px;
  margin: 10px 0;
}
.exercise-controls select {
  padding: 6px;
  border: 1px solid #dccda9;
  border-radius: 7px;
  background: #fffbea;
  color: inherit;
  font: inherit;
  margin-left: 8px;
}
.exercise-today {
  background: #e7edda;
  padding: 10px;
  border-radius: 12px;
}
.exercise-controls small {
  font-size: 12px;
  color: #88745b;
  line-height: 1.7;
}
.exercise-offer {
  position: absolute;
  bottom: 80px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 15;
  padding: 16px;
  width: min(420px, 90vw);
}
.exercise-offer div {
  display: flex;
  gap: 6px;
  margin-top: 10px;
}
.exercise-offer button {
  padding: 8px 10px;
  font-size: 12px;
}
[data-layout='desk'] .exercise-controls {
  grid-column: 1;
  grid-row: 1;
}
[data-layout='desk'] .exercise-stage {
  grid-column: 2;
  grid-row: 1;
}
[data-layout='desk'] .exercise-body {
  grid-template-columns: minmax(220px, 1fr) minmax(0, 1.4fr);
}
@keyframes companion-step {
  to {
    background-position-x: 114.2857%;
  }
}
@media (max-width: 650px) {
  .exercise-panel {
    padding: 16px;
    border-radius: 18px;
  }
  .exercise-body,
  [data-layout='desk'] .exercise-body {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }
  .exercise-tabs {
    gap: 5px;
  }
  .exercise-tabs button {
    padding: 8px;
    font-size: 12px;
  }
  .exercise-demo,
  .exercise-demo img {
    height: 180px;
  }
  .exercise-companion i {
    width: 60px;
    height: 60px;
  }
  .exercise-controls h3 {
    margin-top: 0;
  }
  .exercise-controls p {
    margin: 8px 0;
  }
  .exercise-setting {
    display: flex !important;
    align-items: center;
  }
  .exercise-panel small {
    font-size: 11px;
  }
}
</style>
