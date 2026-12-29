<script setup lang="ts">
import { ref, onMounted, onUnmounted } from 'vue'
import { exercisePreferences, onExercisePreferences } from '../../services/native'
const enabled = ref(true),
  error = ref('')
const subscription = onExercisePreferences((value) => (enabled.value = value))
onUnmounted(() => {
  void subscription.then((stop) => stop())
})
onMounted(() => {
  void exercisePreferences()
    .then((value) => (enabled.value = value))
    .catch(() => (error.value = '提醒设置读取失败'))
})
async function change() {
  try {
    enabled.value = await exercisePreferences(!enabled.value)
    error.value = ''
  } catch {
    error.value = '提醒设置保存失败，请重试'
  }
}
</script>
<template>
  <section>
    <label class="movement-setting"
      ><input type="checkbox" :checked="enabled" @change="change" />每45分钟活跃时间邀请动一动</label
    >
    <p>与小憩共用提醒，可稍后或跳过，不补发错过的邀请。</p>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>
<style scoped>
.movement-setting {
  display: flex;
  gap: 8px;
  align-items: center;
}
.movement-setting input {
  width: auto;
}
p {
  font-size: 12px;
  color: #88745b;
  line-height: 1.6;
}
</style>
