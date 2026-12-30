<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { describeXP } from '@poke-life/game-core'
import { useLife } from '../../stores/life'
import { localTime } from './todayGrowth'
import {
  growthDays,
  growthWeek,
  emptyGrowthDay,
  monthDays,
  shiftDay,
  shiftMonth,
  hasGrowth,
  durationLabel,
} from './growthCalendar'

defineEmits<{ back: [] }>()
const life = useLife()
const selected = ref(life.day)
const month = ref(life.day.slice(0, 7) + '-01')
const weekdays = ['一', '二', '三', '四', '五', '六', '日']
const days = computed(() => growthDays(life.state))
const cells = computed(() => monthDays(month.value))
const detail = computed(() => days.value.get(selected.value) ?? emptyGrowthDay(selected.value))
const week = computed(() => growthWeek(days.value, selected.value))
const signed = (value: number) => (value >= 0 ? '+' : '') + value
function select(day: string) {
  selected.value = day
  month.value = day.slice(0, 7) + '-01'
}
watch(
  () => life.day,
  (day, previous) => {
    if (selected.value === previous) select(day)
  },
)
</script>
<template>
  <section class="calendar" aria-label="成长月历">
    <div class="calendar-heading">
      <button class="link" @click="$emit('back')">返回今日</button>
      <strong>成长月历</strong>
      <button class="link" @click="select(life.day)">今天</button>
    </div>
    <nav class="calendar-heading" aria-label="选择月份">
      <button aria-label="上个月" @click="month = shiftMonth(month, -1)">‹</button>
      <strong>{{ month.slice(0, 4) }} 年 {{ Number(month.slice(5, 7)) }} 月</strong>
      <button aria-label="下个月" @click="month = shiftMonth(month, 1)">›</button>
    </nav>
    <div class="month-grid" aria-label="月历日期">
      <span v-for="name in weekdays" :key="name" class="weekday">{{ name }}</span>
      <button
        v-for="day in cells"
        :key="day"
        :class="{ outside: day.slice(0, 7) !== month.slice(0, 7), recorded: hasGrowth(days.get(day)) }"
        :aria-label="day + (hasGrowth(days.get(day)) ? ' 有记录' : ' 无记录')"
        :aria-pressed="selected === day"
        :aria-current="day === life.day ? 'date' : undefined"
        @click="select(day)"
      >
        {{ Number(day.slice(8)) }}<span aria-hidden="true">{{ hasGrowth(days.get(day)) ? '◆' : '·' }}</span>
      </button>
    </div>
    <p class="hint">◆ 有记录 · 空白日期仅表示没有可用记录</p>
    <section class="day-detail" aria-label="当日足迹" aria-live="polite">
      <h3>{{ selected }} · 足迹</h3>
      <p class="summary">
        完成 {{ detail.completed }} 项 · 喝水 {{ detail.cups }} 杯<br />运动 {{ detail.exercise.count }} 次
        · {{ durationLabel(detail.exercise.duration) }}<br />实得人生经验
        {{ detail.xpKnown ? signed(detail.xp) : '未记录' }}
      </p>
      <p v-if="!hasGrowth(detail)">这天暂无记录。</p>
      <article v-for="entry in detail.footprint" :key="entry.id">
        <time>{{ localTime(entry.at) }}</time><strong>{{ entry.label }}</strong>
        <small>{{ describeXP(entry.xp, life.library.skills) || '经验 +0' }}</small>
      </article>
      <p v-if="detail.cups" class="hint">喝水按净杯数汇总，未保存的逐杯时间不补写。</p>
      <p v-if="hasGrowth(detail) && !detail.footprint.length" class="hint">没有可用的逐笔经验记录。</p>
    </section>
    <section class="week-report" aria-label="成长周报" aria-live="polite">
      <div class="calendar-heading">
        <button aria-label="上一周" @click="select(shiftDay(selected, -7))">‹</button>
        <h3>成长周报</h3>
        <button aria-label="下一周" @click="select(shiftDay(selected, 7))">›</button>
      </div>
      <p class="week-range">
        {{ week.rows[0].day }} — {{ week.rows[6].day }}<br /><small>周一至周日 · 已有记录</small>
      </p>
      <div class="week-summary">
        <span
          >完成任务<b>{{ week.completed }} 项</b></span
        >
        <span
          >喝水<b>{{ week.cups }} 杯</b></span
        >
        <span
          >运动<b>{{ week.count }} 次 · {{ durationLabel(week.duration) }}</b></span
        >
        <span
          >实得人生经验<b>{{ signed(week.xp) }}</b
          ><small v-if="week.partialXP">部分日期未记录经验</small></span
        >
      </div>
      <p v-if="!week.rows.some(hasGrowth)">这周暂无记录。</p>
      <table>
        <caption>
          每日汇总
        </caption>
        <thead>
          <tr>
            <th scope="col">日期</th>
            <th scope="col">任务</th>
            <th scope="col">喝水</th>
            <th scope="col">运动</th>
            <th scope="col">经验</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, index) in week.rows" :key="row.day">
            <th scope="row">
              <button class="link" :aria-label="'查看 ' + row.day" @click="select(row.day)">
                {{ row.day.slice(5) }}<small>周{{ weekdays[index] }}</small>
              </button>
            </th>
            <td>{{ row.completed }}</td>
            <td>{{ row.cups }}</td>
            <td>{{ row.exercise.count }}</td>
            <td>{{ row.xpKnown ? signed(row.xp) : '—' }}</td>
          </tr>
        </tbody>
      </table>
      <p class="hint">只汇总现有记录；撤销与同步更正计入原生流水归属日。旧迁移经验不计入实得。</p>
    </section>
  </section>
</template>
<style scoped>
.calendar {
  font-family: ui-monospace, 'Microsoft YaHei', monospace;
  color: #456745;
}
.calendar-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 8px 0 12px;
}
.calendar-heading button {
  min-width: 36px;
  min-height: 36px;
  width: auto;
  flex-shrink: 0;
}
.calendar-heading strong {
  white-space: nowrap;
}
.month-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 4px;
}
.weekday {
  text-align: center;
  padding: 6px 0;
  font-size: 12px;
}
.month-grid button {
  min-width: 0;
  padding: 7px 0 4px;
  min-height: 44px;
  border: 1px solid #c9c6a2;
  border-radius: 0;
  background: #faf4df;
  color: #647252;
}
.month-grid button span {
  display: block;
  font-size: 9px;
  height: 12px;
}
.month-grid .outside {
  opacity: 0.55;
}
.month-grid .recorded {
  background: #e0efd9;
}
.month-grid [aria-current='date'] {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.month-grid [aria-pressed='true'] {
  outline: 2px solid #456745;
  outline-offset: -2px;
  opacity: 1;
}
.day-detail,
.week-report {
  margin: 18px 0;
  padding: 12px;
  border: 2px solid #b4bf8e;
  box-shadow: 3px 3px 0 #d6d4b5;
  background: #faf4df;
}
h3 {
  margin: 0;
  font-size: 15px;
}
p {
  font-size: 12px;
  line-height: 1.8;
}
.hint,
small {
  color: #806b4a;
  font-size: 11px;
}
.summary {
  background: #e0efd9;
  padding: 8px;
}
article {
  display: grid;
  grid-template-columns: 76px minmax(0, 1fr);
  gap: 5px 8px;
  padding: 10px 0;
  border-top: 1px dashed #c9bb94;
  font-size: 12px;
  overflow-wrap: anywhere;
}
article small {
  grid-column: 2;
}
article time {
  font-size: 11px;
}
.week-range {
  text-align: center;
}
.week-summary {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 12px;
  font-size: 12px;
  padding: 10px;
  background: #e0efd9;
}
.week-summary span {
  display: grid;
  gap: 5px;
  overflow-wrap: anywhere;
}
table {
  width: 100%;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 11px;
  margin-top: 12px;
}
caption {
  text-align: left;
  margin-bottom: 6px;
}
th,
td {
  text-align: center;
  padding: 6px 0;
  border-bottom: 1px dashed #c9bb94;
  overflow-wrap: anywhere;
}
th:first-child {
  width: 26%;
}
th button {
  padding: 4px 0;
  font-size: 11px;
  min-height: 40px;
}
th small {
  display: block;
}
button:focus-visible {
  outline: 2px solid #456745;
  outline-offset: 2px;
}
</style>
