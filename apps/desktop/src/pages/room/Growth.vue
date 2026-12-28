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
import { knownSkills, findSkill, progress, register } from '@poke-life/game-core'
import { useLife } from '../../stores/life'
const life = useLife()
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
  <section class="growth">
    <div class="life">
      <strong><Star />人生 Lv.{{ life.stats.level }}</strong>
      <span>今日 {{ life.stats.todayXP >= 0 ? '+' : '' }}{{ life.stats.todayXP }}</span>
      <progress :value="life.stats.current" :max="life.stats.needed"></progress>
      <small>累计 {{ life.stats.xp }} 经验</small>
      <small>{{ life.stats.current }} / {{ life.stats.needed }}</small>
    </div>
    <div class="fields">
      <button
        v-for="f in fields"
        :key="f.name"
        :aria-pressed="filter === f.name"
        @click="filter = filter === f.name ? undefined : f.name"
      >
        <strong><component :is="f.icon" />{{ f.name }}</strong
        ><b>Lv.{{ f.level }}</b>
        <progress :value="f.current" :max="f.needed"></progress>
        <small>{{ f.current }} / {{ f.needed }}</small>
      </button>
    </div>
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
  border-radius: 16px;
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
