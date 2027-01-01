<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { actions, type Appearance, type AvatarAction } from '@poke-life/contracts'
import { loadPreview, paintHome, type PreviewAppearance } from '@poke-life/game-renderer'
import { packOptions, packRegistry } from '../../stores/packs'
import { appearance, connectAppearance, saveAppearance } from '../../stores/appearance'

const draft = ref<Appearance>({ ...appearance.value })
const action = ref<AvatarAction>('work')
const labels: Record<AvatarAction, string> = {
  idle: '站立',
  walk: '走路',
  sit: '坐下',
  work: '工作',
  rest: '休息',
  sleep: '睡眠',
  drink: '喝水',
  wave: '招手',
  yay: '庆祝',
  stretch: '伸懒腰',
  cat: '摸猫',
}
const canvas = ref<HTMLCanvasElement>()
const status = ref('')
const busy = ref(false)
const loading = ref(true)
let result: PreviewAppearance | undefined,
  revision = 0,
  frame = 0,
  stopped = false
async function preview() {
  const request = ++revision
  loading.value = true
  result = undefined
  try {
    const next = await loadPreview(draft.value, packRegistry.value)
    if (request !== revision || stopped) return
    result = next
    status.value = [next.notice, next.warning].filter(Boolean).join(' ')
  } catch {
    if (request === revision) {
      result = undefined
      status.value = '默认资源也无法读取，请修复安装后重试。'
    }
  } finally {
    if (request === revision) loading.value = false
  }
}
watch(draft, preview, { deep: true })
async function save() {
  if (!result || loading.value) return
  busy.value = true
  try {
    await saveAppearance(result.selection)
    status.value = '已保存，小屋与桌宠已切换；重启后恢复。'
  } catch {
    status.value = '保存失败，已保存的外观保持不变，请重试。'
  } finally {
    busy.value = false
  }
}
function cancel() {
  draft.value = { ...appearance.value }
  status.value = '已恢复已保存外观。'
}
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
onMounted(async () => {
  try {
    await connectAppearance()
    if (!stopped) draft.value = { ...appearance.value }
  } catch {
    status.value = '无法读取外观设置，暂时使用默认外观。'
  }
  if (stopped) return
  await preview()
  function draw(now: number) {
    frame = requestAnimationFrame(draw)
    if (document.hidden || stopped) return
    const ctx = canvas.value?.getContext('2d')
    if (!ctx) return
    if (result?.loaded) {
      ctx.setTransform(2, 0, 0, 2, 0, 0)
      paintHome(ctx, result.loaded, action.value, reduced ? 0 : now / 1000)
    } else if (result) {
      // The selection is valid but the pack only ships 3D assets: say so on the canvas.
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, 960, 540)
      ctx.fillStyle = '#6b5644'
      ctx.font = 'bold 52px sans-serif'
      ctx.textAlign = 'center'
      ctx.textBaseline = 'middle'
      ctx.fillText('该包无 2D 预览', 480, 270)
    }
  }
  if (!stopped) frame = requestAnimationFrame(draw)
})
onUnmounted(() => {
  stopped = true
  revision++
  cancelAnimationFrame(frame)
})
</script>
<template>
  <section class="appearance-settings" aria-label="另一个自己">
    <h3>另一个自己</h3>
    <p>选一个熟悉的自己，让小屋陪你过日子。</p>
    <canvas ref="canvas" width="960" height="540" aria-label="人物、画风与房间的动态预览"></canvas>
    <label
      >渲染器<select v-model="draft.renderer" :disabled="busy">
        <option value="3d">3D 小屋（默认）</option>
        <option value="2d">2D 像素小屋</option>
      </select></label
    >
    <label
      >人物形象<select v-model="draft.person" :disabled="busy">
        <option v-for="p in packOptions.people" :key="p.id" :value="p.id">{{ p.name }}</option>
      </select></label
    >
    <label
      >美术风格<select v-model="draft.style" :disabled="busy">
        <option v-for="s in packOptions.styles" :key="s.id" :value="s.id">{{ s.name }}</option>
      </select></label
    >
    <label
      >房间主题<select v-model="draft.room" :disabled="busy">
        <option v-for="r in packOptions.rooms" :key="r.id" :value="r.id">{{ r.name }}</option>
      </select></label
    >
    <label
      >预览动作<select v-model="action">
        <option v-for="a in actions" :key="a" :value="a">{{ labels[a] }}</option>
      </select></label
    >
    <p class="appearance-note">
      预览画布使用 2D 形象；仅含 3D 资源的包会明确提示「该包无 2D 预览」，保存后仍按所选 3D 资源生效。3D
      小屋与 2D
      像素小屋共用同一份人物身份、资源包和存档。预览不会改变已保存外观，人物身份、成长和进行中的活动始终保留。
    </p>
    <div class="row">
      <button type="button" class="secondary" :disabled="busy" @click="cancel">恢复已保存</button
      ><button type="button" class="primary" :disabled="busy || loading || !result" @click="save">
        {{ busy ? '保存中…' : '保存外观' }}
      </button>
    </div>
    <button type="button" :disabled="busy || loading" @click="preview">重试加载预览</button>
    <p role="status">{{ loading ? '正在加载预览…' : status }}</p>
  </section>
</template>
<style scoped>
.appearance-settings {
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
canvas {
  width: 100%;
  aspect-ratio: 16/9;
  image-rendering: pixelated;
  border-radius: 8px;
  background: #d8b397;
}
label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 10px 0;
}
select {
  max-width: 70%;
  padding: 6px;
  font: inherit;
  color: inherit;
  background: #fff8ea;
  border: 1px solid #c8b59a;
  border-radius: 6px;
}
.appearance-note {
  color: #836b55;
}
</style>
