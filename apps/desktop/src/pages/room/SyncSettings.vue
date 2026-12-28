<script setup lang="ts">
import { onMounted, onUnmounted, ref } from 'vue'
import { Cloud, CloudOff } from 'lucide-vue-next'
import type { SyncStatus } from '@poke-life/contracts'
import { syncStatus, syncLogin, syncCode, syncLogout, syncNow } from '../../services/native'

const status = ref<SyncStatus>()
const server = ref(''),
  name = ref(''),
  password = ref(''),
  code = ref(''),
  issued = ref('')
const pairing = ref(false),
  busy = ref(false),
  message = ref('')
let timer: number, expiry: number
function switchMode() {
  pairing.value = !pairing.value
  password.value = ''
  code.value = ''
  message.value = ''
}
async function refresh() {
  try {
    const s = await syncStatus()
    if (s.server) {
      server.value = s.server
      name.value = s.username
    }
    status.value = s
    if (!s.connected) issued.value = ''
  } catch {
    message.value = '无法读取同步设置'
  }
}
onMounted(() => {
  void refresh()
  timer = window.setInterval(refresh, 3000)
})
onUnmounted(() => {
  window.clearInterval(timer)
  window.clearTimeout(expiry)
})
async function perform(action: 'login' | 'logout' | 'code' | 'retry') {
  if (busy.value) return
  busy.value = true
  message.value = ''
  try {
    if (action === 'login') {
      await syncLogin(
        server.value.trim(),
        pairing.value ? '' : name.value.trim(),
        pairing.value ? '' : password.value,
        pairing.value ? code.value.trim().toLowerCase() : '',
      )
      code.value = ''
    } else if (action === 'logout') {
      await syncLogout()
    } else if (action === 'retry') {
      await syncNow()
      message.value = '已请求同步'
    } else {
      issued.value = await syncCode()
      window.clearTimeout(expiry)
      expiry = window.setTimeout(() => {
        issued.value = ''
      }, 120000)
    }
    await refresh()
  } catch (e) {
    message.value = typeof e === 'string' ? e : '操作未完成，请稍后重试'
  } finally {
    password.value = ''
    busy.value = false
  }
}
</script>
<template>
  <details class="sync">
    <summary>
      <component :is="status?.connected && !status.error ? Cloud : CloudOff" :size="17" />
      存档同步
      <small>{{
        !status?.connected
          ? '未连接'
          : status.error
            ? '离线'
            : status.pending
              ? '待上传 ' + status.pending
              : status.live
                ? '在线'
                : status.lastSync
                  ? '定时同步'
                  : '连接中'
      }}</small>
    </summary>
    <template v-if="status?.connected">
      <p>{{ status.username }} · {{ status.server }}</p>
      <p>
        {{ status.lastSync ? '上次同步 ' + new Date(status.lastSync).toLocaleString() : '等待首次同步' }} ·
        待上传 {{ status.pending }} 条
      </p>
      <div class="buttons">
        <button class="secondary" :disabled="busy" @click="perform('retry')">立即同步</button>
        <button class="secondary" :disabled="busy" @click="perform('code')">配对新设备</button>
      </div>
      <p v-if="issued">
        同一账号的另一台设备可在两分钟内使用一次。请勿分享。<strong>{{ issued }}</strong>
      </p>
      <button class="link" :disabled="busy" @click="perform('logout')">退出本机授权</button>
    </template>
    <form v-else @submit.prevent="perform('login')">
      <p>同步连接后的喝水、新任务、模板和技能。绑定前的历史任务留在本机。此存档仅能重新连接同一账号。</p>
      <label
        >服务地址<input
          v-model="server"
          type="url"
          required
          :readonly="!!status?.server"
          placeholder="https://life.example.org"
      /></label>
      <label v-if="pairing"
        >配对码<input
          v-model="code"
          required
          autocomplete="off"
          maxlength="16"
          placeholder="另一台设备上生成的 16 位代码"
      /></label>
      <template v-else>
        <label
          >账号<input v-model="name" required autocomplete="username" :readonly="!!status?.username"
        /></label>
        <label
          >密码<input v-model="password" type="password" autocomplete="current-password" required
        /></label>
      </template>
      <div class="buttons">
        <button class="primary" :disabled="busy">{{ busy ? '连接中…' : '连接' }}</button>
        <button type="button" class="secondary" :disabled="busy" @click="switchMode">
          {{ pairing ? '账号登录' : '用配对码' }}
        </button>
      </div>
    </form>
    <p v-if="message || status?.error" role="status">{{ message || status?.error }}</p>
  </details>
</template>
<style scoped>
.sync {
  border-block: 1px dashed var(--line);
  margin: 10px 0;
  padding: 10px 0;
  font-size: 14px;
  overflow-wrap: anywhere;
}
summary,
.buttons {
  display: flex;
  align-items: center;
  gap: 8px;
}
summary {
  min-height: 36px;
  font-weight: bold;
  color: #47734d;
}
small {
  margin-left: auto;
  background: #e5efd4;
  padding: 4px 10px;
  border-radius: 14px;
}
label {
  display: block;
  margin: 8px 0;
}
input {
  margin-top: 4px;
  padding: 9px;
  font-size: 16px;
}
.buttons {
  flex-wrap: wrap;
}
.buttons button {
  padding: 10px 8px;
  flex: 1;
}
strong {
  display: block;
  font: bold 17px monospace;
  letter-spacing: 1px;
  user-select: text;
}
</style>
