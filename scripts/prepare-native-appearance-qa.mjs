// Only the generated isolated QA build injects this driver. Production config is unchanged.
// The QA identifier keeps every native save in its own Windows app data folder.
import { mkdir, writeFile } from 'node:fs/promises'
await mkdir('.local-tools', { recursive: true })
await mkdir('apps/desktop/native-qa', { recursive: true })

await writeFile('.local-tools/native-qa-vite.ts', `
import { resolve } from 'node:path'
import desktop from '../apps/desktop/vite.config'
// The driver ships as its own chunk so both the room and the pet window can run it.
export default {
  ...desktop,
  build: {
    ...desktop.build,
    rollupOptions: {
      input: {
        ...(desktop.build as any).rollupOptions.input,
        'native-qa/driver': resolve(import.meta.dirname, '../apps/desktop/native-qa/driver.ts'),
      },
      output: {
        ...(desktop.build as any).rollupOptions.output,
        entryFileNames: (chunk: any) => (chunk.name === 'native-qa/driver' ? 'native-qa/driver.js' : 'assets/[name]-[hash].js'),
      },
    },
  },
  plugins: [...desktop.plugins, {
    name: 'isolated-native-qa',
    transformIndexHtml: { order: 'pre', handler: () => [{ tag: 'script', attrs: { type: 'module', src: '/native-qa/driver.js' }, injectTo: 'body' }] },
  }],
}
`)

await writeFile('.local-tools/native-qa.json', JSON.stringify({
  identifier: 'com.oncew.pokelife.qa.v060',
  productName: 'Poke Life QA v060',
  build: { beforeBuildCommand: 'node node_modules/vite/bin/vite.js build --config ../../.local-tools/native-qa-vite.ts' },
  // Same shape as the shipped app: only the pet window exists at startup and the
  // room is opened later through the real open_room command.
  app: { windows: [
    { label: 'pet', url: 'pet.html', create: false, title: '隔离 QA 桌宠', width: 218, height: 228, decorations: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, shadow: false, resizable: false, visible: false, focus: false },
  ] },
}, null, 2))

await writeFile('apps/desktop/native-qa/driver.ts', `
import { appearancePreferences, onAppearanceChanged, readLife } from '../src/services/native'
import { appearance, saveAppearance } from '../src/stores/appearance'
import { connectPacks, installedPacks, packProblem, packRegistry, packRevision } from '../src/stores/packs'
import { importPack, setPackEnabled, uninstallPack } from '../src/services/packs'

const output = document.createElement('output')
output.id = 'native-qa-result'
output.style.cssText = 'position:fixed;left:-9999px;top:-9999px;width:1px;height:1px;overflow:hidden'
document.body.append(output)

const api = (window as any).__TAURI_INTERNALS__
const pet = location.pathname.includes('pet.html')
// A progress projection that ignores wall-clock fields but keeps tasks, growth and water.
const project = (snapshot: any) => JSON.stringify({ name: snapshot.name, tasks: snapshot.tasks, days: snapshot.days, grants: snapshot.grants, level: snapshot.level, points: snapshot.points })
const cupsOf = (snapshot: any) => Object.values(snapshot.days ?? {}).reduce((sum: number, day: any) => sum + (day?.cups ?? 0), 0)
const canvasInfo = () => {
  const c = document.querySelector('#room') as HTMLCanvasElement | null
  if (!c) return null
  let webgl = false
  try { webgl = !!c.getContext('webgl2') } catch { webgl = false }
  return { renderer: c.dataset.renderer ?? null, pack: c.dataset.pack ?? null, person: c.dataset.person ?? null, style: c.dataset.style ?? null, room: c.dataset.room ?? null, webgl }
}
let lastBroadcast: any = null
void onAppearanceChanged((value) => { lastBroadcast = { ...value } })
const snapshot = async () => {
  const life = await readLife()
  return {
    window: pet ? 'pet' : 'room',
    stored: await appearancePreferences(),
    store: { ...appearance.value },
    installed: installedPacks.value.map((p) => ({ ...p })),
    registry: packRegistry.value.packs.map((p) => p.id),
    problem: packProblem.value,
    revision: packRevision.value,
    canvas: canvasInfo(),
    cups: cupsOf(life),
    project: project(life),
    broadcast: lastBroadcast,
  }
}
const qa = {
  isPet: () => pet,
  snapshot,
  async drink() {
    const before = project(await readLife())
    const now = new Date()
    const key = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0')
    await api.invoke('water', { id: crypto.randomUUID(), day: key, delta: 1, target: null })
    const after = await readLife()
    return { cups: cupsOf(after), before, after: project(after) }
  },
  async save(value: any) {
    const before = project(await readLife())
    const saved = await saveAppearance(value)
    const after = project(await readLife())
    return { saved: { ...saved }, progressUnchanged: before === after }
  },
  async reconnect() {
    await connectPacks()
    return snapshot()
  },
  async importPack(path: string) {
    try {
      const pack = await importPack(path)
      await connectPacks()
      return { ok: true, pack, state: await snapshot() }
    } catch (error) {
      return { ok: false, error: String(error), state: await snapshot() }
    }
  },
  async setEnabled(id: string, enabled: boolean) {
    try {
      await setPackEnabled(id, enabled)
      await connectPacks()
      return { ok: true, state: await snapshot() }
    } catch (error) {
      return { ok: false, error: String(error), state: await snapshot() }
    }
  },
  async uninstall(id: string) {
    try {
      await uninstallPack(id)
      await connectPacks()
      return { ok: true, state: await snapshot() }
    } catch (error) {
      return { ok: false, error: String(error), state: await snapshot() }
    }
  },
}
;(window as any).__nativeQA = qa
output.textContent = JSON.stringify({ ready: true, window: pet ? 'pet' : 'room' })
if (pet) {
  // Open the room through the shipped command, so the native window path is the real one.
  await api.invoke('open_room')
}
`)
console.log('Prepared isolated native QA. Build with .local-tools/native-qa.json; every launch reads the previous preference through real Rust IPC.')
