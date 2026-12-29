<script setup lang="ts">
import { ref, watch, onUnmounted, nextTick } from 'vue'
import {
  Star,
  Sparkles,
  BriefcaseBusiness,
  Heart,
  BookOpen,
  Palette,
  MessageCircle,
  House,
} from 'lucide-vue-next'
import { describeXP } from '@poke-life/game-core'
import { useLife } from '../../stores/life'
import type { RewardFeedback } from '../../stores/rewardFeedback'
import { reducedFeedback } from './feedbackPreferences'
import { useAudio } from './useAudio'
const life = useLife(),
  pop = useAudio(false)
const layer = ref<HTMLElement>(),
  active = ref<RewardFeedback>()
const icons: Record<string, typeof Star> = {
  工作: BriefcaseBusiness,
  健康: Heart,
  学识: BookOpen,
  创造: Palette,
  社交: MessageCircle,
  生活: House,
}
let timer = 0
const emit = defineEmits<{ finished: [id: number] }>()
let currentId = 0
function close() {
  emit('finished', currentId)
  active.value = undefined
  layer.value?.hidePopover()
  window.clearTimeout(timer)
}
watch(
  () => life.reward,
  async (value) => {
    if (!value) return
    currentId = value.id
    const old = active.value
    const xp = { ...(old?.xp ?? {}) }
    for (const [key, amount] of Object.entries(value.xp)) xp[key] = (xp[key] ?? 0) + amount
    active.value = {
      ...value,
      xp,
      from: old?.from ?? value.from,
      upgrades: [...(old?.upgrades ?? []), ...value.upgrades],
    }
    // Original short synthesized effects: water bubble, exercise tap, task sparkle.
    pop(
      value.kind === 'water' ? 470 : value.kind === 'exercise' ? 220 : 780,
      value.kind === 'exercise' ? 'triangle' : value.kind === 'task' ? 'sine' : 'sine',
    )
    window.clearTimeout(timer)
    await nextTick()
    if (currentId !== value.id || !active.value) return
    layer.value?.showPopover()
    timer = window.setTimeout(
      () => {
        if (currentId === value.id) close()
      },
      active.value.to > active.value.from ? 2000 : 1000,
    )
  },
)
onUnmounted(close)
</script>
<template>
  <div ref="layer" popover="manual" class="reward-feedback" :class="{ reduced: reducedFeedback }">
    <div v-if="active" class="reward-card" role="status" aria-live="polite">
      <i class="companion" aria-hidden="true"></i>
      <div class="particles" aria-hidden="true"><i v-for="i in 12" :key="i" :style="{ '--i': i }"></i></div>
      <strong
        ><Star />{{
          active.to > active.from ? `人生升级 Lv.${active.from} → Lv.${active.to}` : '小满为你庆祝！'
        }}</strong
      >
      <p>{{ describeXP(active.xp, life.library.skills) }}</p>
      <span v-for="(item, i) in active.upgrades" :key="i" class="upgrade"
        ><component :is="icons[item.key] ?? Sparkles" />{{ item.name }} Lv.{{ item.from }} →
        {{ item.to }}</span
      >
      <button v-if="active.to > active.from" aria-label="跳过升级庆祝" @click="close">跳过</button>
    </div>
  </div>
</template>
<style scoped>
.reward-feedback {
  position: fixed;
  inset: auto 12px 190px;
  margin: auto;
  max-width: 430px;
  width: calc(100% - 24px);
  border: 0;
  padding: 15px;
  overflow: visible;
  background: transparent;
  color: #506844;
  pointer-events: none;
}
.reward-card {
  position: relative;
  border: 2px solid #b6cb8f;
  border-radius: 18px;
  background: #fff8e9f5;
  padding: 15px 18px;
  box-shadow: 0 5px 0 #94795545;
  text-align: center;
  animation: reward-rise 1s ease-out;
}
.companion {
  display: block;
  width: 76px;
  height: 76px;
  margin: -12px auto 0;
  background: url('../pet/pet.webp') 0 100% / 800% 600% no-repeat;
  animation: companion-yay 0.8s steps(8) infinite;
}
@keyframes companion-yay {
  to {
    background-position-x: 114.285714%;
  }
}
strong,
.upgrade {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
}
svg {
  width: 22px;
  height: 22px;
  color: #b88b32;
}
p {
  margin: 8px 0;
  font-size: 14px;
  overflow-wrap: anywhere;
}
.upgrade {
  margin: 4px;
  font-size: 13px;
}
.upgrade svg {
  color: #a46b46;
  width: 26px;
  height: 26px;
}
button {
  pointer-events: auto;
  border: 1px solid #b6cb8f;
  border-radius: 8px;
  padding: 6px 12px;
  background: #f0efd9;
  color: inherit;
}
.particles {
  position: absolute;
  inset: 0;
}
.particles i {
  position: absolute;
  left: calc(var(--i) * 8%);
  top: 50%;
  width: 6px;
  height: 6px;
  background: #d6ad59;
  border-radius: 2px;
  animation: reward-spark 1s ease-out both;
  transform: rotate(calc(var(--i) * 33deg));
}
@keyframes reward-rise {
  from {
    transform: translateY(12px);
    opacity: 0;
  }
  20%,
  to {
    transform: none;
    opacity: 1;
  }
}
@keyframes reward-spark {
  from {
    opacity: 1;
  }
  to {
    translate: 0 calc(-30px - var(--i) * 4px);
    opacity: 0;
  }
}
.reduced .reward-card {
  animation: none;
}
.reduced .particles {
  display: none;
}
.reduced .companion {
  animation: none;
  background-position-x: 42.857143%;
}
@media (prefers-reduced-motion: reduce) {
  .reward-card,
  .companion {
    animation: none;
  }
  .particles {
    display: none;
  }
}
</style>
