<script setup lang="ts">
import { computed, ref } from 'vue'
import { FileUp, Plus, X } from 'lucide-vue-next'
import { attributes, templateSchema, type Task, type Template } from '@poke-life/contracts'
import { describeXP, presets, taskXP } from '@poke-life/game-core'
import { useLife } from '../../stores/life'
const life = useLife()
const { task } = defineProps<{ task?: Task }>()
const emit = defineEmits<{ close: []; added: [] }>()
const draft = ref<Template>({ ...presets[0], title: task?.title ?? '', attributes: {}, skills: [] })
const library = computed(() => [...presets, ...(life.library.templates ?? [])])
const error = ref(''),
  remember = ref(false),
  advanced = ref(false)
const file = ref<HTMLInputElement>()
const preview = computed(() => {
  const t = draft.value
  const rows = ['人生 +' + t.life]
  for (const a of attributes) if (t.attributes[a]) rows.push(a + ' +' + t.attributes[a])
  for (const skill of t.skills) if (skill.name.trim()) rows.push(skill.name + ' +' + skill.xp)
  return rows.join(' · ')
})
function select(e: Event) {
  const el = e.target as HTMLSelectElement
  const i = el.selectedIndex - 1
  if (i < 0) return
  draft.value = templateSchema.parse(library.value[i])
  if (i === 0) draft.value.title = ''
  error.value = ''
  el.selectedIndex = 0
  advanced.value = i > 0
}
function parse(input: unknown) {
  const result = templateSchema.safeParse(input)
  if (!result.success) {
    const issue = result.error.issues[0]
    error.value = '请检查任务配置 ' + issue.path.join('.') + ' · ' + issue.message
    return
  }
  error.value = ''
  return result.data
}
async function readFile() {
  const input = file.value!
  const f = input.files?.[0]
  input.value = ''
  if (!f) return
  if (f.size > 65536) {
    error.value = '文件超过 64 KB'
    return
  }
  try {
    const t = parse(JSON.parse((await f.text()).replace(/^\uFEFF/, '')))
    if (!t) return
    draft.value = t
    advanced.value = true
    remember.value = true
  } catch {
    error.value = '无法读取 JSON，请检查文件格式'
  }
}
function save() {
  if (!draft.value.title.trim()) return
  if (task) {
    life.rename(task, draft.value.title)
  } else {
    const input = parse(draft.value)
    if (!input) {
      advanced.value = true
      return
    }
    life.create(input, remember.value)
    emit('added')
  }
  emit('close')
}
</script>
<template>
  <form @submit.prevent="save">
    <div v-if="!task" class="line">
      <select aria-label="选择模板" @change="select">
        <option value="">从模板开始</option>
        <option v-for="(t, i) in library" :key="i" :value="i">{{ t.title }}</option>
      </select>
      <button type="button" class="link" @click="file?.click()"><FileUp />导入 JSON</button>
      <input ref="file" type="file" hidden accept=".json,application/json" @change="readFile" />
    </div>
    <input
      v-model="draft.title"
      aria-label="待办内容"
      maxlength="48"
      required
      autofocus
      placeholder="想做点什么？"
    />
    <template v-if="!task">
      <div class="line">
        <select v-model="draft.repeat" aria-label="重复">
          <option value="once">临时任务</option>
          <option value="daily">每天重复</option>
        </select>
        <select
          v-model="draft.mode"
          aria-label="记录方式"
          @change="draft.target = draft.mode === 'check' ? 1 : draft.mode === 'count' ? 3 : 20"
        >
          <option value="check">一次完成</option>
          <option value="count">累计次数</option>
          <option value="minutes">累计分钟</option>
        </select>
        <input
          v-if="draft.mode !== 'check'"
          v-model.number="draft.target"
          aria-label="目标"
          type="number"
          min="1"
          max="10000"
          required
        />
      </div>
      <button class="reward" type="button" :aria-expanded="advanced" @click="advanced = !advanced">
        <b>达标奖励 · {{ advanced ? '收起' : '调整' }}</b
        ><br />{{ preview }}
      </button>
      <div v-if="advanced" class="details">
        <div class="numbers">
          <label
            >人生<input v-model.number="draft.life" required type="number" min="0" max="100000"
          /></label>
          <label v-for="a in attributes" :key="a"
            >{{ a
            }}<input
              :value="draft.attributes[a]"
              placeholder="0"
              type="number"
              min="0"
              max="100000"
              @input="draft.attributes[a] = Number(($event.target as HTMLInputElement).value)"
          /></label>
        </div>
        <div v-for="(skill, i) in draft.skills" :key="i" class="line">
          <input
            v-model="skill.name"
            required
            list="skills"
            maxlength="32"
            placeholder="技能名称"
            aria-label="关联技能"
          />
          <input
            v-model.number="skill.xp"
            required
            type="number"
            min="1"
            max="100000"
            aria-label="技能经验"
          />
          <button type="button" aria-label="移除技能" @click="draft.skills.splice(i, 1)"><X /></button>
        </div>
        <datalist id="skills">
          <option v-for="s in life.library.skills" :key="s.id" :value="s.name" />
        </datalist>
        <button
          v-if="draft.skills.length < 12"
          class="link"
          type="button"
          @click="draft.skills.push({ name: '', xp: 15 })"
        >
          <Plus />关联技能
        </button>
      </div>
    </template>
    <p v-else class="reward">
      {{ describeXP(task.plan?.xp ?? { life: taskXP }, life.library.skills)
      }}<br v-if="task.plan?.series" />{{
        task.plan?.series ? '删除会停止每天重复，已获得的经验保留。' : ''
      }}
    </p>
    <p v-if="error" role="alert">{{ error }}</p>
    <div class="row">
      <button
        v-if="task"
        id="delete"
        class="secondary danger"
        type="button"
        @click="
          life.remove(task)
          emit('close')
        "
      >
        删除
      </button>
      <label v-else><input v-model="remember" type="checkbox" />存为模板（覆盖同名）</label>
      <button class="primary">{{ task ? '保存' : '添加任务' }}</button>
    </div>
  </form>
</template>
<style scoped>
.line {
  display: flex;
  gap: 8px;
  align-items: center;
  margin: 10px 0;
}
.line input,
.line select {
  min-width: 0;
  flex: 1;
  font: inherit;
  font-size: 14px;
  padding: 9px;
  border: 2px solid var(--line);
  border-radius: 12px;
  color: inherit;
  background: white;
}
.line button {
  flex-shrink: 0;
}
.reward {
  display: block;
  width: 100%;
  background: #e6efdb;
  color: #44634b;
  border-radius: 14px;
  text-align: left;
  padding: 10px 14px;
  font-size: 14px;
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.numbers {
  margin-top: 12px;
  display: grid;
  grid-template-columns: repeat(4, 1fr);
  gap: 6px;
}
.numbers input {
  padding: 7px;
  margin-top: 3px;
}
label {
  font-size: 13px;
}
input[type='checkbox'] {
  width: auto;
  accent-color: var(--green);
}
[role='alert'] {
  color: #a84b34;
  overflow-wrap: anywhere;
}
</style>
