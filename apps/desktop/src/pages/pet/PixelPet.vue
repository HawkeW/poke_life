<script setup lang="ts">
import { onMounted, onUnmounted, ref, watch } from 'vue'
import { actionForMode, loadAppearance, paintPerson, type LoadedAppearance } from '@poke-life/game-renderer'
import { appearance, connectAppearance } from '../../stores/appearance'
import { connectPacks, packRegistry, packRevision } from '../../stores/packs'

const props = defineProps<{ pose: string; paused: boolean }>()
const canvas = ref<HTMLCanvasElement>()
let loaded: LoadedAppearance | undefined,
  frame = 0,
  revision = 0,
  stopped = false
const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
async function load() {
  const request = ++revision
  try {
    const next = await loadAppearance(appearance.value, packRegistry.value)
    if (!stopped && request === revision) loaded = next
  } catch {
    /* Keep the last successfully decoded appearance. */
  }
}
watch(appearance, load)
watch(packRevision, load)
onMounted(async () => {
  try {
    await connectPacks()
  } catch {
    /* The built-in pack still works offline. */
  }
  try {
    await connectAppearance()
  } catch {
    /* The official default still works offline. */
  }
  if (stopped) return
  await load()
  let last = 0
  function draw(now: number) {
    frame = requestAnimationFrame(draw)
    if (stopped || props.paused || now - last < 1000 / 12) return
    last = now
    const ctx = canvas.value?.getContext('2d')
    if (ctx && loaded) {
      ctx.clearRect(0, 0, 192, 192)
      paintPerson(ctx, loaded, actionForMode(props.pose), reduced ? 0 : now / 1000, 96, 183, 182)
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
<template><canvas ref="canvas" width="192" height="192" aria-hidden="true" /></template>
