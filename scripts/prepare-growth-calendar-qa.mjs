// Isolated browser fixture: real Vue components/store; no native writes, network or player saves.
// Run from the repo root, then:
// node apps/desktop/node_modules/vite/bin/vite.js --config .local-tools/calendar-qa/vite.config.ts
// Open http://127.0.0.1:1424/.local-tools/calendar-qa/index.html in Orca.
import { mkdir, writeFile } from 'node:fs/promises'
const dir = '.local-tools/calendar-qa'
await mkdir(dir, { recursive: true })
await writeFile(`${dir}/vite.config.ts`, `
import desktop from '../../apps/desktop/vite.config'
import { resolve } from 'node:path'
export default {
  ...desktop,
  resolve: { alias: {
    vue: resolve('apps/desktop/node_modules/vue/dist/vue.runtime.esm-bundler.js'),
    pinia: resolve('apps/desktop/node_modules/pinia/dist/pinia.mjs'),
  } },
  server: { host: '127.0.0.1', port: 1424, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
}
`)
await writeFile(`${dir}/index.html`, `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>成长月历 · 隔离夹具</title><body><div id="app"></div><script type="module" src="./fixture.ts"></script></body></html>`)
await writeFile(`${dir}/fixture.ts`, `
import { createApp, h, nextTick } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { snapshotSchema } from '../../packages/contracts/src/index'
import { newLife } from '../../packages/game-core/src/index'
import { useLife } from '../../apps/desktop/src/stores/life'
import Growth from '../../apps/desktop/src/pages/room/Growth.vue'
import '../../apps/desktop/src/pages/room/style.css'
let callback = 0
const calls: string[] = []
Object.assign(window, { __TAURI_INTERNALS__: {
  transformCallback: () => ++callback,
  invoke: async (command: string) => {
    calls.push(command)
    if (command === 'plugin:event|listen' || command === 'plugin:event|unlisten') return ++callback
    throw Error('QA blocks native command: ' + command)
  },
} })
const pinia = createPinia()
setActivePinia(pinia)
const life = useLife()
const base = () => ({ ...newLife(), started: '2026-12-28', sound: false, musicVolume: 0, library: { skills: [] } })
const grant = (event: string, day: string, xp: number, reverses: string | null = null) => ({
  event, day, xp: { life: xp, '健康': xp }, source: 'water/' + day + '/1', seq: ++callback,
  at: day + 'T12:10:00+08:00', label: '喝水', rule: 'water/1', reverses,
})
const task = (id: string, day: string) => ({ id, title: '隔离任务', created: day, done: day })
function load(empty = false) {
  const state = base()
  Object.assign(state, empty ? {} : {
    days: { '2026-12-28': { cups: 1 }, '2026-12-31': { cups: 10 }, '2027-01-01': { cups: 0 } },
    tasks: [task('a', '2026-12-28'), task('b', '2026-12-31'), {
      ...task('exercise', '2026-12-31'),
      exercise: { session: '10000000-0000-4000-8000-000000000001', day: '2026-12-31', action: 'toe-taps', label: '轻点脚尖', duration: 20000 },
    }],
    grants: [grant('one', '2026-12-28', 5), grant('two', '2026-12-31', 5), grant('undo', '2027-01-01', -5, 'two')],
  })
  life.state = snapshotSchema.parse(state)
  life.now = new Date(2026, 11, 31, 23, 59)
}
load(new URLSearchParams(location.search).has('empty'))
Object.assign(window, { calendarQA: {
  calls, load,
  legacy: () => { load(true); life.state.days['2026-12-31'] = { cups: 3 }; life.state.tasks.push(task('legacy', '2026-12-31')) },
  advance: () => { life.now = new Date(2027, 0, 1, 0, 1) },
  replay: () => { life.state.grants!.push({ ...life.state.grants![1] }); life.state.tasks.push({ ...life.state.tasks[2], id: 'copy' }) },
  correct: () => { life.state.days['2026-12-31'].cups = 9; life.state.tasks[1].done = null; life.state.grants!.push(grant('correction', '2026-12-31', -5, 'two')) },
  state: () => JSON.stringify(life.state),
  nextTick,
} })
createApp({ render: () => h('dialog', { id: 'modal', class: 'wide', open: true }, [
  h('div', { class: 'modal-head' }, '小满 的成长 · 隔离验证'),
  h('div', { id: 'body' }, [h(Growth)]),
]) }).use(pinia).mount('#app')
document.body.style.background = '#e2e8cb'
`)
console.log('Prepared isolated fixture at ' + dir + '/index.html')
