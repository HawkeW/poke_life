<script setup lang="ts">
import { onUnmounted, ref } from 'vue'
import type { RestorePreview } from '@poke-life/contracts'
import { exportBackup, previewBackup, cancelBackup, restoreBackup } from '../../services/native'
import { useLife } from '../../stores/life'
const life = useLife(),
  busy = ref(false),
  message = ref(''),
  preview = ref<RestorePreview>()
const confirm = ref<HTMLDialogElement>()
async function create() {
  if (busy.value) return
  busy.value = true
  message.value = ''
  try {
    if (await exportBackup()) message.value = '备份已保存并复读校验，不包含设备令牌。请妥善保管个人记录。'
  } catch (e) {
    message.value = typeof e === 'string' ? e : e instanceof Error ? e.message : '备份未完成'
  } finally {
    busy.value = false
  }
}
async function choose() {
  if (busy.value) return
  busy.value = true
  message.value = ''
  try {
    preview.value = await previewBackup()
    if (preview.value) confirm.value?.showModal()
  } catch (e) {
    message.value = typeof e === 'string' ? e : e instanceof Error ? e.message : '无法读取备份'
  } finally {
    busy.value = false
  }
}
async function cancel() {
  if (busy.value) return
  confirm.value?.close()
  const selected = preview.value
  preview.value = undefined
  if (selected) await cancelBackup(selected.id)
}
async function restore() {
  if (busy.value || !preview.value) return
  busy.value = true
  message.value = ''
  try {
    const rollback = await restoreBackup(preview.value.id)
    preview.value = undefined
    confirm.value?.close()
    await life.init()
    message.value = '恢复完成，原本机存档已备份到 ' + rollback
  } catch (e) {
    message.value = typeof e === 'string' ? e : '恢复未完成'
  } finally {
    busy.value = false
  }
}
onUnmounted(() => {
  if (preview.value) void cancelBackup(preview.value.id)
})
</script>
<template>
  <details class="backup">
    <summary>备份与恢复</summary>
    <p>备份保留任务、流水、摆件和同步位置。恢复时保留本机音量与提醒设置，新设备需要重新登录。</p>
    <div class="buttons">
      <button class="secondary" :disabled="busy" @click="create">导出备份</button
      ><button class="secondary" :disabled="busy" @click="choose">选择备份恢复</button>
    </div>
    <p v-if="message" role="status">{{ message }}</p>
    <dialog ref="confirm" @cancel.prevent="cancel">
      <template v-if="preview">
        <h3>恢复 {{ preview.snapshot.name }} 的存档？</h3>
        <p>开始于 {{ preview.snapshot.started }} · {{ preview.snapshot.tasks.length }} 项任务</p>
        <p>将替换本机当前进度，并先自动备份。联网后服务端较新的记录会补回，服务端历史不会回退。</p>
        <div class="buttons">
          <button :disabled="busy" @click="cancel">取消</button
          ><button :disabled="busy" @click="restore">{{ busy ? '恢复中…' : '确认恢复' }}</button>
        </div>
      </template>
    </dialog>
  </details>
</template>
<style scoped>
.backup {
  font-size: 14px;
  margin: 12px 0;
  overflow-wrap: anywhere;
}
summary {
  font-weight: 600;
  cursor: pointer;
}
.buttons {
  display: flex;
  gap: 8px;
  flex-wrap: wrap;
}
dialog {
  max-width: min(420px, 90vw);
  border: 1px solid #b7b397;
  border-radius: 16px;
  padding: 20px;
}
</style>
