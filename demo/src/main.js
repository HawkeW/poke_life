import {
  createIcons,
  Settings,
  GlassWater,
  ClipboardCheck,
  ChevronUp,
  Plus,
  Check,
  Pencil,
  Star,
  Volume2,
  VolumeX,
  Scan,
  Eye,
  EyeOff,
  X,
} from 'lucide'
import { cup, book, rest, portrait, weather } from './art.js'
import { runWorld } from './scene.js'
import {
  addTask,
  dateKey,
  goal,
  newLife,
  recordWater,
  summary,
  toggleTask,
  taskXP,
  waterXP,
} from './life.js'

const $ = (id) => document.getElementById(id)
const icons = {
  Settings,
  GlassWater,
  ClipboardCheck,
  ChevronUp,
  Plus,
  Check,
  Pencil,
  Star,
  Volume2,
  VolumeX,
  Scan,
  Eye,
  EyeOff,
  X,
}
const symbol = (name) => `<i data-lucide="${name}"></i>`
const refreshIcons = () => createIcons({ icons })
for (const [id, image] of Object.entries({ drink: cup, write: book, rest })) {
  $(id).firstElementChild.innerHTML = image
}
$('portrait').innerHTML = portrait
$('weather').innerHTML = weather
for (let i = 0; i < 28; i++) {
  const dot = document.createElement('i')
  dot.style.cssText = `left:${Math.random() * 100}%;top:${Math.random() * 100}%;width:${2 + Math.random() * 4}px;aspect-ratio:1;animation-delay:-${Math.random() * 7}s`
  $('dust').append(dot)
}
const key = 'poke-life:v1'
const desktop = window.pokeStore
let state
if (desktop) {
  state = await desktop.read(({ day, cups }) => {
    if (!state) return
    state.days[day] = { cups }
    render()
  })
} else {
  try {
    state = JSON.parse(localStorage.getItem(key))
  } catch {}
}
state ??= newLife()
let day = dateKey(),
  messageTimer
function notice(text, undo) {
  clearTimeout(messageTimer)
  const el = $('notice')
  el.textContent = text
  if (undo) {
    const btn = document.createElement('button')
    btn.textContent = '撤销'
    btn.onclick = () => {
      el.hidden = true
      undo()
    }
    el.append(btn)
  }
  el.hidden = false
  messageTimer = setTimeout(() => (el.hidden = true), undo ? 4800 : 2500)
}
function save() {
  if (desktop) {
    desktop.save(state).catch(() => notice('本机存档写入失败'))
    render()
    return
  }
  try {
    localStorage.setItem(key, JSON.stringify(state))
  } catch {
    notice('浏览器存储不可用，当前进度仅本次有效')
  }
  render()
}
function changeWater(key, delta) {
  recordWater(state, key, delta)
  if (desktop) {
    desktop.drink(key, delta).catch(() => {
      recordWater(state, key, -delta)
      render()
      notice('喝水记录未保存')
    })
    render()
  } else save()
}
let audio
let musicGain
// Keep one audio graph alive while the 3D scenes change.
async function startMusic() {
  const response = await fetch(import.meta.env.BASE_URL + 'sunwalk.mp3')
  if (!response.ok) throw new Error('无法加载背景音乐')
  const source = audio.createBufferSource()
  source.buffer = await audio.decodeAudioData(await response.arrayBuffer())
  source.loop = true
  source.connect(musicGain)
  source.start()
}

function syncMusic() {
  if (!window.AudioContext) return
  const level = state.sound ? (state.musicVolume ?? 30) / 100 : 0
  if (!musicGain && level > 0) {
    audio ??= new AudioContext()
    musicGain = audio.createGain()
    musicGain.gain.value = 0
    musicGain.connect(audio.destination)
    startMusic().catch((error) => {
      console.error(error)
      notice('背景音乐加载失败，请刷新页面')
    })
  }
  musicGain?.gain.setTargetAtTime(level, audio.currentTime, 0.025)
}

function unlockAudio() {
  if (state.sound && audio && audio.state !== 'running') audio.resume().catch(console.warn)
}
for (const event of ['pointerdown', 'pointerup', 'keydown', 'click']) {
  document.addEventListener(event, unlockAudio)
}

function pop(freq = 560) {
  if (!state.sound || !window.AudioContext) return
  audio ??= new AudioContext()
  const osc = audio.createOscillator(),
    gain = audio.createGain(),
    t = audio.currentTime
  osc.frequency.setValueAtTime(freq, t)
  osc.frequency.exponentialRampToValueAtTime(freq * 1.62, t + 0.12)
  gain.gain.setValueAtTime(0.0001, t)
  gain.gain.linearRampToValueAtTime(0.065, t + 0.015)
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.22)
  osc.connect(gain).connect(audio.destination)
  osc.start()
  osc.stop(t + 0.25)
}
function render() {
  const { cups, level, xp, visible } = summary(state, day)
  syncMusic()
  world?.grow(cups, goal)
  $('name').textContent = state.name
  $('level').textContent = 'Lv.' + level
  $('points').textContent = (xp % 100) + '/100'
  $('xp').style.width = (xp % 100) + '%'
  $('count').textContent = cups + ' / ' + goal
  $('drops').innerHTML = Array.from(
    { length: goal },
    (_, i) =>
      `<svg viewBox="0 0 20 24" class="${cups > i ? 'full' : ''}"><path d="M10 1C9 5 2 11 2 15a8 8 0 0 0 16 0C18 11 11 5 10 1Z"/><path stroke="white" stroke-linecap="round" stroke-width="2" fill="none" d="M6 15q0 3 3 4"/></svg>`,
  ).join('')
  $('sound').innerHTML = symbol(state.sound ? 'volume-2' : 'volume-x')
  $('sound').setAttribute('aria-pressed', state.sound)
  $('tasks').replaceChildren()
  for (const task of visible.sort((a, b) => Number(!!a.done) - Number(!!b.done))) {
    const row = document.createElement('div')
    row.className = 'task' + (task.done ? ' done' : '')
    row.innerHTML = `<button role="checkbox" aria-checked="${!!task.done}"><span class="check">${task.done ? symbol('check') : ''}</span><span class="taskname"></span></button><button aria-label="编辑任务">${symbol('pencil')}</button>`
    row.querySelector('.taskname').textContent = task.title
    row.firstElementChild.onclick = () => {
      tick()
      toggleTask(state, day, task.id)
      save()
      if (task.done) {
        pop(780)
        world.show('yay', '完成啦！ +' + taskXP + ' 经验')
      }
    }
    row.lastElementChild.onclick = () => edit(task)
    $('tasks').append(row)
  }
  refreshIcons()
}
function tick() {
  const now = new Date()
  world?.setTime(now)
  $('time').textContent = now.toTimeString().slice(0, 5)
  $('date').textContent =
    now.getMonth() + 1 + '月' + now.getDate() + '日 周' + '日一二三四五六'[now.getDay()]
  if (dateKey(now) !== day) {
    day = dateKey(now)
    $('notice').hidden = true
    render()
  }
}

const modal = $('modal')
function show(title, html) {
  $('title').textContent = title
  $('body').innerHTML = html
  modal.showModal()
}
$('close').onclick = () => modal.close()
modal.onclick = (e) => {
  if (e.target !== modal) return
  const b = modal.getBoundingClientRect()
  if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) modal.close()
}
function edit(task) {
  show(
    task ? '编辑任务' : '新的待办',
    `<form><input aria-label="待办内容" placeholder="想做点什么？" maxlength="48" required autofocus><div class="row">${task ? '<button class="secondary danger" type="button" id="delete">删除</button>' : ''}<button class="primary">${task ? '保存' : '添加任务'}</button></div></form>`,
  )
  const input = modal.querySelector('input')
  input.value = task?.title || ''
  input.focus()
  modal.querySelector('form').onsubmit = (e) => {
    e.preventDefault()
    tick()
    if (!input.value.trim()) return
    if (task) task.title = input.value.trim()
    else addTask(state, day, input.value)
    save()
    modal.close()
    fold(false)
    pop()
    if (!task)
      Array.from($('tasks').querySelectorAll('.task:not(.done)'))
        .at(-1)
        ?.scrollIntoView({ block: 'nearest' })
  }
  if (task)
    $('delete').onclick = () => {
      task.deleted = true
      modal.close()
      notice('已删除待办', () => {
        task.deleted = false
        save()
      })
      save()
    }
}
function act(kind) {
  tick()
  if (kind === 'drink') {
    const key = day
    changeWater(day, 1)
    const cups = state.days[day].cups
    const met = cups === goal
    world.show('drink', met ? '八杯达成！' : '咕噜咕噜～')
    notice('第 ' + cups + ' 杯 · 健康 +' + waterXP, () => {
      changeWater(key, -1)
    })
    pop(470)
  } else if (kind === 'travel') {
    pop(330)
  } else if (kind === 'sea') {
    pop(560)
    world.show('yay', '听，海浪的声音～')
  } else if (kind === 'cat') {
    pop(880)
    world.show('cat', '小橘喜欢你！')
  } else if (kind === 'flower') {
    const left = goal - summary(state, day).cups
    world.show('yay', left > 0 ? '再喝 ' + left + ' 杯，小花就开啦' : '今天的花开啦！')
  } else if (kind === 'rest') {
    world.show('rest', '闭眼休息一会儿…', 15000)
    pop(270)
  } else world.show('yay', '今天也一起加油吧！')
}
function fold(collapse) {
  $('contents').hidden = collapse
  $('fold').setAttribute('aria-expanded', !collapse)
}
$('fold').onclick = () => fold(!$('contents').hidden)
$('add').onclick = $('new').onclick = $('write').onclick = () => edit()
$('water').onclick = $('drink').onclick = () => act('drink')
$('rest').onclick = () => act('rest')
$('sound').onclick = () => {
  state.sound = !state.sound
  save()
  pop()
}
$('hide').onclick = () => {
  const clean = document.body.classList.toggle('clean')
  $('hide').innerHTML = symbol(clean ? 'eye-off' : 'eye')
  $('hide').setAttribute('aria-label', clean ? '显示界面' : '隐藏界面')
  refreshIcons()
}
const row = (a, b) => `<div class="row">${a}<span>${b}</span></div>`
$('player').onclick = () => {
  const { xp, work, health, level, todayXP } = summary(state, day)
  show(
    state.name + ' 的成长',
    row('等级 ' + level, '距升级还有 ' + (100 - (xp % 100)) + ' 经验') +
      row('今日获得', todayXP + ' 经验') +
      row('健康 · 喝水', health + ' 经验') +
      row('行动 · 待办', work + ' 经验') +
      '<button class="link" id="history">查看日常记录</button>',
  )
  $('history').onclick = journal
}
function journal() {
  tick()
  const keys = new Set([day, ...Object.keys(state.days), ...state.tasks.map((t) => t.done).filter(Boolean)])
  show('日常记录', '')
  for (const key of [...keys].sort().reverse()) {
    const cups = state.days[key]?.cups || 0
    const tasks = state.tasks.filter((t) => t.done === key && !t.deleted)
    const section = document.createElement('section')
    section.innerHTML = row(key === day ? '今天' : key, cups + ' 杯水 · ' + tasks.length + ' 件完成')
    for (const task of tasks) {
      const p = document.createElement('p')
      p.textContent = '✓ ' + task.title
      section.append(p)
    }
    if (key === day && cups > 0) {
      const btn = document.createElement('button')
      btn.className = 'link'
      btn.textContent = '撤销今天的一杯'
      btn.onclick = () => {
        tick()
        if (key === day) changeWater(key, -1)
        $('notice').hidden = true
        journal()
      }
      section.append(btn)
    }
    $('body').append(section)
  }
}
$('log').onclick = journal
$('settings').onclick = () => {
  show(
    '小屋设置',
    `<form>角色昵称<p><input aria-label="角色昵称" maxlength="8" required></p><div class="row"><button class="primary">保存</button></div></form>
    <label class="row" for="music">背景音乐<input type="range" min="0" max="100" id="music"><output for="music" id="volume"></output></label>
    <p>拖动转动视角，滚轮缩放。点绿色的门出门，在小星球上点草地或小路散步，点红顶小屋回办公室。</p>
    <p>进度保存在${desktop ? '这台电脑' : '当前浏览器'}中。点击时钟查看每日记录。</p>`,
  )
  const music = $('music')
  music.value = state.musicVolume ?? 30
  $('volume').value = music.value + '%'
  music.oninput = () => {
    state.musicVolume = music.valueAsNumber
    $('volume').value = music.value + '%'
    syncMusic()
  }
  music.onchange = save
  const input = modal.querySelector('form input')
  input.value = state.name
  modal.querySelector('form').onsubmit = (e) => {
    e.preventDefault()
    if (!input.value.trim()) return
    state.name = input.value.trim()
    save()
    modal.close()
  }
}
let world
tick()
setInterval(tick, 10000)
window.addEventListener('focus', tick)
window.addEventListener('storage', (e) => {
  if (!desktop && e.key === key && e.newValue) {
    state = JSON.parse(e.newValue)
    modal.close()
    $('notice').hidden = true
    render()
  }
})
render()
try {
  world = runWorld($('room'), act)
  world.grow(summary(state, day).cups, goal)
} catch (err) {
  console.error(err)
  world = { show() {}, reset() {}, grow() {}, setTime() {} }
  show('小屋暂时无法显示', '<p>请使用支持 WebGL 2 的浏览器并开启硬件加速。喝水和待办仍然可以使用。</p>')
}
$('reset').onclick = () => world.reset()
