<script setup lang="ts">
import { ref } from 'vue'
import { scheduleReminder } from '../../services/native'
const pending = ref(false)
const result = ref('')
async function remind(minutes: 0 | 45 | 60) {
  pending.value = true
  try {
    await scheduleReminder(minutes)
    result.value = minutes ? '已安排一次提醒，系统省电时可能延后。' : '已取消提醒。'
  } catch (e) {
    result.value = e instanceof Error ? e.message : '无法设置提醒，请检查系统通知权限。'
  } finally {
    pending.value = false
  }
}
</script>
<template>
  <section class="reminder">
    <b>下次提醒</b>
    <p>选择一项，替换上一次安排。</p>
    <div>
      <button type="button" class="secondary" :disabled="pending" @click="remind(45)">45 分钟后小憩</button>
      <button type="button" class="secondary" :disabled="pending" @click="remind(60)">1 小时后喝水</button>
      <button type="button" class="link" :disabled="pending" @click="remind(0)">取消提醒</button>
    </div>
    <p v-if="result" role="status">{{ result }}</p>
  </section>
</template>
<style scoped>
.reminder {
  padding: 14px 0 0;
  font-size: 14px;
}
.reminder p {
  margin: 4px 0 8px;
}
.reminder div {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 6px;
}
.reminder button {
  font-size: 13px;
  padding: 10px 4px;
}
.reminder .link {
  grid-column: 1/-1;
  margin: 0;
}
</style>
