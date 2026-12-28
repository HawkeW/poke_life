<script setup lang="ts">
import { ref, nextTick } from 'vue'
import { Plus, ClipboardCheck, ChevronUp, GlassWater, Check, Pencil } from 'lucide-vue-next'
import { goal } from '@poke-life/game-core'
import type { Task } from '@poke-life/contracts'
import { useLife } from '../../stores/life'
const life = useLife(),
  folded = ref(false)
const emit = defineEmits<{ edit: [task?: Task]; drink: []; done: [] }>()
function toggle(task: Task) {
  life.toggle(task)
  if (task.done) emit('done')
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
        <ClipboardCheck />今日任务<ChevronUp />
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
          <button role="checkbox" :aria-checked="!!task.done" @click="toggle(task)">
            <span class="check"><Check v-if="task.done" /></span
            ><span class="taskname">{{ task.title }}</span>
          </button>
          <button aria-label="编辑任务" @click="emit('edit', task)"><Pencil /></button>
        </div>
      </div>
      <button id="new" class="link" @click="emit('edit')"><Plus />添加待办</button>
    </div>
  </section>
</template>
