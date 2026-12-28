const $ = (id) => document.getElementById(id)
const { invoke } = window.__TAURI__.core
const { listen } = window.__TAURI__.event
const pet = $('pet')
let until = 0,
  pose = 0,
  frame = 0
function draw(n) {
  pet.style.backgroundPosition = ((n % 4) * 100) / 3 + '% ' + Math.floor(n / 4) * 50 + '%'
}
function react(text, n = 10, ms = 2200) {
  $('bubble').textContent = text
  $('bubble').hidden = false
  pose = n
  until = Date.now() + ms
  draw(n)
}
function animate() {
  if (Date.now() < until) {
    draw(pose)
    return
  }
  $('bubble').hidden = true
  draw(frame++ % 8)
}

let animation
function syncAnimation() {
  clearInterval(animation)
  if (!document.hidden) animation = setInterval(animate, 125)
}
document.addEventListener('visibilitychange', syncAnimation)
syncAnimation()
let drag
pet.onpointerdown = (e) => {
  if (e.button !== 0) return
  drag = [e.screenX, e.screenY]
  pet.setPointerCapture(e.pointerId)
}
pet.onpointermove = (e) => {
  if (!drag || Math.hypot(e.screenX - drag[0], e.screenY - drag[1]) < 4) return
  drag = null
  pet.releasePointerCapture(e.pointerId)
  invoke('drag_pet').catch(() => react('拖动失败，请重试'))
}
pet.onpointerup =
  pet.onpointercancel =
  pet.onlostpointercapture =
    () => {
      drag = null
    }
pet.onclick = () => react('今天也一起加油吧！')
pet.ondblclick = $('room').onclick = () => invoke('open_room').catch(() => react('小屋打开失败'))
document.oncontextmenu = (e) => {
  e.preventDefault()
  react('闭眼休息一下～', 9, 15000)
}
const today = () => {
  const d = new Date()
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-')
}
let day = today()
function update(n) {
  $('count').textContent = n + ' / 8'
}
async function refresh() {
  const state = await invoke('snapshot')
  day = today()
  update(state.days[day]?.cups || 0)
}
$('cup').onclick = () =>
  invoke('water', { day: today(), id: crypto.randomUUID(), delta: 1 }).catch(() =>
    react('打卡失败，请重试'),
  )
listen('water-changed', ({ payload: p }) => {
  if (p.day !== today()) return
  day = p.day
  update(p.cups)
  if (p.delta > 0) react(p.cups === 8 ? '八杯达成！' : '咕噜～ 第 ' + p.cups + ' 杯', 8)
})
  .then(refresh)
  .catch(() => react('无法读取本机存档'))
listen('drink-reminder', () => react('喝口水，歇一歇吧', 8, 15000))
setInterval(() => {
  if (today() !== day) refresh()
}, 15000)
window.addEventListener('focus', refresh)
