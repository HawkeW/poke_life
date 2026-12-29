<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { Cloud, CloudOff } from 'lucide-vue-next'
import type { SyncStatus } from '@poke-life/contracts'
import { clientConfig } from '../../config'
import { syncStatus, syncLogin, syncCode, syncLogout, syncNow, syncRegister } from '../../services/native'
import { pairingImage, scanPairingImage } from '../../services/pairing'
import DeviceSettings from './DeviceSettings.vue'

const status = ref<SyncStatus>()
const server = ref(clientConfig.defaultSyncServer),
  name = ref(''),
  password = ref(''),
  code = ref(''),
  issued = ref('')
const pairing = ref(false),
  registering = ref(false),
  invitation = ref(''),
  qr = ref(''),
  busy = ref(false),
  message = ref('')
let timer: number, expiry: number
function switchMode() {
  pairing.value = !pairing.value
  registering.value = false
  password.value = ''
  code.value = ''
  message.value = ''
}
function registerMode() {
  registering.value = !registering.value
  pairing.value = false
  password.value = ''
  invitation.value = ''
  message.value = ''
}
watch(issued, async (value, _previous, cleanup) => {
  let current = true
  cleanup(() => {
    current = false
  })
  qr.value = ''
  if (!value) return
  try {
    const image = await pairingImage(server.value, value)
    if (current) qr.value = image
  } catch {
    if (current) message.value = '二维码生成失败，仍可使用手动配对码'
  }
})
async function scan(event: Event) {
  const input = event.target as HTMLInputElement,
    file = input.files?.[0]
  input.value = ''
  if (!file || busy.value) return
  busy.value = true
  message.value = ''
  try {
    const pair = await scanPairingImage(file)
    if (
      status.value?.server &&
      new URL(pair.server).href.replace(/\/+$/, '') !==
        new URL(status.value.server).href.replace(/\/+$/, '')
    )
      throw new Error('二维码的服务地址与本机绑定不同')
    server.value = pair.server
    code.value = pair.code
    pairing.value = true
    registering.value = false
    message.value = '已在本机识别二维码，请核对服务地址后连接'
  } catch (e) {
    message.value = e instanceof Error ? e.message : '无法识别设备配对二维码'
  } finally {
    busy.value = false
  }
}
async function refresh() {
  try {
    const s = await syncStatus()
    // A bound save wins; an unbound status preserves the default or the user's edits.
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
      if (registering.value) {
        await syncRegister(server.value.trim(), name.value.trim(), password.value, invitation.value.trim())
        invitation.value = ''
      } else {
        await syncLogin(
          server.value.trim(),
          pairing.value ? '' : name.value.trim(),
          pairing.value ? '' : password.value,
          pairing.value ? code.value.trim().toLowerCase() : '',
        )
      }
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
        <img v-if="qr" :src="qr" alt="设备配对二维码" class="pair-qr" />
      </p>
      <DeviceSettings />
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
      <label v-if="registering"
        >玩家邀请码<input
          v-model="invitation"
          required
          autocomplete="off"
          maxlength="71"
          placeholder="invite_…"
      /></label>
      <p v-if="registering">邀请用于创建独立账号，不会获得邀请人的存档。</p>
      <label class="scan-image"
        >拍照或选择配对二维码<input
          type="file"
          accept="image/*"
          capture="environment"
          :disabled="busy"
          @change="scan"
      /></label>
      <div class="buttons">
        <button class="primary" :disabled="busy">
          {{ busy ? '连接中…' : registering ? '接受邀请并注册' : '连接' }}
        </button>
        <button type="button" class="secondary" :disabled="busy" @click="switchMode">
          {{ pairing ? '账号登录' : '用配对码' }}
        </button>
        <button
          v-if="!status?.server"
          type="button"
          class="secondary"
          :disabled="busy"
          @click="registerMode"
        >
          {{ registering ? '账号登录' : '接受玩家邀请' }}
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
.pair-qr {
  display: block;
  max-width: min(100%, 320px);
  margin: 12px auto;
}
.scan-image {
  margin-block: 12px;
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
