<script setup lang="ts">
import { computed, ref } from 'vue'
import {
  Star,
  BriefcaseBusiness,
  Heart,
  BookOpen,
  Palette,
  MessageCircle,
  House,
  Plus,
} from 'lucide-vue-next'
import { attributes, type Attribute } from '@poke-life/contracts'
import { knownSkills, findSkill, progress, register, describeXP } from '@poke-life/game-core'
import { todayGrowth, localTime } from './todayGrowth'
import { useLife } from '../../stores/life'
import GrowthCalendar from './GrowthCalendar.vue'
const calendar = ref(false)
const life = useLife()
const today = computed(() => todayGrowth(life.state, life.day))
const signed = (value: number) => (value >= 0 ? '+' : '') + value
const icons = [BriefcaseBusiness, Heart, BookOpen, Palette, MessageCircle, House]
const fields = computed(() =>
  attributes.map((name, i) => ({
    name,
    icon: icons[i],
    ...progress('attribute', life.stats.totals.get(name) ?? 0),
  })),
)
const skills = computed(() => knownSkills(life.library.skills, life.stats.totals))
const filter = ref<Attribute>()
const visible = computed(() => skills.value.filter((s) => !filter.value || s.fields.includes(filter.value)))
const adding = ref(false),
  name = ref(''),
  initial = ref(1),
  links = ref<Attribute[]>([])
const duplicate = computed(() => findSkill(skills.value, name.value))
function submit() {
  if (!name.value.trim() || duplicate.value || !Number.isInteger(initial.value)) return
  register(life.library.skills, name.value, links.value, initial.value)
  life.save()
  filter.value = undefined
  adding.value = false
  name.value = ''
  initial.value = 1
  links.value = []
}
</script>
<template>
  <GrowthCalendar v-if="calendar" @back="calendar = false" />
  <section v-else class="growth">
    <div class="today-heading">
      <strong>今日成长</strong><time :datetime="life.day">{{ life.day }}</time>
      <button class="link" @click="calendar = true">月历与周报</button>
    </div>
    <div class="life">
      <strong><Star />人生 Lv.{{ life.stats.level }}</strong>
      <span>今日净经验 {{ signed(life.stats.todayXP) }}</span>
      <progress aria-label="人生升级进度" :value="life.stats.current" :max="life.stats.needed"></progress>
      <small>累计 {{ life.stats.xp }} 经验</small>
      <small>{{ life.stats.current }} / {{ life.stats.needed }}</small>
    </div>
    <div class="today-summary" aria-label="今日活动统计">
      <span
        >任务
        <b>{{ life.tasks.filter((t) => t.done === life.day).length }} / {{ life.tasks.length }}</b></span
      >
      <span
        >喝水 <b>{{ life.stats.cups }} 杯</b></span
      >
      <span
        >运动
        <b
          >{{ today.exercise.count }} 次 · {{ Math.floor(today.exercise.duration / 60000) }}分{{
            Math.round(today.exercise.duration / 1000) % 60
          }}秒</b
        ></span
      >
    </div>
    <div class="fields">
      <button
        v-for="f in fields"
        :key="f.name"
        :aria-pressed="filter === f.name"
        @click="filter = filter === f.name ? undefined : f.name"
      >
        <strong><component :is="f.icon" />{{ f.name }}</strong
        ><b>Lv.{{ f.level }} · {{ signed(today.fields[f.name] ?? 0) }}</b>
        <progress :aria-label="f.name + '升级进度'" :value="f.current" :max="f.needed"></progress>
        <small>{{ f.current }} / {{ f.needed }}</small>
      </button>
    </div>
    <section class="footprints" aria-label="今日足迹">
      <h3>今日足迹 <small>实得经验 · 最新在前</small></h3>
      <p v-if="!today.footprint.length">今天的故事还没开始。记下一件小事吧。</p>
      <article v-for="entry in today.footprint" :key="entry.id">
        <time>{{ localTime(entry.at) }}</time><strong>{{ entry.label }}</strong>
        <small>{{ describeXP(entry.xp, life.library.skills) || '经验 +0' }}</small>
      </article>
      <p v-if="life.stats.cups > 8">
        另有 {{ life.stats.cups - 8 }} 杯已记录 · 实得经验 +0（原记录未保存逐杯时间）
      </p>
    </section>
    <div class="row">
      <button @click="filter = undefined">{{ filter ?? '全部' }}技能 · {{ visible.length }}</button>
      <button class="link" @click="adding = !adding">
        <Plus v-if="!adding" />{{ adding ? '取消' : '登记技能' }}
      </button>
    </div>
    <form v-if="adding" @submit.prevent="submit">
      <div class="row">
        <input v-model="name" maxlength="32" placeholder="技能名称" aria-label="技能名称" required />
        <label
          >初始等级<input
            v-model.number="initial"
            aria-label="初始等级"
            type="number"
            min="1"
            max="9999"
            required
        /></label>
      </div>
      <p>关联领域可多选，初始等级不计入今日经验。</p>
      <label v-for="field in attributes" :key="field"
        ><input v-model="links" type="checkbox" :value="field" />{{ field }}</label
      >
      <div class="row">
        <small>{{ duplicate ? '此技能已登记' : '' }}</small><button
          class="primary"
          :disabled="!!duplicate || !name.trim()"
        >
          登记
        </button>
      </div>
    </form>
    <p v-if="!visible.length && !adding">完成关联任务时会发现新技能。你也可以先登记已经掌握的技能。</p>
    <div v-for="s in visible" :key="s.id" class="skill">
      <strong>{{ s.name }} · Lv.{{ s.level }}</strong
      ><small>{{ s.current }} / {{ s.needed }}</small>
      <progress :value="s.current" :max="s.needed"></progress>
      <small>初始 Lv.{{ s.initial ?? 1 }} · 累计 +{{ s.xp }}</small>
      <small>{{ s.fields.join(' · ') }}</small>
    </div>
  </section>
</template>
<style scoped>
.growth {
  font-family: ui-monospace, 'Microsoft YaHei', monospace;
}
.today-heading,
.today-summary {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 10px;
  margin: 8px 0 14px;
}
.today-heading {
  color: #456745;
}
.today-heading time {
  font-size: 13px;
}
.today-heading .link {
  width: auto;
  margin: 0;
  padding: 0;
}
.today-summary {
  padding: 12px;
  border: 2px solid #b4bf8e;
  box-shadow: 3px 3px 0 #d6d4b5;
  background: #f5f0d9;
  font-size: 12px;
}
.today-summary span {
  display: grid;
  gap: 5px;
}
.footprints {
  margin: 20px 0;
  padding: 12px;
  border: 2px solid #b4bf8e;
  background: #faf4df;
  box-shadow: 4px 4px 0 #d6d4b5;
}
.footprints h3 {
  margin: 0 0 12px;
  font-size: 15px;
}
.footprints article {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr);
  gap: 5px 8px;
  padding: 10px 0;
  border-top: 1px dashed #c9bb94;
  font-size: 13px;
}
.footprints article small {
  grid-column: 2;
  overflow-wrap: anywhere;
}
.footprints time {
  font-size: 11px;
  color: #887657;
}
.footprints p {
  font-size: 12px;
  line-height: 1.7;
}
.life,
.fields button,
.skill {
  display: grid;
  grid-template-columns: 1fr auto;
  align-items: center;
  gap: 6px;
  text-align: left;
  font-size: 14px;
}
.life,
.fields button,
form {
  border-radius: 2px;
  padding: 12px 14px;
  background: #f5efd9;
}
.life {
  background: #e0efd9;
  color: #3e6946;
}
.fields {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 8px;
  margin-top: 10px;
}
.fields button {
  grid-template-columns: 1fr;
}
.fields button strong {
  white-space: nowrap;
}
.fields button b {
  font-size: 12px;
}
strong {
  display: flex;
  align-items: center;
  gap: 7px;
  overflow-wrap: anywhere;
}
svg {
  width: 17px;
  height: 17px;
  color: #66976d;
}
.fields button:nth-child(2n) svg {
  color: #ca7c59;
}
.fields button[aria-pressed='true'] {
  outline: 2px solid var(--green);
}
progress {
  grid-column: 1/-1;
  width: 100%;
  height: 7px;
  appearance: none;
  border: 0;
}
progress::-webkit-progress-bar {
  background: #e4dac0;
  border-radius: 8px;
}
progress::-webkit-progress-value {
  background: #7cb581;
  border-radius: 8px;
}
small {
  color: #806b4a;
  font-size: 12px;
}
form .row:first-child {
  margin: 0;
}
label {
  font-size: 13px;
  white-space: nowrap;
}
input[type='checkbox'] {
  width: auto;
  accent-color: var(--green);
}
.skill {
  padding: 10px 0;
  border-bottom: 1px dashed var(--line);
}
</style>
