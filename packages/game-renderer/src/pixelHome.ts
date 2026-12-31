import { actionForMode, loadAppearance, paintPerson, type Appearance, type AvatarAction, type LoadedAppearance } from './appearance'
import type { Interaction } from './index'

// Both preview and the real home use the same inert resources and behavior adapter.
export function paintHome(ctx: CanvasRenderingContext2D, loaded: LoadedAppearance, action: AvatarAction, seconds: number) {
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(loaded.roomImage, 0, 0, 480, 270)
  const anchor = loaded.room.anchors[action]
  const x = action === 'walk' ? 230 + Math.sin(seconds * .65) * 62 : anchor[0] * 480
  paintPerson(ctx, loaded, action, seconds, x, anchor[1] * 270, 104, action === 'walk' && Math.cos(seconds * .65) < 0)
  for (const furniture of loaded.room.furniture) {
    if (!furniture.occludes) continue
    const [x, y, w, h] = furniture.rect
    const [sw, sh] = loaded.room.size
    ctx.drawImage(loaded.roomImage, x*sw, y*sh, w*sw, h*sh, x*480, y*270, w*480, h*270)
  }
}
export function runPixelHome(canvas: HTMLCanvasElement, act: (kind: Interaction) => void) {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法启动像素小屋')
  const context = ctx
  let loaded: LoadedAppearance | undefined
  let revision = 0, disposed = false, action = '', until = 0, gift = false, outside = false
  let offsetX = 0, offsetY = 0, scale = 1, zoom = 1
  const hint = document.querySelector<HTMLElement>('#speech')!
  const back = document.querySelector<HTMLButtonElement>('#back')!
  const hotspotRoot = document.querySelector<HTMLElement>('#hotspots')!
  const spots: HTMLButtonElement[] = []
  let giftTimer: ReturnType<typeof setTimeout> | undefined
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches
  function marker(label: string, x: number, y: number, kind: Interaction) {
    const button = document.createElement('button')
    button.className = 'spot'
    button.textContent = label
    button.setAttribute('aria-label', label)
    button.onclick = () => {
      if (kind === 'exit') { outside = true; back.hidden = false; act('travel'); resize() }
      else act(kind)
    }
    hotspotRoot.append(button)
    spots.push(button)
    return { button, x, y, kind }
  }
  const markers = [marker('喝水', 125, 157, 'drink'), marker('摸摸小橘', 302, 228, 'cat'), marker('出门 ↗', 450, 242, 'exit'), marker('水滴纪念', 105, 166, 'souvenir')]
  function resize() {
    canvas.width = Math.round(innerWidth * Math.min(devicePixelRatio, 2))
    canvas.height = Math.round(innerHeight * Math.min(devicePixelRatio, 2))
    scale = Math.min(innerWidth / 480, (innerHeight - 135) / 270) * zoom
    offsetX = (innerWidth - 480*scale)/2
    offsetY = Math.max(75, (innerHeight - 270*scale)/2)
    for (const m of markers) {
      m.button.style.left = `${offsetX + m.x*scale}px`
      m.button.style.top = `${offsetY + m.y*scale}px`
      m.button.hidden = outside || (m.kind === 'souvenir' && !gift)
    }
    hint.style.left = `${offsetX + 220*scale}px`
    hint.style.top = `${offsetY + 90*scale}px`
  }
  back.onclick = () => { outside = false; back.hidden = true; resize() }
  resize()
  window.addEventListener('resize', resize)
  const click = (e: PointerEvent) => {
    const x = (e.clientX-offsetX)/scale, y = (e.clientY-offsetY)/scale
    if (outside) { act('walk'); return }
    if (x > 330 && y > 135 && y < 225) { action = 'rest'; until = performance.now()+15000 }
    else if (x < 145 && y > 115 && y < 240) { action = 'work'; until = performance.now()+15000 }
    else { action = 'walk'; until = performance.now()+8000 }
  }
  canvas.addEventListener('pointerup', click)
  let animation = 0, prev = 0
  function frame(now: number) {
    animation = requestAnimationFrame(frame)
    if (document.hidden || now-prev < 1000/12) return
    prev = now
    const ratio = Math.min(devicePixelRatio, 2)
    context.setTransform(ratio,0,0,ratio,0,0)
    context.fillStyle = outside ? '#9cb7af' : '#ead9c7'
    context.fillRect(0,0,innerWidth,innerHeight)
    context.save()
    context.translate(offsetX,offsetY)
    context.scale(scale,scale)
    if (loaded) {
      if (outside) {
        context.fillStyle = '#638c6a';context.fillRect(0,80,480,190)
        context.fillStyle = '#f1d29c';context.fillRect(40,90,100,95)
        context.fillStyle = '#9b5b4e';context.beginPath();context.moveTo(30,90);context.lineTo(90,40);context.lineTo(150,90);context.fill()
        paintPerson(context,loaded,'walk',reduced ? 0 : now/1000,240,220,104)
      } else paintHome(context, loaded, actionForMode(now < until ? action : 'type'), reduced ? 0 : now/1000)
      if (gift && !outside) { context.fillStyle='#8bd0d1';context.fillRect(102,157,5,8) }
    }
    context.restore()
    if (now >= until) hint.hidden = true
  }
  animation = requestAnimationFrame(frame)
  return {
    async setAppearance(value: Appearance) {
      const request = ++revision
      const next = await loadAppearance(value)
      if (!disposed && request === revision) loaded = next
      return next.warning
    },
    dispose() {
      disposed = true;revision++
      cancelAnimationFrame(animation)
      clearTimeout(giftTimer)
      window.removeEventListener('resize',resize)
      canvas.removeEventListener('pointerup',click)
      back.onclick = null
      spots.forEach((s) => s.remove())
    },
    setTime(date: Date) { void date },
    grow(cups: number, goal: number) { void cups; void goal },
    ownGift() { gift = true; resize() },
    deliver(done: () => void) { clearTimeout(giftTimer); giftTimer = setTimeout(() => {gift = true; resize();done()}, reduced ? 0 : 900) },
    reset() { zoom = 1; resize() },
    show(mode: string, message: string, duration = 2200) {
      action = mode;until = performance.now()+duration
      hint.textContent = message;hint.hidden = false
      const current = until
      return () => { if (current === until) { until = 0; hint.hidden = true } }
    },
  }
}
