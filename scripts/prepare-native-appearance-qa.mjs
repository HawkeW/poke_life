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

const output = document.createElement('output')
output.id = 'native-qa-result'
output.style.cssText = 'position:fixed;left:8px;top:80px;z-index:99999;background:#fffbea;color:#503c31;padding:6px;max-width:90%;font-size:11px;white-space:pre-wrap'
document.body.append(output)

const api = (window as any).__TAURI_INTERNALS__
const pet = location.pathname.includes('pet.html')
const restored = await appearancePreferences()
// A progress projection that ignores wall-clock fields but keeps tasks, growth and water.
const project = (snapshot: any) => JSON.stringify({ name: snapshot.name, tasks: snapshot.tasks, days: snapshot.days, grants: snapshot.grants, level: snapshot.level, points: snapshot.points })
const cupsOf = (snapshot: any) => Object.values(snapshot.days ?? {}).reduce((sum: number, day: any) => sum + (day?.cups ?? 0), 0)

if (!pet) {
  // Record real progress through the native water command so the switch can be proved to keep it.
  const now = new Date()
  const key = now.getFullYear() + '-' + String(now.getMonth() + 1).padStart(2, '0') + '-' + String(now.getDate()).padStart(2, '0')
  if (cupsOf(await readLife()) === 0) await api.invoke('water', { id: crypto.randomUUID(), day: key, delta: 1, target: null })
}
const before = await readLife()
const beforeProject = project(before)
let saved: any = null
if (!pet) {
  // Save the alternate official style through the real Rust command, never a Web shortcut.
  const desired = restored.style === 'official.a1'
    ? { version: 1, person: 'official.sunny', style: 'official.a2', room: 'official.sunset' }
    : { version: 1, person: 'official.sunny', style: 'official.a1', room: 'official.sunset' }
  saved = await appearancePreferences(desired)
}
const after = await readLife()
const result = {
  window: pet ? 'pet' : 'room',
  restored: { person: restored.person, style: restored.style, room: restored.room },
  saved: saved ? { person: saved.person, style: saved.style, room: saved.room } : null,
  progressUnchanged: beforeProject === project(after),
  cups: cupsOf(after),
  broadcast: null as string | null,
}
output.textContent = JSON.stringify(result)
;(window as any).__nativeQA = () => JSON.parse(output.textContent)
await onAppearanceChanged((value) => {
  result.broadcast = value.style
  output.textContent = JSON.stringify(result)
})
if (pet) {
  // Open the room through the shipped command, so the native window path is the real one.
  await api.invoke('open_room')
}
`)
console.log('Prepared isolated native QA. Build with .local-tools/native-qa.json; every launch reads the previous preference through real Rust IPC.')




