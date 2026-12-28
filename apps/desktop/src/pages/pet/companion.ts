import { computed, ref } from 'vue'
import type { Reminder, SyncFeedback } from '@poke-life/contracts'
import { goal } from '@poke-life/game-core'

type Pose = 'type' | 'wave' | 'stretch' | 'rest' | 'drink' | 'yay'
export function greeting(hour: number) {
  if (hour < 6) return '夜深啦，早点休息哦'
  if (hour < 11) return '早呀，今天也一起加油！'
  if (hour < 14) return '午安，记得好好吃饭'
  if (hour < 18) return '下午好，一起伸个懒腰？'
  return '晚上好，今天辛苦啦'
}

// Keep the sprite loop in CSS. Only the end of a reaction wakes JavaScript.
export function createCompanion() {
  const pose = ref<Pose>('type')
  const reminder = ref<Reminder | null>(null)
  const message = ref('')
  const seconds = ref(0)
  const bubble = computed(() => (seconds.value ? '闭眼休息 · ' + seconds.value + ' 秒' : message.value))
  let alarm: ReturnType<typeof setTimeout> | undefined
  let idle: ReturnType<typeof setTimeout> | undefined
  let awake = false
  let taps = 0
  function reset() {
    clearTimeout(alarm)
    pose.value = 'type'
    reminder.value = null
    message.value = ''
    seconds.value = 0
  }
  function react(text: string, action: Pose = 'wave', ms = 2400) {
    if (!awake) return
    reset()
    message.value = text
    pose.value = action
    alarm = setTimeout(reset, ms)
  }
  function schedule() {
    idle = setTimeout(
      () => {
        if (pose.value === 'type') react('', 'stretch', 3500)
        schedule()
      },
      180000 + Math.random() * 120000,
    )
  }
  function visible(show: boolean) {
    awake = show
    clearTimeout(idle)
    reset()
    if (show) schedule()
  }
  function rest() {
    if (!awake) return
    if (seconds.value) {
      reset()
      return
    }
    reset()
    const end = Date.now() + 15000
    pose.value = 'rest'
    function tick() {
      seconds.value = Math.max(0, Math.ceil((end - Date.now()) / 1000))
      if (seconds.value) alarm = setTimeout(tick, 1000)
      else react('休息好啦，伸个懒腰！', 'stretch', 3200)
    }
    tick()
  }
  function tap(cups: number) {
    const replies = [
      greeting(new Date().getHours()),
      cups >= goal ? '今天的小花开啦！' : '今天已经喝了 ' + cups + ' 杯水',
      '嘿，给你击个掌！',
    ]
    react(replies[taps++ % replies.length])
  }
  function sip(cups: number) {
    react(cups === goal ? '八杯达成，小花开啦！' : '咕噜～ 第 ' + cups + ' 杯', 'drink')
    if (awake && cups === goal) {
      clearTimeout(alarm)
      alarm = setTimeout(() => react('八杯达成，小花开啦！', 'yay'), 1250)
    }
  }
  function prompt(kind: Reminder, cups: number) {
    if (!awake || pose.value !== 'type' || (kind === 'water' && cups >= goal)) return
    react(
      kind === 'water' ? '要不要喝口水？' : '一起歇一会儿吧？',
      kind === 'water' ? 'wave' : 'stretch',
      20000,
    )
    reminder.value = kind
  }
  function cancel(kind: Reminder) {
    if (reminder.value === kind) reset()
  }
  function celebrate() {
    if (reminder.value) return
    if (pose.value !== 'rest' && pose.value !== 'drink') react('完成一件事，真棒！', 'yay')
  }
  function respond(feedback: SyncFeedback) {
    if (!awake || reminder.value || pose.value === 'rest' || pose.value === 'drink') return
    if (feedback.level) react('人生升级 Lv.' + feedback.level, 'stretch', 3200)
    else if (feedback.completed) celebrate()
  }
  return {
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
  }
}
