<script setup lang="ts">
import { ref } from 'vue'
import { open } from '@tauri-apps/plugin-dialog'
import { importPack, setPackEnabled, uninstallPack } from '../../services/packs'
import { connectPacks, installedPacks, packProblem } from '../../stores/packs'

const busy = ref(false)
const status = ref('')
async function run(action: () => Promise<unknown>, message: string) {
  busy.value = true
  status.value = ''
  try {
    await action()
    await connectPacks()
    status.value = message
  } catch (error) {
    // A rejected pack leaves the current look and the installed list untouched.
    status.value = String(error)
  } finally {
    busy.value = false
  }
}
async function choose() {
  const picked = await open({
    multiple: false,
    filters: [{ name: 'Poke Life 资源包', extensions: ['pokepack'] }],
  })
  if (!picked || Array.isArray(picked)) return
  await run(() => importPack(picked), '资源包已导入，重启后仍可使用。')
}
</script>
<template>
  <section class="pack-settings" aria-label="资源包">
    <h3>资源包</h3>
    <p>导入本机的 .pokepack 文件，可以替换人物、房间和家具。无效的资源包不会改变当前外观。</p>
    <div class="row">
      <button type="button" class="secondary" :disabled="busy" @click="choose">选择文件…</button>
    </div>
    <ul>
      <li v-for="pack in installedPacks" :key="pack.id">
        <span
          >{{ pack.name }} <small>{{ pack.id }} {{ pack.version }} · {{ pack.files }} 个文件</small></span
        >
        <span class="row">
          <button
            type="button"
            class="secondary"
            :disabled="busy"
            @click="
              run(() => setPackEnabled(pack.id, !pack.enabled), pack.enabled ? '已停用。' : '已启用。')
            "
          >
            {{ pack.enabled ? '停用' : '启用' }}
          </button>
          <button
            type="button"
            class="secondary"
            :disabled="busy"
            @click="run(() => uninstallPack(pack.id), '已卸载，恢复官方外观。')"
          >
            卸载
          </button>
        </span>
      </li>
    </ul>
    <p v-if="!installedPacks.length">还没有导入资源包。</p>
    <p role="status">{{ status || packProblem }}</p>
  </section>
</template>
<style scoped>
.pack-settings {
  border-top: 1px solid #c8b59a;
  margin-top: 18px;
  padding-top: 8px;
}
h3 {
  margin: 12px 0 4px;
}
p {
  font-size: 12px;
  line-height: 1.7;
}
ul {
  list-style: none;
  margin: 8px 0;
  padding: 0;
}
li {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 0;
  font-size: 13px;
  border-bottom: 1px solid #e2d5c0;
}
small {
  display: block;
  color: #836b55;
}
</style>
