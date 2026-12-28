<script setup lang="ts">
import { ref, nextTick, watch } from 'vue'
import { Plus, ClipboardCheck, ChevronUp, GlassWater, Check, Pencil } from 'lucide-vue-next'
import { goal, taskXP, describeXP } from '@poke-life/game-core'
import type { Task } from '@poke-life/contracts'
import { useLife } from '../../stores/life'
const life = useLife(),
  folded = ref(matchMedia('(max-width: 719px), (max-height: 610px)').matches)
const emit = defineEmits<{ edit: [task?: Task]; drink: []; done: [xp: number] }>()
const logging = ref<Task>()
const minutes = ref(1)
watch(
  () => [life.day, logging.value?.deleted],
  ([, deleted], [previousDay]) => {
    if (deleted || life.day !== previousDay) logging.value = undefined
  },
)
function toggle(task: Task) {
  if (task.plan?.mode === 'minutes') {
    logging.value = task
    minutes.value = task.done ? -task.plan.value : task.plan.target - task.plan.value
    return
  }
  life.toggle(task)
  if (task.done) emit('done', task.plan?.xp.life ?? taskXP)
}
function log() {
  const t = logging.value
  if (!t?.plan || !Number.isInteger(minutes.value)) return
  const wasDone = t.done
  life.toggle(t, minutes.value)
  if (t.done && !wasDone) emit('done', t.plan.xp.life)
  logging.value = undefined
}
const list = ref<HTMLElement>()
defineExpose({
  async reveal() {
    folded.value = false
    await nextTick()
    Array.from(list.value?.querySelectorAll('.task:not(.done)') ?? [])
      .at(-1)
      ?.scrollIntoView({ block: 'nearest' })
  },
})
</script>
<template>
  <section id="quests" class="paper quests">
    <div class="heading">
      <button id="fold" :aria-expanded="!folded" @click="folded = !folded">
        <ClipboardCheck />今日任务<small v-if="folded" class="summary"
          >{{ life.stats.cups }} / {{ goal }} 杯 · {{ life.tasks.filter((t) => !t.done).length }} 项</small
        ><ChevronUp />
      </button>
      <button id="add" aria-label="添加任务" @click="emit('edit')"><Plus /></button>
    </div>
    <div id="contents" :hidden="folded">
      <button id="water" aria-label="喝水打卡" @click="emit('drink')">
        <span
          ><GlassWater />每天八杯水 <b id="count">{{ life.stats.cups }} / {{ goal }}</b></span
        >
        <span id="drops"
          ><svg v-for="i in goal" :key="i" viewBox="0 0 20 24" :class="{ full: i <= life.stats.cups }">
            <path d="M10 1C10 5 2 11 2 15a8 8 0 0 0 16 0C18 11 11 5 10 1Z" />
            <path
              stroke="white"
              stroke-linecap="round"
              stroke-width="2"
              fill="none"
              d="M6 15q0 3 3 3"
            /></svg
        ></span>
      </button>
      <div id="tasks" ref="list">
        <div v-for="task in life.tasks" :key="task.id" class="task" :class="{ done: task.done }">
          <button
            :title="describeXP(task.plan?.xp ?? { life: taskXP }, life.library.skills)"
            role="checkbox"
            :aria-checked="!!task.done"
            @click="toggle(task)"
          >
            <span class="check"><Check v-if="task.done" /></span
            ><span class="taskname"
              ><span>{{ task.title }}</span
              ><small v-if="task.plan">
                {{ task.plan.series ? '每日' : '支线' }} ·
                {{
                  task.plan.mode === 'check'
                    ? ''
                    : task.plan.value +
                      '/' +
                      task.plan.target +
                      (task.plan.mode === 'minutes' ? ' 分钟' : ' 次') +
                      ' · '
                }}人生 +{{ task.plan.xp.life }}
              </small></span
            >
          </button>
          <button
            v-if="task.plan?.mode === 'count' && task.plan.value"
            aria-label="减一次"
            @click="life.toggle(task, -1)"
          >
            −
          </button>
          <button aria-label="编辑任务" @click="emit('edit', task)"><Pencil /></button>
        </div>
      </div>
      <form v-if="logging?.plan" class="log" @submit.prevent="log">
        <label
          >{{ logging.title }} · 增减分钟
          <input
            v-model.number="minutes"
            type="number"
            required
            :min="-logging.plan.value"
            :max="logging.plan.target - logging.plan.value"
        /></label>
        <button type="button" @click="logging = undefined">取消</button><button>记录</button>
      </form>
      <button id="new" class="link" @click="emit('edit')"><Plus />添加待办</button>
    </div>
  </section>
</template>
<style scoped>
.summary {
  color: #437481;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.taskname small {
  display: block;
  color: #8c785b;
  font-size: 11px;
  margin-top: 3px;
}
.log {
  font-size: 13px;
  display: flex;
  align-items: end;
  gap: 10px;
  padding: 5px;
}
.log input {
  padding: 6px;
}
.log button {
  flex-shrink: 0;
  color: var(--green);
  padding: 6px 0;
}
</style>
