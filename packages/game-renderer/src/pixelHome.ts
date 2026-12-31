import { actionForMode, loadAppearance, paintPerson, type Appearance, type AvatarAction, type LoadedAppearance } from './appearance'
import type { Interaction, runWorld } from './index'

// Both preview and the real home use the same inert resources and behavior adapter.
export function paintHome(ctx: CanvasRenderingContext2D, loaded: LoadedAppearance, action: AvatarAction, seconds: number) {
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(loaded.roomImage, 0, 0, 480, 270)
  const anchor = loaded.room.anchors[action === 'drink' || action === 'wave' || action === 'yay' || action === 'stretch' || action === 'cat' ? 'idle' : action]
  const x = anchor[0] * 480 + (action === 'walk' ? Math.sin(seconds * .65) * 62 : 0)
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
  let outdoor: ReturnType<typeof runWorld> | undefined
  let outdoorCanvas: HTMLCanvasElement | undefined
  let growth = 0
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
    button.className = 'spot pixel-spot ' + kind
    button.style.cssText = 'width:auto;height:auto;padding:5px 9px;font-size:12px;white-space:nowrap;border-radius:12px;background:#fffbebdd;color:#71523b;'
    button.textContent = label
    button.setAttribute('aria-label', label)
    button.onclick = async () => {
      if (kind === 'exit') {
        const { runWorld } = await import('./index')
        if (disposed || outside) return
        outside = true
        resize()
        outdoorCanvas = document.createElement('canvas')
        outdoorCanvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;'
        canvas.after(outdoorCanvas)
        outdoor = runWorld(outdoorCanvas, act, () => {
          outdoor?.dispose();outdoor = undefined
          outdoorCanvas?.remove();outdoorCanvas = undefined
          outside = false;back.hidden = true
          document.body.classList.remove('outdoors','travelling')
          document.querySelector<HTMLElement>('#veil')!.style.opacity = '0'
          resize()
        })
        outdoor.goOutside()
      }
      else act(kind)
    }
    hotspotRoot.append(button)
    spots.push(button)
    return { button, x, y, kind }
  }
  const markers = [marker('喝水', 125, 157, 'drink'), marker('摸摸小橘', 302, 228, 'cat'), marker('出门 ↗', 450, 242, 'exit'), marker('水滴纪念', 180, 166, 'souvenir'), marker('今日小花', 343, 147, 'flower')]
  function resize() {
    canvas.width = Math.round(innerWidth * Math.min(devicePixelRatio, 2))
    canvas.height = Math.round(innerHeight * Math.min(devicePixelRatio, 2))
    scale = Math.min(innerWidth / 480, (innerHeight - 135) / 270) * zoom
    offsetX = (innerWidth - 480*scale)/2
    offsetY = Math.max(75, (innerHeight - 270*scale)/2)
    for (const m of markers) {
      const desk = loaded?.room.furniture.find(f => f.id === 'official.desk')
      const x = desk && (m.kind === 'drink' || m.kind === 'souvenir') ? desk.anchor[0]*480 + (m.kind === 'drink' ? 48 : 103) : m.x
      const y = desk && (m.kind === 'drink' || m.kind === 'souvenir') ? desk.anchor[1]*270-42 : m.y
      let left = Math.max(35,Math.min(innerWidth-40,offsetX + x*scale))
      if (m.kind === 'souvenir') left = Math.max(left,parseFloat(markers[0].button.style.left)+80)
      m.button.style.left = `${Math.min(innerWidth-40,left)}px`
      m.button.style.top = `${offsetY + y*scale}px`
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
    const furniture = loaded?.room.furniture.find(f => Math.abs(x-f.anchor[0]*480)<65 && Math.abs(y-f.anchor[1]*270)<70)
    if (furniture?.id === 'official.sofa') { action = 'rest'; until = performance.now()+15000 }
    else if (furniture?.id === 'official.desk') { action = 'work'; until = performance.now()+15000 }
    else { action = 'walk'; until = performance.now()+8000 }
  }
  canvas.addEventListener('pointerup', click)
  let animation = 0, prev = 0
  function frame(now: number) {
    animation = requestAnimationFrame(frame)
    if (document.hidden || outside || now-prev < 1000/12) return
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
      if (!outside && action === 'cat' && now < until) {
        const [sw,sh] = loaded.room.size
        context.drawImage(loaded.roomImage,200/480*sw,204/270*sh,38/480*sw,24/270*sh,282,204,38,24)
        context.drawImage(loaded.roomImage,282/480*sw,204/270*sh,38/480*sw,24/270*sh,282,204-Math.abs(Math.sin(now/180))*3,38,24)
        context.fillStyle = '#ed967e'
        context.font = '12px sans-serif'
        context.fillText('♡',304,202-Math.sin(now/180)*3)
      }
      if (!outside) {
        context.fillStyle = '#477c4d'
        context.fillRect(342,144-growth*20,2,growth*20+4)
        if (growth > 0) {
          context.fillRect(336,139-growth*12,7,3)
          context.fillRect(344,133-growth*12,7,3)
        }
        if (growth >= 1) {
          context.fillStyle = '#f6bf80'
          for (const [x,y] of [[338,121],[345,121],[342,117],[342,125]]) context.fillRect(x,y,5,5)
          context.fillStyle = '#f9e8a0';context.fillRect(342,121,4,4)
        }
      }
    }
    context.restore()
    if (now >= until) hint.hidden = true
  }
  animation = requestAnimationFrame(frame)
  return {
    async setAppearance(value: Appearance) {
      const request = ++revision
      const next = await loadAppearance(value)
      if (!disposed && request === revision) { loaded = next;resize() }
      return next.warning
    },
    dispose() {
      disposed = true;revision++
      outdoor?.dispose();outdoorCanvas?.remove()
      cancelAnimationFrame(animation)
      clearTimeout(giftTimer)
      window.removeEventListener('resize',resize)
      canvas.removeEventListener('pointerup',click)
      back.onclick = null
      spots.forEach((s) => s.remove())
    },
    setTime(date: Date) { void date },
    grow(cups: number, goal: number) { growth = Math.max(0,Math.min(1,cups/Math.max(1,goal))) },
    ownGift() { gift = true; resize() },
    deliver(done: () => void) { clearTimeout(giftTimer); giftTimer = setTimeout(() => {gift = true; resize();done()}, reduced ? 0 : 900) },
    reset() { if (outdoor) { outdoor.reset(); return }; zoom = 1; resize() },
    show(mode: string, message: string, duration = 2200) {
      if (outdoor) return outdoor.show(mode,message,duration)
      action = mode;until = performance.now()+duration
      hint.textContent = message;hint.hidden = false
      const current = until
      return () => { if (current === until) { until = 0; hint.hidden = true } }
    },
  }
}
