<script setup lang="ts">
import { ref, computed, nextTick } from 'vue'
import TaskForm from './TaskForm.vue'
import AppearanceSettings from './AppearanceSettings.vue'
import PackSettings from './PackSettings.vue'
import { android } from '../../services/native'
import SyncSettings from './SyncSettings.vue'
import BackupSettings from './BackupSettings.vue'
import ExerciseReminderSetting from './ExerciseReminderSetting.vue'
import MobileReminder from './MobileReminder.vue'
import Growth from './Growth.vue'
import { reducedFeedback, saveFeedbackPreference } from './feedbackPreferences'
import { describeXP } from '@poke-life/game-core'
import { X } from 'lucide-vue-next'
import type { Task } from '@poke-life/contracts'
import { useLife } from '../../stores/life'

const life = useLife(),
  emit = defineEmits<{ added: [] }>()
const dialog = ref<HTMLDialogElement>(),
  input = ref<HTMLInputElement>()
const editing = ref<Task>(),
  draft = ref('')
const titles = {
  task: '新任务',
  settings: '小屋设置',
  journal: '日常记录',
  growth: '成长',
  graphics: '小屋暂时无法显示',
}
const revision = ref(0)
const page = ref<keyof typeof titles>('task')
const title = computed(() =>
  page.value === 'growth'
    ? life.state.name + ' 的成长'
    : page.value === 'task' && editing.value
      ? '编辑任务'
      : titles[page.value],
)
const days = computed(() => {
  const keys = new Set([life.day, ...Object.keys(life.state.days)])
  const entries = new Map<string, NonNullable<typeof life.state.grants>>()
  for (const grant of life.state.grants ?? []) {
    keys.add(grant.day)
    if (!entries.has(grant.day)) entries.set(grant.day, [])
    entries.get(grant.day)!.push(grant)
  }
  const completed = new Map<string, Task[]>()
  for (const task of life.state.tasks) {
    if (!task.done || task.deleted) continue
    keys.add(task.done)
    const group = completed.get(task.done) ?? []
    group.push(task)
    completed.set(task.done, group)
  }
  return [...keys]
    .sort()
    .reverse()
    .map((key) => ({
      key,
      entries: entries.get(key)?.reverse() ?? [],
      cups: life.state.days[key]?.cups ?? 0,
      tasks: completed.get(key) ?? [],
    }))
})
async function open(which: keyof typeof titles, task?: Task) {
  life.tick()
  revision.value++
  page.value = which
  editing.value = task
  draft.value = which === 'settings' ? life.state.name : (task?.title ?? '')
  await nextTick()
  dialog.value?.showModal()
  if (!android) input.value?.focus()
}
defineExpose({ open })
function submit() {
  if (!draft.value.trim()) return
  life.state.name = draft.value.trim()
  life.save()
  dialog.value?.close()
}
function outside(e: MouseEvent) {
  const box = dialog.value!.getBoundingClientRect()
  if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom)
    dialog.value?.close()
}
</script>
<template>
  <dialog
    id="modal"
    :class="{ wide: page === 'growth' || page === 'journal' || page === 'task' }"
    ref="dialog"
    @click.self="outside"
  >
    <div class="modal-head">
      <strong id="title">{{ title }}</strong><button id="close" aria-label="关闭" @click="dialog?.close()">
        <X />
      </button>
    </div>
    <div id="body">
      <TaskForm
        v-if="page === 'task'"
        :key="revision"
        :task="editing"
        @close="dialog?.close()"
        @added="emit('added')"
      />
      <template v-else-if="page === 'settings'">
        <AppearanceSettings :key="revision" />
        <PackSettings />
        <form @submit.prevent="submit">
          角色昵称
          <p><input ref="input" v-model="draft" aria-label="角色昵称" maxlength="8" required /></p>
          <div class="row"><button class="primary">保存</button></div>
        </form>
        <label class="row" for="music"
          >背景音乐<input
            id="music"
            v-model.number="life.state.musicVolume"
            type="range"
            min="0"
            max="100"
            @change="life.save"
          /><output id="volume" for="music">{{ life.state.musicVolume }}%</output></label
        >
        <SyncSettings />
        <label class="row"
          ><span>减弱奖励动态</span
          ><input v-model="reducedFeedback" type="checkbox" @change="saveFeedbackPreference"
        /></label>
        <BackupSettings />
        <ExerciseReminderSetting />
        <MobileReminder v-if="android" />
        <p>
          {{
            android ? '单指旋转，双指缩放。' : '拖动转动视角，滚轮缩放。'
          }}点绿色的门出门，在小星球上点草地或小路散步，点红顶小屋回办公室。
        </p>
        <p>进度先保存在本机，已连接时联网同步。点击时钟查看每日记录。</p>
      </template>
      <template v-else-if="page === 'growth'">
        <Growth />
        <button id="history" class="link" @click="open('journal')">查看日常记录</button>
      </template>
      <template v-else-if="page === 'journal'">
        <section v-for="day in days" :key="day.key">
          <div class="row">
            {{ day.key === life.day ? '今天' : day.key
            }}<span>{{ day.cups }} 杯水 · {{ day.tasks.length }} 件完成</span>
          </div>
          <p v-for="task in day.tasks" :key="task.id">✓ {{ task.title }}</p>
          <details v-if="day.entries.length" :open="day.key === life.day">
            <summary>经验明细 · {{ day.entries.length }} 笔</summary>
            <p v-for="entry in day.entries" :key="entry.event" class="entry">
              {{ entry.rule === 'v0.2' ? '旧存档' : entry.at.slice(11, 16) }}　{{
                entry.reverses ? '撤销 · ' : ''
              }}{{ entry.label }} <small>{{ describeXP(entry.xp, life.library.skills) }}</small>
            </p>
          </details>
          <button v-if="day.key === life.day && day.cups" class="link" @click="life.undoDrink(day.key)">
            撤销今天的一杯
          </button>
        </section>
      </template>
      <p v-else>请开启 WebGL 2 硬件加速。喝水和待办仍然可以使用。</p>
    </div>
  </dialog>
</template>
