// Isolated real UI fixture. No SQLite, synchronization or player data access.
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

const dir = 'apps/desktop/appearance-qa'
const packDir = 'fixtures/pokepack/test-replace'
await mkdir(dir, { recursive: true })

// The same external fixture that the Rust importer tests use. The synthetic
// bridge below only replaces disk and ZIP handling; manifest parsing, the pack
// registry, the renderer and the GLB/PNG decoding are the real application code.
const manifest = JSON.parse(await readFile(join(packDir, 'manifest.json'), 'utf8'))
const assets = {}
for (const name of (await readdir(packDir)).sort()) {
  if (name === 'manifest.json') continue
  assets[name] = (await readFile(join(packDir, name))).toString('base64')
}
// A 3D-only variant of the fixture pack exercises renderer-specific packs in
// the settings preview: the 3D selection must survive preview and save.
const only3dManifest = structuredClone(manifest)
only3dManifest.id = 'test.only3d'
only3dManifest.name = '仅 3D 测试包'
for (const sprite of only3dManifest.sprites) delete sprite.renderers['2d']
for (const room of only3dManifest.rooms) {
  for (const variant of room.variants) delete variant.renderers['2d']
  for (const item of room.furniture) delete item.renderers['2d']
}
only3dManifest.files = only3dManifest.files.filter((file) => file.path.endsWith('.glb'))
const only3dAssets = Object.fromEntries(only3dManifest.files.map((file) => [file.path, assets[file.path]]))
await writeFile(`${dir}/fixture-pack.ts`, `export const fixturePack = ${JSON.stringify({ manifest, assets })}\nexport const only3dPack = ${JSON.stringify({ manifest: only3dManifest, assets: only3dAssets })}\n`)

await writeFile(`${dir}/index.html`, '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>外观隔离 Web 验证</title><body><div id="app"></div><script type="module" src="./fixture.ts"></script></body></html>')

await writeFile(`${dir}/fixture.ts`, `
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { newLife, dateKey } from '@poke-life/game-core'
import { defaultAppearance } from '@poke-life/contracts'
import { loadAppearance } from '@poke-life/game-renderer'
import { fixturePack, only3dPack } from './fixture-pack'
import '../src/pages/room/style.css'
const callbacks = new Map()
const events = new Map()
let id = 0
const PACKS_KEY = 'packs-qa-only'
const APPEARANCE_KEY = 'appearance-qa-only'
let nextDialogPath = 'C:/QA/test-replace.pokepack'
const readPacks = () => {
  try { return JSON.parse(localStorage.getItem(PACKS_KEY) || '[]') } catch { return [] }
}
const writePacks = (packs) => localStorage.setItem(PACKS_KEY, JSON.stringify(packs))
const summary = (pack) => ({ id: pack.id, name: pack.name, version: pack.version, enabled: pack.enabled, installedAt: pack.installedAt, files: pack.files })
const state = {...newLife(), name:'隔离测试',sound:false,musicVolume:0,library:{skills:[]},days:{[dateKey()]:{cups:4}},tasks:[{id:'qa-task',title:'进行中任务 · 保留',created:dateKey(),done:null}],grants:[]}
const before = JSON.stringify(state)
const calls = []
Object.assign(window, {__TAURI_INTERNALS__: {
 transformCallback(fn) {const key=++id;callbacks.set(key,fn);return key},
 unregisterCallback(key) {callbacks.delete(key)},
 async invoke(command,args={}) {
  calls.push(command)
  if(command==='plugin:event|listen'){events.set(args.handler,args.event);return args.handler}
  if(command==='plugin:event|unlisten')return
  if(command==='plugin:dialog|open')return nextDialogPath
  if(command==='snapshot')return structuredClone(state)
  if(command==='appearance_preferences') {
    if(args.value){localStorage.setItem(APPEARANCE_KEY,JSON.stringify(args.value));for(const [key,event] of events)if(event==='appearance-changed')callbacks.get(key)?.({payload:args.value})}
    return JSON.parse(localStorage.getItem(APPEARANCE_KEY)||JSON.stringify(defaultAppearance))
  }
  if(command==='packs_list')return readPacks().map(summary)
  if(command==='pack_manifest') {
    const pack = readPacks().find((p) => p.id === args.id)
    if (!pack) throw Error('资源包未安装：' + args.id)
    return structuredClone(pack.manifest)
  }
  if(command==='pack_asset') {
    const pack = readPacks().find((p) => p.id === args.id)
    const data = pack && pack.assets[args.path]
    if (!data) throw Error('资源缺失：' + args.path)
    return data
  }
  if(command==='pack_import') {
    if (/invalid/i.test(String(args.path))) throw Error('资源包校验失败：manifest 无效')
    const chosen = /3d-only|only3d/i.test(String(args.path)) ? only3dPack : fixturePack
    const packs = readPacks().filter((p) => p.id !== chosen.manifest.id)
    packs.unshift({ ...summary({ ...chosen.manifest, enabled: true, installedAt: '2026-01-01T00:00:00Z', files: chosen.manifest.files.length }), manifest: chosen.manifest, assets: chosen.assets })
    writePacks(packs)
    return summary(packs[0])
  }
  if(command==='pack_set_enabled') {
    const packs = readPacks()
    const pack = packs.find((p) => p.id === args.id)
    if (!pack) throw Error('资源包未安装：' + args.id)
    pack.enabled = !!args.enabled
    writePacks(packs)
    return packs.map(summary)
  }
  if(command==='pack_uninstall') {
    const packs = readPacks().filter((p) => p.id !== args.id)
    writePacks(packs)
    return packs.map(summary)
  }
  if(command==='exercise_preferences')return false
  if(command==='exercise_consume_open')return false
  if(command==='daily_cups')return 4
  if(command==='present')return
  if(command==='water')return 4 + args.delta
  if(command==='grants')return []
  if(command==='save_room')return []
  throw Error('Isolated QA blocks '+command)
 }
}})
Object.assign(window,{appearanceQA:{
 calls,
 state:()=>JSON.stringify(state),
 unchanged:()=>before===JSON.stringify(state),
 nextDialog:(path)=>{nextDialogPath=path},
 selection:()=>({...appearance.value}),
 installed:()=>readPacks().map(summary),
 registryIds:()=>packRegistry.value.packs.map((p)=>p.id),
 options:()=>({people:packOptions.value.people.map((p)=>p.id),styles:packOptions.value.styles.map((p)=>p.id),rooms:packOptions.value.rooms.map((r)=>r.id)}),
 canvas:()=>{const c=document.querySelector('#room');if(!c)return null;return {renderer:c.dataset.renderer||null,pack:c.dataset.pack||null,person:c.dataset.person||null,style:c.dataset.style||null,room:c.dataset.room||null}},
 resolved:async()=>{const loaded=await loadAppearance(appearance.value,packRegistry.value);const sprite=loaded.sprite.renderers['2d'];const room=loaded.variant.renderers['2d'];return {pack:loaded.pack.id,selection:{...loaded.selection},sprite:sprite?.file,roomFile:room?.file,layers:(room?.layers||[]).map((l)=>l.file),warning:loaded.warning}},
 saveDisabled:()=>document.querySelector('.appearance-settings .primary')?.disabled,
 saved:()=>localStorage.getItem(APPEARANCE_KEY),
 setCups:(cups)=>{useLife().state.days[dateKey()].cups=cups},
 regionCount:(target,region,tolerance=0)=>{
  const canvas=document.querySelector('#room')
  if(!canvas)return -1
  const ctx=canvas.getContext('2d')
  if(!ctx)return -1
  const ratio=Math.min(devicePixelRatio,2)
  const scale=Math.min(innerWidth/480,(innerHeight-135)/270)
  const offsetX=(innerWidth-480*scale)/2, offsetY=Math.max(75,(innerHeight-270*scale)/2)
  const x0=Math.max(0,Math.round((offsetX+region.x0*scale)*ratio))
  const y0=Math.max(0,Math.round((offsetY+region.y0*scale)*ratio))
  const w=Math.max(1,Math.round((region.x1-region.x0)*scale*ratio))
  const h=Math.max(1,Math.round((region.y1-region.y0)*scale*ratio))
  const data=ctx.getImageData(x0,y0,w,h).data
  let count=0
  for(let i=0;i<data.length;i+=4){
    if(Math.abs(data[i]-target[0])<=tolerance&&Math.abs(data[i+1]-target[1])<=tolerance&&Math.abs(data[i+2]-target[2])<=tolerance)count++
  }
  return count
 },
}})
const pet = new URLSearchParams(location.search).has('pet')
const component = pet ? (await import('../src/pages/pet/Pet.vue')).default : (await import('../src/pages/room/Room.vue')).default
if(pet)await import('../src/pages/pet/pet.css')
createApp(component).use(createPinia()).mount('#app')
const {useLife}=await import('../src/stores/life')
const {appearance}=await import('../src/stores/appearance')
const {packRegistry,packOptions}=await import('../src/stores/packs')
`)
console.log('http://127.0.0.1:1420/appearance-qa/index.html (synthetic Web bridge only)')
