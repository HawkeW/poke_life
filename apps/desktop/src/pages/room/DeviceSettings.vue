<script setup lang="ts">
import { onMounted, ref } from 'vue'
import type { Devices } from '@poke-life/contracts'
import { syncDevices, syncInvite, syncRevoke } from '../../services/native'
const account = ref<Devices>(),
  busy = ref(false),
  message = ref(''),
  invitation = ref(''),
  expires = ref(0),
  selected = ref('')
const confirm = ref<HTMLDialogElement>()
async function refresh() {
  try {
    account.value = await syncDevices()
  } catch (e) {
    message.value = typeof e === 'string' ? e : '无法读取设备列表'
  }
}
onMounted(refresh)
async function invite() {
  if (busy.value) return
  busy.value = true
  message.value = ''
  try {
    const result = await syncInvite()
    invitation.value = result.code
    expires.value = result.expires
  } catch (e) {
    message.value = typeof e === 'string' ? e : '无法创建邀请'
  } finally {
    busy.value = false
  }
}
function askRevoke(id: string) {
  selected.value = id
  confirm.value?.showModal()
}
async function revoke() {
  if (busy.value || !selected.value) return
  busy.value = true
  message.value = ''
  try {
    await syncRevoke(selected.value)
    confirm.value?.close()
    selected.value = ''
    await refresh()
    message.value = '已撤销该设备后续访问权限'
  } catch (e) {
    message.value = typeof e === 'string' ? e : '撤销未完成'
  } finally {
    busy.value = false
  }
}
</script>
<template>
  <details class="devices">
    <summary>设备与玩家邀请</summary>
    <button class="secondary" :disabled="busy" @click="refresh">刷新设备列表</button>
    <ul v-if="account" aria-label="已授权设备">
      <li v-for="device in account.devices" :key="device.id">
        <span
          >{{ device.current ? '本机' : '设备' }} · {{ device.id.slice(0, 8)
          }}<small>{{
            device.created ? new Date(device.created * 1000).toLocaleString() : '旧设备'
          }}</small></span
        >
        <button v-if="!device.current" class="link" :disabled="busy" @click="askRevoke(device.id)">
          撤销
        </button>
      </li>
    </ul>
    <template v-if="account?.admin">
      <p>邀请另一位玩家创建独立账号，双方存档互不共享。</p>
      <button class="secondary" :disabled="busy" @click="invite">生成玩家邀请码</button>
      <p v-if="invitation">
        24 小时内可使用一次，再次生成替换上次邀请。有效至 {{ new Date(expires * 1000).toLocaleString()
        }}<code>{{ invitation }}</code>
      </p>
    </template>
    <p v-if="message" role="status">{{ message }}</p>
    <dialog ref="confirm" class="confirm-device">
      <h3>撤销设备 {{ selected.slice(0, 8) }}？</h3>
      <p>这台设备将无法继续访问同步服务，已保存的本机记录仍保留。其他设备继续使用。</p>
      <button :disabled="busy" @click="confirm?.close()">取消</button>
      <button :disabled="busy" @click="revoke">确认撤销</button>
    </dialog>
  </details>
</template>
<style scoped>
.devices {
  margin-top: 12px;
}
summary {
  cursor: pointer;
  font-weight: 600;
}
ul {
  list-style: none;
  padding: 0;
}
li {
  display: flex;
  justify-content: space-between;
  gap: 12px;
  margin: 10px 0;
}
small {
  display: block;
  color: #756c59;
}
code {
  display: block;
  overflow-wrap: anywhere;
  user-select: all;
  margin: 8px 0;
}
.confirm-device {
  max-width: min(400px, 90vw);
  border: 1px solid #b7b397;
  border-radius: 16px;
  padding: 20px;
}
.confirm-device button {
  margin-right: 8px;
}
</style>
