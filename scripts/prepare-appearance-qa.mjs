// Isolated real UI fixture. No SQLite, synchronization or player data access.
import { mkdir, writeFile } from 'node:fs/promises'
const dir = 'apps/desktop/appearance-qa'
await mkdir(dir, { recursive: true })
await writeFile(`${dir}/index.html`, '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>外观隔离 Web 验证</title><body><div id="app"></div><script type="module" src="./fixture.ts"></script></body></html>')
await writeFile(`${dir}/fixture.ts`, `
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { newLife, dateKey } from '@poke-life/game-core'
import { defaultAppearance } from '@poke-life/contracts'
import { loadAppearance, officialPack } from '@poke-life/game-renderer'
import '../src/pages/room/style.css'
const callbacks = new Map()
const events = new Map()
let id = 0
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
  if(command==='snapshot')return structuredClone(state)
  if(command==='appearance_preferences') {
    if(args.value){localStorage.setItem('appearance-qa-only',JSON.stringify(args.value));for(const [key,event] of events)if(event==='appearance-changed')callbacks.get(key)?.({payload:args.value})}
    return JSON.parse(localStorage.getItem('appearance-qa-only')||JSON.stringify(defaultAppearance))
  }
  if(command==='exercise_preferences')return false
  if(command==='exercise_consume_open')return false
  if(command==='daily_cups')return 4
  if(command==='save_room')return []
  throw Error('Isolated QA blocks '+command)
 }
}})
const OriginalImage = window.Image
Object.assign(window,{appearanceQA:{calls,state:()=>JSON.stringify(state),unchanged:()=>before===JSON.stringify(state),
 failImages:()=>{window.Image=class {set src(value){queueMicrotask(()=>this.onerror?.())}}},
 restoreImages:()=>{window.Image=OriginalImage},
 saveDisabled:()=>document.querySelector('.appearance-settings .primary')?.disabled,
 saved:()=>localStorage.getItem('appearance-qa-only'),
 async verifyAll(){const results=[];for(const person of officialPack.people)for(const style of officialPack.styles)for(const room of officialPack.rooms){const loaded=await loadAppearance({version:1,person:person.id,style:style.id,room:room.id});results.push({selection:loaded.selection,warning:loaded.warning})}return results},
}})
const pet = new URLSearchParams(location.search).has('pet')
const component = pet ? (await import('../src/pages/pet/Pet.vue')).default : (await import('../src/pages/room/Room.vue')).default
if(pet)await import('../src/pages/pet/pet.css')
createApp(component).use(createPinia()).mount('#app')
const {useLife}=await import('../src/stores/life')
window.appearanceQA.setCups=(cups)=>{useLife().state.days[dateKey()].cups=cups}
`)
console.log('http://127.0.0.1:1420/appearance-qa/index.html (synthetic Web bridge only)')
