<script setup lang="ts">
import { computed, ref, onMounted, onUnmounted, shallowRef, reactive, watch } from 'vue'
import {
  X,
  Volume2,
  VolumeX,
  Footprints,
  Hand,
  Wind,
  Shuffle,
  Pause,
  Play,
  Square,
  History,
  ArrowLeft,
  ArrowUp,
  ArrowUpLeft,
  ArrowUpRight,
  CircleDot,
  Check,
  Settings,
} from 'lucide-vue-next'
import {
  ExerciseSession,
  exerciseConfig,
  exerciseChart,
  exercisePose,
  exerciseCues,
  exerciseUpcoming,
  exerciseHistory,
  dateKey,
} from '@poke-life/game-core'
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
import { ExerciseAudio } from './exerciseAudio'
import { exerciseReward } from '@poke-life/game-core'
import {
  exercisePlan,
  exerciseDurations,
  exerciseSpeeds,
  type ExerciseDuration,
  type ExerciseSpeed,
} from './exercisePlan'
import { exerciseAudioActive } from './useAudio'
const rhythmAudio = new ExerciseAudio()
function storedMute() {
  try {
    const stored = localStorage.getItem('poke-life/exercise-muted')
    return stored === null ? undefined : stored === 'true'
  } catch {
    return undefined
  }
}
const petImage = new URL('../pet/pet.webp', import.meta.url).href
const life = useLife(),
  dialog = ref<HTMLDialogElement>(),
  config = shallowRef<ExerciseConfig>(exerciseConfig),
  page = ref(config.value.defaultPage),
  actionId = ref(config.value.defaultAction),
  duration = ref<ExerciseDuration>(60),
  speed = ref<ExerciseSpeed>(1),
  session = shallowRef<ExerciseSession>(),
  position = ref(0),
  status = ref('preview'),
  muted = ref(storedMute() ?? false),
  historyOpen = ref(false),
  settingsOpen = ref(false),
  message = ref(''),
  busy = ref(false),
  recoveryPending = ref(false),
  enabled = ref(true),
  offer = ref(false),
  failedArt = ref(false)
let muteChosen = storedMute() !== undefined
watch(
  () => life.ready,
  (ready) => {
    if (ready && !muteChosen) {
      muted.value = !life.state.sound
      rhythmAudio.setMuted(muted.value)
    }
  },
  { immediate: true },
)
const selected = computed(() => {
    const base = exerciseChart(config.value, actionId.value)
    return { action: base.action, chart: exercisePlan(base.chart, duration.value, speed.value) }
  }),
  layout = computed(() => config.value.pages.find((p) => p.id === page.value)?.layout ?? 'stage')
const today = computed(() => life.state.tasks.filter((t) => t.exercise && t.done === life.day).length)
const history = computed(() => exerciseHistory(life.state.tasks))
const completionReward = computed(() =>
  exerciseReward(life.state.grants ?? [], session.value ? [session.value.record.session] : []),
)
function historyReward(day: string, action: string) {
  return exerciseReward(
    life.state.grants ?? [],
    life.state.tasks.flatMap((task) =>
      task.exercise?.day === day && task.exercise.action === action ? [task.exercise.session] : [],
    ),
  )
}
const todayDuration = computed(() => history.value.find((day) => day.day === life.day)?.duration ?? 0)
function durationLabel(ms: number) {
  const seconds = Math.round(ms / 1000)
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`
}
function showHistory() {
  pause()
  historyOpen.value = true
}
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
const poseName = computed(
  () => ({ feet: '抬脚', hands: '握拳', breath: '呼吸' })[selected.value.action.renderer],
)
const cues = computed(() => exerciseCues(selected.value.chart))
const lastCue = computed(() => [...cues.value].reverse().find((cue) => cue.at <= position.value))
const approaching = computed(() =>
  cues.value.find((cue) => cue.at > position.value && cue.at - position.value < 180),
)
const motion = computed(() => approaching.value ?? lastCue.value ?? cues.value[0])
const impact = computed(() =>
  phase.value === 'play' && lastCue.value ? Math.exp(-(position.value - lastCue.value.at) / 130) : 0,
)
const breathAmount = computed(() =>
  phase.value !== 'play'
    ? 0
    : current.value.pose === 'inhale'
      ? poseSample.value.progress
      : 1 - poseSample.value.progress,
)
const frame = computed(() => {
  if (phase.value !== 'play') return selected.value.action.renderer === 'hands' ? 5 : 0
  if (selected.value.action.renderer === 'breath') return Math.min(5, Math.floor(breathAmount.value * 6))
  const elapsed = position.value - motion.value.at
  if (selected.value.action.renderer === 'feet') {
    const height = elapsed < 0 ? 1 + elapsed / 180 : Math.max(0, 1 - elapsed / 450)
    return (
      (motion.value.lane === 'right' ? 6 : motion.value.lane === 'both' ? 12 : 0) + Math.round(height * 5)
    )
  }
  const amount = elapsed < 0 ? Math.max(0, 1 + elapsed / 180) : 1
  return Math.round((motion.value.pose === 'open' ? amount : 1 - amount) * 5)
})
const notes = computed(() => exerciseUpcoming(selected.value.chart, position.value))
const countdown = computed(() =>
  phase.value === 'prepare'
    ? Math.max(
        1,
        Math.ceil(
          (selected.value.chart.prepare * 1000 - position.value) / (60000 / selected.value.chart.bpm),
        ),
      )
    : Math.ceil((total.value - position.value) / 1000),
)
let raf = 0,
  last = 0,
  mounted = true,
  active = 0,
  check = 0
function toggleBeat() {
  muteChosen = true
  muted.value = !muted.value
  rhythmAudio.setMuted(muted.value)
  try {
    localStorage.setItem('poke-life/exercise-muted', String(muted.value))
  } catch {
    /* Keep the in-memory choice. */
  }
}
function reset() {
  if (draft.locked) return
  session.value?.end()
  rhythmAudio.stop()
  session.value = undefined
  position.value = 0
  status.value = 'preview'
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
  if (!canPlan(config.value, id, duration.value, speed.value)) return
  reset()
  actionId.value = id
  preload()
}
const optionsLocked = computed(
  () =>
    busy.value ||
    recoveryPending.value ||
    draft.locked ||
    status.value === 'running' ||
    status.value === 'paused',
)
function canPlan(value: ExerciseConfig, id: string, seconds: ExerciseDuration, rate: ExerciseSpeed) {
  try {
    exercisePlan(exerciseChart(value, id).chart, seconds, rate)
    return true
  } catch {
    message.value = '这个动作需要更长时长或更快节奏。'
    return false
  }
}
function selectDuration(value: ExerciseDuration) {
  if (optionsLocked.value) return
  if (!canPlan(config.value, actionId.value, value, speed.value)) return
  reset()
  duration.value = value
}
function selectSpeed(value: ExerciseSpeed) {
  if (optionsLocked.value) return
  if (!canPlan(config.value, actionId.value, duration.value, value)) return
  reset()
  speed.value = value
}
function preload() {
  void rhythmAudio.preload(selected.value.action).catch(() => {
    message.value = '音乐加载失败，请重试。'
  })
  for (let i = 0; i < (selected.value.action.renderer === 'feet' ? 18 : 6); i++) {
    const image = new Image()
    image.src = `/exercise/${selected.value.action.art}-${i}.webp`
  }
}
async function save() {
  if (busy.value || draft.busy) return
  // Only the first live completion may celebrate. Recovery and retries only refresh records.
  const live = !draft.pending && !recoveryPending.value
  const before = life.checkpoint()
  const cursor = before.grants?.at(-1)?.seq ?? 0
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
    if (live && session.value)
      life.feedback(
        before,
        (life.state.grants ?? []).filter(
          (g) => g.seq > cursor && g.source === 'exercise/' + session.value!.record.session,
        ),
        'exercise',
      )
    message.value = '已记录'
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
  busy.value = true
  draft.busy = true
  try {
    await rhythmAudio.unlock()
    offer.value = false
    active = 0
    void native.exerciseRest()
    if (!session.value || status.value === 'completed' || status.value === 'ended') {
      const record = {
        session: crypto.randomUUID(),
        day: dateKey(),
        action: actionId.value,
        label: selected.value.action.name,
        duration: Math.round(total.value),
      }
      origin = await native.beginExercise(record)
      session.value = new ExerciseSession(selected.value.chart, record)
      position.value = 0
    }
    if (document.hidden) {
      status.value = 'paused'
      return
    }
    rhythmAudio.setMuted(muted.value)
    const playing = await rhythmAudio.play(
      selected.value.chart,
      selected.value.action,
      session.value.elapsed,
    )
    if (!playing || document.hidden) {
      rhythmAudio.stop()
      status.value = 'paused'
      return
    }
    session.value.start()
    status.value = session.value.status
    message.value = ''
    last = performance.now()
  } catch {
    message.value = '启动失败，请重试。'
  } finally {
    busy.value = false
    draft.busy = false
  }
}

function pause() {
  if (session.value?.status === 'running') {
    session.value.advance(Math.max(0, rhythmAudio.elapsed - session.value.elapsed))
    position.value = session.value.elapsed
    if (session.value.completion()) {
      status.value = 'completed'
      rhythmAudio.stop()
      void save()
      return
    }
  }
  session.value?.pause()
  status.value = session.value?.status ?? 'preview'
  rhythmAudio.stop()
}
function end() {
  if (session.value?.status === 'completed') return
  session.value?.end()
  status.value = 'ended'
  message.value = ''
  rhythmAudio.stop()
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
  exerciseAudioActive.value = true
  preload()
  offer.value = false
  void native.exerciseRest()
}
function close() {
  if (busy.value) return
  if (status.value === 'running' || status.value === 'paused') end()
  dialog.value?.close()
  exerciseAudioActive.value = false
  rhythmAudio.stop()
}
function tick(now: number) {
  if (!mounted) return
  const delta = now - last
  last = now
  if (session.value?.status === 'running') {
    if (document.hidden || delta > 600 || !rhythmAudio.running) {
      pause()
      message.value = ''
    } else {
      session.value.advance(Math.max(0, rhythmAudio.elapsed - session.value.elapsed))
      position.value = session.value.elapsed
      status.value = session.value.status
      if (status.value === 'completed') {
        rhythmAudio.stop()
        void save()
      }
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
  rhythmAudio.close()
  exerciseAudioActive.value = false
  document.removeEventListener('visibilitychange', visibility)
  window.removeEventListener('focus', consume)
  void Promise.all(listeners).then((stops) => stops.forEach((stop) => stop()))
})
function applyConfig(value: unknown) {
  if (busy.value || recoveryPending.value || draft.locked) {
    message.value = '请先重试保存上一轮完整练习。'
    return false
  }
  const parsed = exerciseConfigSchema.parse(value)
  if (!canPlan(parsed, parsed.defaultAction, duration.value, speed.value)) return false
  return draft.change(() => {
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
    <Footprints /><button class="primary" @click="open(true)">动一动</button>
    <button class="secondary" @click="postpone()">稍后</button>
    <button class="secondary" @click="postpone(true)">跳过</button>
  </aside>
  <dialog
    ref="dialog"
    class="exercise-panel"
    :data-layout="layout"
    :data-status="status"
    @cancel.prevent="close"
  >
    <header class="exercise-heading">
      <h2>{{ status === 'running' ? '跟着节奏动起来' : historyOpen ? '运动记录' : '动一动' }}</h2>
      <div class="exercise-header-actions">
        <button v-if="historyOpen" aria-label="返回运动" @click="historyOpen = false"><ArrowLeft /></button>
        <button v-else aria-label="运动历史" :disabled="busy" @click="showHistory"><History /></button>
        <button aria-label="运动设置" :disabled="busy" @click="settingsOpen = !settingsOpen">
          <Settings />
        </button>
        <button aria-label="关闭陪练" @click="close"><X /></button>
      </div>
    </header>
    <section v-if="historyOpen" class="exercise-history">
      <div v-if="!history.length" class="history-empty"><Footprints /><b>0</b></div>
      <article v-for="day in history" :key="day.day">
        <h3>
          {{ day.day }} <span>{{ day.count }} 次 · {{ durationLabel(day.duration) }}</span>
        </h3>
        <div v-for="action in day.actions" :key="action.id" class="history-action">
          <component :is="icons[config.actions.find((a) => a.id === action.id)?.icon ?? 'feet']" />
          <b>{{ action.label }}</b><span>{{ action.count }} 次</span
          ><time>{{ durationLabel(action.duration) }}</time>
          <small class="history-reward"
            >人生 {{ historyReward(day.day, action.id).life }} · 健康
            {{ historyReward(day.day, action.id).health }}</small
          >
        </div>
      </article>
    </section>
    <template v-else>
      <button
        class="exercise-record-banner"
        aria-label="查看今日运动记录"
        :disabled="busy"
        @click="showHistory"
      >
        <Footprints /><span v-if="status !== 'running'">今日</span><strong>{{ today }}</strong
        ><span v-if="status !== 'running'">次</span>
        <time>{{ durationLabel(todayDuration) }}</time><History />
      </button>
      <nav class="exercise-tabs" aria-label="选择动作">
        <button
          v-for="a in config.actions"
          :key="a.id"
          :aria-label="a.name"
          :aria-pressed="actionId === a.id"
          :disabled="busy || recoveryPending || draft.locked"
          :data-kind="a.renderer"
          @click="choose(a.id)"
        >
          <component :is="icons[a.icon]" /><span>{{
            { feet: '抬脚', hands: '握拳', breath: '呼吸' }[a.renderer]
          }}</span
          ><Check v-if="actionId === a.id" class="exercise-selected" aria-hidden="true" />
        </button>
      </nav>
      <div class="exercise-options">
        <div role="group" aria-label="训练时长">
          <button
            v-for="value in exerciseDurations"
            :key="value"
            :aria-pressed="duration === value"
            :disabled="optionsLocked"
            @click="selectDuration(value)"
          >
            {{ value === 20 ? '20秒' : `${value / 60}分钟` }}
          </button>
        </div>
        <div role="group" aria-label="训练速度">
          <button
            v-for="value in exerciseSpeeds"
            :key="value"
            :aria-pressed="speed === value"
            :disabled="optionsLocked"
            @click="selectSpeed(value)"
          >
            {{ value }}×
          </button>
        </div>
      </div>
      <section
        class="exercise-stage"
        :data-renderer="selected.action.renderer"
        :data-lane="motion.lane"
        :data-elapsed="position"
        :data-impact="impact"
        :data-phase="phase"
        :data-bpm="selected.chart.bpm"
        :style="{ '--impact': impact, '--breath': breathAmount }"
      >
        <div class="exercise-companion" aria-label="小满陪练">
          <i
            :style="{
              backgroundImage: `url(${petImage})`,
              backgroundPositionX: (Math.floor((beat % 1) * 8) / 7) * 100 + '%',
              backgroundPositionY: status === 'completed' ? '100%' : phase === 'play' ? '40%' : '20%',
            }"
          ></i>
        </div>
        <h3 class="exercise-action-name">{{ poseName }}</h3>
        <div class="exercise-demo" role="img" :aria-label="poseName">
          <div class="exercise-aura"></div>
          <div class="exercise-impact-ring"></div>
          <img
            v-if="!failedArt"
            :src="`/exercise/${selected.action.art}-${frame}.webp`"
            alt=""
            @error="failedArt = true"
          />
          <component v-else :is="icons[selected.action.icon]" class="exercise-fallback" />
          <div
            v-if="selected.action.renderer === 'breath'"
            class="breath-ring"
            :style="{ transform: `scale(${0.75 + 0.3 * breathAmount})` }"
          ></div>
          <div class="exercise-sparks" aria-hidden="true">
            <i v-for="n in 6" :key="n" :style="{ '--n': n }"></i>
          </div>
          <div v-if="selected.action.renderer === 'feet'" class="exercise-feet-targets" aria-hidden="true">
            <span :class="{ lit: motion.lane === 'left' && impact > 0.12 }"><ArrowUpLeft /></span
            ><span :class="{ lit: motion.lane === 'right' && impact > 0.12 }"><ArrowUpRight /></span>
          </div>
        </div>
        <div
          class="exercise-tracks"
          :class="{ dual: selected.action.renderer === 'feet' }"
          aria-label="提前四拍的动作引导，无需点击"
        >
          <div
            v-for="lane in selected.action.renderer === 'feet' ? ['left', 'right'] : ['center']"
            :key="lane"
            class="exercise-lane"
            :data-lane="lane"
          >
            <i class="exercise-line"
              ><component
                :is="
                  selected.action.renderer === 'feet'
                    ? ArrowUp
                    : selected.action.renderer === 'hands'
                      ? Hand
                      : Wind
                "
            /></i>
            <b
              v-for="note in notes.filter((n) => n.lane === lane || n.lane === 'both')"
              :key="note.key"
              :data-pose="note.pose"
              :data-strong="note.strong"
              :style="{ left: note.x + '%' }"
            >
              <component
                :is="
                  note.pose === 'close'
                    ? CircleDot
                    : note.pose === 'open'
                      ? Hand
                      : note.pose === 'lift'
                        ? ArrowUp
                        : Wind
                "
              />
            </b>
          </div>
        </div>
        <div class="exercise-progress">
          <span :style="{ width: (100 * position) / total + '%' }"></span>
        </div>
        <div class="exercise-time" :aria-label="phase === 'prepare' ? '预拍倒数' : '剩余秒数'">
          <b>{{ status === 'completed' ? '✓' : status === 'paused' ? 'Ⅱ' : countdown }}</b><span
            v-if="phase !== 'prepare'"
            >{{
              phase === 'finish' && status === 'running' ? '收尾' : `/ ${Math.round(total / 1000)}`
            }}</span
          >
        </div>
      </section>
      <section v-if="status === 'completed'" class="exercise-completion" aria-live="polite">
        <Check />
        <div>
          <b>本次 {{ durationLabel(session?.completion()?.duration ?? total) }}</b
          ><span>{{ draft.pending || busy ? '待保存' : message === '已记录' ? '已记录' : '' }}</span>
          <span
            v-if="!draft.pending && !busy && message === '已记录'"
            class="exercise-reward"
            aria-label="本次运动经验"
            >人生 +{{ completionReward.life }} · 健康 +{{ completionReward.health }}</span
          >
        </div>
        <button class="secondary" aria-label="查看本次和今日记录" @click="showHistory">
          <History />{{ today }} 次 · {{ durationLabel(todayDuration) }}
        </button>
      </section>
      <footer class="exercise-buttons">
        <button
          v-if="status !== 'running'"
          class="primary exercise-play"
          :aria-label="status === 'paused' ? '继续' : '开始这一轮'"
          :disabled="busy || recoveryPending || draft.locked"
          @click="start"
        >
          <Play />
        </button>
        <button v-else class="primary exercise-play" aria-label="暂停" @click="pause"><Pause /></button>
        <button
          class="secondary"
          aria-label="换动作"
          :disabled="busy"
          @click="
            choose(
              config.actions[
                (config.actions.findIndex((a) => a.id === actionId) + 1) % config.actions.length
              ].id,
            )
          "
        >
          <Shuffle />
        </button>
        <button class="secondary" aria-label="提前结束" :disabled="busy" @click="end"><Square /></button>
        <button
          class="secondary exercise-mute"
          :aria-label="muted ? '开启音乐' : '静音音乐'"
          :aria-pressed="muted"
          @click="toggleBeat"
        >
          <VolumeX v-if="muted" /><Volume2 v-else />
        </button>
      </footer>
    </template>
    <section v-if="settingsOpen" class="exercise-settings">
      <label
        >布局<select v-model="page">
          <option v-for="p in config.pages" :key="p.id" :value="p.id">{{ p.name }}</option>
        </select></label
      >
      <label><input type="checkbox" :checked="enabled" @change="preferences" />45分钟提醒</label>
    </section>
    <p v-if="message && status !== 'running'" role="status" class="exercise-message">{{ message }}</p>
    <button v-if="recoveryPending" :disabled="busy" class="primary" @click="recoverPending">
      重试核对旧记录
    </button>
    <button v-else-if="draft.pending" :disabled="busy" class="primary" @click="save">重试保存</button>
  </dialog>
</template>
<style scoped>
.exercise-panel {
  width: min(760px, calc(100vw - 20px));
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
  background: #334d4570;
  backdrop-filter: blur(5px);
}
.exercise-heading {
  position: static;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.exercise-heading h2 {
  font-size: 21px;
  margin: 0;
}
.exercise-header-actions {
  display: flex;
  gap: 5px;
}
.exercise-panel button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  cursor: pointer;
}
.exercise-panel button:disabled {
  opacity: 0.5;
  cursor: wait;
}
.exercise-header-actions button {
  width: 40px;
  height: 40px;
  background: transparent;
  border: 0;
  border-radius: 12px;
}
.exercise-panel svg {
  width: 22px;
  height: 22px;
  flex-shrink: 0;
}
.exercise-panel button:focus-visible {
  outline: 3px solid #71a061;
  outline-offset: 3px;
}
.exercise-record-banner {
  width: 100%;
  padding: 12px 16px;
  margin: 16px 0 12px;
  border: 1px solid #cbdab6;
  border-radius: 14px;
  background: #e5edd7;
  color: #4f6941;
  font-size: 14px;
}
.exercise-record-banner strong {
  font-size: 27px;
  line-height: 1;
}
.exercise-record-banner time {
  margin-left: auto;
  font-variant-numeric: tabular-nums;
}
.exercise-record-banner > svg:last-child {
  width: 18px;
  opacity: 0.65;
}
.exercise-tabs {
  position: static !important;
  transform: none !important;
  display: flex;
  gap: 10px;
  margin: 0 0 12px;
  width: auto !important;
}
.exercise-tabs button {
  flex: 1 1 0;
  min-width: 0;
  justify-content: center;
  position: relative;
  border: 2px solid #e7dabc;
  background: #f4edda;
  padding: 10px 12px;
  border-radius: 14px;
  font-weight: 700;
}
.exercise-tabs .exercise-selected {
  width: 12px;
  height: 12px;
  position: absolute;
  right: 4px;
  top: 4px;
}
.exercise-options {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}
.exercise-options > div {
  display: flex;
  gap: 4px;
}
.exercise-options button {
  min-height: 36px;
  border: 1px solid #e7dabc;
  border-radius: 10px;
  padding: 6px 10px;
  font-size: 13px;
  background: #f4edda;
}
.exercise-options button[aria-pressed='true'] {
  background: #dfebce;
  border-color: #82a86b;
  box-shadow: inset 0 0 0 1px #82a86b;
  font-weight: 700;
}
.exercise-tabs button[aria-pressed='true'] {
  border-color: #82a86b;
  background: #dfebce;
}
.exercise-tabs button[data-kind='hands'][aria-pressed='true'] {
  border-color: #c49958;
  background: #f3dfb2;
}
.exercise-tabs button[data-kind='breath'][aria-pressed='true'] {
  border-color: #b99fa2;
  background: #f1dfe1;
}
.exercise-stage {
  --impact: 0;
  position: relative;
  overflow: hidden;
  border: 2px solid #e7ddbe;
  border-radius: 20px;
  background: #f4efd8;
  padding: 18px 24px 12px;
  isolation: isolate;
}
.exercise-action-name {
  text-align: center;
  font-size: 26px;
  line-height: 1;
  margin: 6px 0 0;
  letter-spacing: 0.15em;
}
.exercise-companion {
  position: absolute;
  right: 12px;
  top: 8px;
  z-index: 2;
}
.exercise-companion i {
  display: block;
  width: 70px;
  height: 70px;
  background-size: 800% 600%;
  image-rendering: pixelated;
}
.exercise-demo {
  position: relative;
  height: 260px;
  display: grid;
  place-items: center;
  --cue-color: #8eb467;
}
.exercise-demo img {
  width: min(100%, 400px);
  height: 260px;
  object-fit: contain;
  z-index: 2;
  transform: translateY(calc(var(--impact) * -3px))
    scale(calc(1 + var(--impact) * 0.055), calc(1 - var(--impact) * 0.08));
  filter: drop-shadow(0 calc(5px + var(--impact) * 5px) 4px #6b5a3433);
}
.exercise-aura {
  position: absolute;
  width: 230px;
  height: 200px;
  border-radius: 50%;
  background: radial-gradient(ellipse, #dfebcba0, transparent 70%);
  transform: scale(calc(1 + var(--impact) * 0.12));
  z-index: 0;
}
.exercise-stage[data-lane='right'] .exercise-demo {
  --cue-color: #dcaf63;
}
.exercise-stage[data-renderer='hands'] .exercise-demo {
  --cue-color: #d1a35d;
}
.exercise-stage[data-renderer='breath'] .exercise-demo {
  --cue-color: #bb8f9f;
}
.exercise-stage[data-renderer='breath'] .exercise-aura {
  background: radial-gradient(ellipse, #edc9d4, transparent 70%);
  opacity: calc(0.3 + var(--breath) * 0.7);
  transform: scale(calc(0.9 + var(--breath) * 0.3));
}
.exercise-impact-ring {
  position: absolute;
  width: 190px;
  height: 150px;
  border: 3px solid var(--cue-color);
  border-radius: 50%;
  opacity: calc(var(--impact) * 0.7);
  transform: scale(calc(1.45 - var(--impact) * 0.4));
  box-shadow:
    inset 0 0 0 3px #fff7,
    0 0 0 5px #fff4;
}
.exercise-stage[data-renderer='breath'] .exercise-impact-ring {
  opacity: calc(var(--impact) * 0.25);
}
.exercise-sparks {
  position: absolute;
  inset: 0;
  pointer-events: none;
}
.exercise-sparks i {
  position: absolute;
  left: 50%;
  top: 55%;
  width: 5px;
  height: 5px;
  background: var(--cue-color);
  border-radius: 2px;
  opacity: calc(var(--impact) * 0.8);
  transform: rotate(calc(var(--n) * 60deg)) translateX(calc(105px + (1 - var(--impact)) * 25px))
    rotate(45deg);
}
.exercise-stage[data-renderer='breath'] .exercise-sparks {
  display: none;
}
.exercise-feet-targets {
  position: absolute;
  bottom: 12px;
  display: flex;
  gap: 100px;
  z-index: 3;
}
.exercise-feet-targets span {
  display: grid;
  place-items: center;
  width: 42px;
  height: 20px;
  border-radius: 50%;
  border: 2px solid #aac487;
  color: #6c9054;
  background: #e8edcf;
}
.exercise-feet-targets span:last-child {
  border-color: #dfbd7d;
  color: #b3843e;
  background: #f2e3bd;
}
.exercise-feet-targets .lit {
  box-shadow: 0 0 0 4px #fff9;
  transform: scale(1.14);
}
.exercise-feet-targets svg {
  width: 18px;
  height: 18px;
}
.breath-ring {
  position: absolute;
  width: 190px;
  height: 190px;
  border: 3px solid #c3a3ad;
  border-radius: 50%;
  opacity: calc(0.25 + var(--breath) * 0.5);
  box-shadow:
    0 0 0 8px #f2dfe366,
    inset 0 0 0 7px #fff6;
}
.exercise-fallback {
  width: 100px !important;
  height: 100px !important;
}
.exercise-tracks {
  background: #e8dec1;
  border-radius: 14px;
  overflow: hidden;
  border: 1px solid #d7c69e;
}
.exercise-lane {
  height: 46px;
  position: relative;
  overflow: hidden;
  background: linear-gradient(90deg, #e4e9cb 20%, #f4e8ca 20.3%, #ece2c5 100%);
}
.exercise-lane + .exercise-lane {
  border-top: 1px dashed #c2b18c;
}
.exercise-lane[data-lane='right'] {
  background: linear-gradient(90deg, #ecd9b4 20%, #f5e8c8 20.3%, #ece2c5 100%);
}
.exercise-line {
  position: absolute;
  left: 20%;
  top: 0;
  bottom: 0;
  width: 4px;
  transform: translateX(-50%);
  background: #829c60;
  z-index: 1;
}
.exercise-line svg {
  position: absolute;
  left: -17px;
  top: 5px;
  border: 2px solid #718b56;
  background: #eff5dc;
  border-radius: 50%;
  width: 38px;
  height: 36px;
  padding: 7px;
  color: #65834a;
}
.exercise-lane[data-lane='right'] .exercise-line {
  background: #b78f50;
}
.exercise-lane[data-lane='right'] .exercise-line svg {
  border-color: #bf9c64;
  background: #fff0cb;
  color: #a47a38;
}
.exercise-lane b {
  position: absolute;
  top: 6px;
  transform: translateX(-50%);
  width: 34px;
  height: 34px;
  display: grid;
  place-items: center;
  border-radius: 9px;
  background: #f9ffed;
  border: 2px solid #8fa974;
  color: #60854b;
  box-shadow: 0 3px 0 #94a370;
}
.exercise-lane b[data-strong='true'] {
  border-width: 3px;
}
.exercise-lane[data-lane='right'] b,
.exercise-lane b[data-pose='close'] {
  background: #fff0cb;
  border-color: #c8a465;
  color: #9c743b;
  box-shadow: 0 3px 0 #ba985e;
}
.exercise-lane b[data-pose='open'] {
  border-radius: 50%;
  background: #f3f8e5;
}
.exercise-lane b[data-pose='exhale'] {
  background: #f1dfe8;
  border-color: #c39daf;
  color: #a7758e;
  border-radius: 50%;
}
.exercise-lane b[data-pose='inhale'] {
  border-radius: 50%;
}
.exercise-lane b svg {
  width: 19px;
  height: 19px;
}
.exercise-stage[data-renderer='breath'] .exercise-lane {
  height: 52px;
}
.exercise-progress {
  height: 5px;
  background: #daceac;
  border-radius: 6px;
  overflow: hidden;
  margin-top: 14px;
}
.exercise-progress span {
  display: block;
  height: 100%;
  background: #8caa6a;
}
.exercise-time {
  display: flex;
  align-items: baseline;
  justify-content: center;
  gap: 6px;
  font-variant-numeric: tabular-nums;
  margin: 6px 0 0;
}
.exercise-time b {
  font-size: 25px;
}
.exercise-time span {
  font-size: 12px;
  opacity: 0.6;
}
.exercise-buttons {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 18px 0 0;
}
.exercise-buttons button {
  width: 48px;
  height: 48px;
  border-radius: 16px;
  padding: 0 !important;
}
.exercise-buttons .exercise-play {
  width: 90px;
}
.exercise-buttons .exercise-play svg {
  width: 27px;
  height: 27px;
}
.exercise-completion {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 12px;
  padding: 14px;
  border: 2px solid #b6caa1;
  background: #e8efd8;
  border-radius: 15px;
}
.exercise-completion > svg {
  color: #6d9556;
  width: 30px;
  height: 30px;
}
.exercise-completion div {
  display: grid;
  gap: 4px;
}
.exercise-completion span {
  font-size: 12px;
}
.exercise-completion button {
  margin-left: auto;
  padding: 10px;
}
.exercise-settings {
  display: flex;
  gap: 20px;
  flex-wrap: wrap;
  padding: 16px 0 0;
  font-size: 13px;
}
.exercise-settings label {
  display: flex;
  align-items: center;
  gap: 6px;
}
.exercise-settings input {
  width: auto !important;
}
.exercise-settings select {
  background: #fff9e6;
  border: 1px solid #d4c398;
  padding: 7px;
  border-radius: 8px;
  color: inherit;
}
.exercise-message {
  font-size: 13px;
  margin: 12px 0 0;
  line-height: 1.5;
}
.exercise-history {
  padding: 14px 0;
  min-height: 250px;
  max-height: 60dvh;
  overflow: auto;
}
.exercise-history article {
  border: 1px solid #ddcfaa;
  border-radius: 15px;
  padding: 16px;
  margin-bottom: 12px;
  background: #f6efd9;
}
.exercise-history h3 {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  font-size: 15px;
  margin: 0 0 16px;
}
.exercise-history h3 span {
  color: #72865c;
  font-size: 13px;
}
.history-action {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 10px 0;
  border-top: 1px dashed #ddcfaa;
  font-size: 14px;
}
.history-action b {
  flex: 1;
}
.history-action time {
  font-variant-numeric: tabular-nums;
}
.history-action {
  flex-wrap: wrap;
}
.history-reward {
  flex-basis: 100%;
  padding-left: 34px;
  color: #7d8464;
}
.history-empty {
  display: grid;
  place-items: center;
  height: 220px;
  color: #93a178;
}
.history-empty svg {
  width: 60px;
  height: 60px;
}
.history-empty b {
  font-size: 42px;
}
.exercise-offer {
  position: absolute;
  bottom: 80px;
  left: 50%;
  transform: translateX(-50%);
  z-index: 15;
  padding: 16px;
  width: min(420px, 90vw);
  display: flex;
  gap: 8px;
  align-items: center;
}
.exercise-offer > svg {
  width: 24px;
}
.exercise-offer button {
  padding: 9px 12px;
}
[data-layout='desk'] .exercise-stage {
  padding-top: 36px;
}
[data-layout='desk'] .exercise-companion {
  left: 12px;
  right: auto;
}
[data-layout='desk'] .exercise-action-name {
  text-align: right;
}
@media (max-width: 600px) {
  .exercise-panel {
    padding: 16px;
    max-height: calc(100dvh - 12px);
    border-radius: 20px;
  }
  .exercise-heading h2 {
    font-size: 18px;
  }
  .exercise-header-actions button {
    width: 36px;
    height: 38px;
  }
  .exercise-record-banner {
    margin: 12px 0;
    padding: 10px 12px;
  }
  .exercise-stage {
    padding: 14px 12px 8px;
  }
  .exercise-demo,
  .exercise-demo img {
    height: 220px;
  }
  .exercise-companion i {
    width: 56px;
    height: 56px;
  }
  .exercise-action-name {
    font-size: 23px;
  }
  .exercise-tabs {
    gap: 7px;
  }
  .exercise-tabs button {
    padding: 10px 8px;
  }
  .exercise-feet-targets {
    gap: 80px;
  }
  .exercise-completion {
    gap: 8px;
    padding: 10px;
  }
  .exercise-completion b {
    font-size: 13px;
  }
  .exercise-completion button {
    font-size: 12px;
    padding: 8px;
  }
  .exercise-history article {
    padding: 12px;
  }
  .history-action {
    gap: 8px;
    font-size: 12px;
  }
  .exercise-history h3 {
    font-size: 13px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .exercise-sparks {
    display: none;
  }
  .exercise-demo img {
    transform: none;
  }
  .exercise-impact-ring {
    transform: none;
  }
  .exercise-feet-targets .lit {
    transform: none;
  }
}
</style>
