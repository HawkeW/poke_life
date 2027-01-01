import {
  actionForMode,
  loadAppearance,
  paintPerson,
  type Appearance,
  type AvatarAction,
  type LoadedAppearance,
} from './appearance'
import { interactionFor, type FurnitureSlotDef, type PackRegistry } from './packs'
import type { WorldAdapter } from './adapter'
import type { Interaction } from './index'

const SPOT_KINDS: Interaction[] = ['drink', 'cat', 'exit', 'souvenir', 'flower']

type Spot = {
  button: HTMLButtonElement
  kind: Interaction
  x: number
  y: number
  show: () => boolean
}

function drawLayers(ctx: CanvasRenderingContext2D, loaded: LoadedAppearance, order: 'back' | 'front') {
  for (const layer of loaded.layers ?? []) {
    if (layer.order !== order) continue
    ctx.drawImage(layer.image, 0, 0, 480, 270)
  }
}

// Both preview and the real home use the same inert resources and behavior adapter.
export function paintHome(
  ctx: CanvasRenderingContext2D,
  loaded: LoadedAppearance,
  action: AvatarAction,
  seconds: number,
) {
  ctx.imageSmoothingEnabled = false
  ctx.drawImage(loaded.roomImage, 0, 0, 480, 270)
  drawLayers(ctx, loaded, 'back')
  const anchor =
    loaded.room.anchors[
      action === 'drink' ||
      action === 'wave' ||
      action === 'yay' ||
      action === 'stretch' ||
      action === 'cat'
        ? 'idle'
        : action
    ]
  // The cat is painted into the room. Bring the reaching hand to its head
  // without lifting a rectangular copy of the floor and sofa over the sprite.
  const cat =
    action === 'cat' && loaded.sprite.renderers['2d']?.clips.cat
      ? loaded.room.furniture.find((f) => f.kind === 'cat')
      : undefined
  const left = cat ? cat.anchor[0] < 0.5 : action === 'walk' && Math.cos(seconds * 0.65) < 0
  const x = cat
    ? cat.anchor[0] * 480 + (left ? 46 : -46)
    : anchor[0] * 480 + (action === 'walk' ? Math.sin(seconds * 0.65) * 62 : 0)
  const y = cat ? Math.min(270, cat.anchor[1] * 270 + 8) : anchor[1] * 270
  paintPerson(ctx, loaded, action, seconds, x, y, 104, left)
  drawLayers(ctx, loaded, 'front')
  // Foreground occlusion comes from each furniture slot's normalized rect; no id is hardcoded.
  const room2d = loaded.variant.renderers['2d']!
  for (const furniture of loaded.room.furniture) {
    const rect = furniture.renderers['2d']?.rect
    if (!furniture.occludes || !rect) continue
    const [x, y, w, h] = rect
    if (w <= 0 || h <= 0) continue
    const [sw, sh] = room2d.size
    ctx.drawImage(loaded.roomImage, x * sw, y * sh, w * sw, h * sh, x * 480, y * 270, w * 480, h * 270)
  }
}

export function runPixelHome(
  canvas: HTMLCanvasElement,
  act: (kind: Interaction) => void,
  registry?: PackRegistry,
): WorldAdapter {
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('无法启动像素小屋')
  canvas.dataset.renderer = '2d'
  const context = ctx
  let loaded: LoadedAppearance | undefined
  let outdoor: WorldAdapter | undefined
  let outdoorCanvas: HTMLCanvasElement | undefined
  let growth = 0
  let revision = 0,
    disposed = false,
    action = '',
    until = 0,
    gift = false,
    outside = false
  let offsetX = 0,
    offsetY = 0,
    scale = 1,
    zoom = 1
  const hint = document.querySelector<HTMLElement>('#speech')!
  const back = document.querySelector<HTMLButtonElement>('#back')!
  const hotspotRoot = document.querySelector<HTMLElement>('#hotspots')!
  let spots: Spot[] = []
  let giftTimer: ReturnType<typeof setTimeout> | undefined
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches

  function furnitureForSlot(
    manifest: LoadedAppearance['pack']['manifest'],
    slotId?: string,
  ): FurnitureSlotDef | undefined {
    if (!slotId || !loaded) return undefined
    for (const room of manifest.rooms) {
      const found = room.furniture.find((f) => f.id === slotId)
      if (found) return found
    }
    return undefined
  }

  // Hotspot labels and their slots come from the pack interactions. A furniture
  // slot provides the normalized anchor; scene interactions use their own anchor.
  function rebuildSpots() {
    for (const spot of spots) spot.button.remove()
    spots = []
    if (!loaded) return
    for (const kind of SPOT_KINDS) {
      const interaction = interactionFor(loaded.pack.manifest, kind)
      if (!interaction) continue
      const furniture = furnitureForSlot(loaded.pack.manifest, interaction.slot)
      const anchor = furniture?.anchor ?? interaction.anchor ?? [0.5, 0.5]
      const button = document.createElement('button')
      button.className = 'spot pixel-spot ' + kind
      button.style.cssText =
        'width:auto;height:auto;padding:5px 9px;font-size:12px;white-space:nowrap;border-radius:12px;background:#fffbebdd;color:#71523b;'
      button.textContent = kind === 'exit' ? interaction.label + ' ↗' : interaction.label
      button.setAttribute('aria-label', interaction.label)
      button.onclick = async () => {
        if (kind === 'exit') await goOutside()
        else act(kind)
      }
      hotspotRoot.append(button)
      spots.push({
        button,
        kind,
        x: anchor[0] * 480 + (kind === 'drink' ? 40 : 0),
        y: anchor[1] * 270 - (kind === 'cat' ? 53 : kind === 'flower' ? 40 : 28),
        show: () => (kind === 'souvenir' ? gift : true),
      })
    }
  }

  // The 2D home opens the same 3D planet as the 3D home, so 出门 behaves alike.
  async function goOutside() {
    const { runWorld } = await import('./index')
    if (disposed || outside) return
    outside = true
    resize()
    outdoorCanvas = document.createElement('canvas')
    outdoorCanvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;'
    canvas.after(outdoorCanvas)
    outdoor = runWorld(
      outdoorCanvas,
      act,
      () => {
        outdoor?.dispose()
        outdoor = undefined
        outdoorCanvas?.remove()
        outdoorCanvas = undefined
        outside = false
        back.hidden = true
        back.onclick = () => {
          outside = false
          back.hidden = true
          resize()
        }
        document.body.classList.remove('outdoors', 'travelling')
        document.querySelector<HTMLElement>('#veil')!.style.opacity = '0'
        resize()
      },
      { registry },
    )
    void outdoor.setAppearance(
      loaded?.selection ?? {
        version: 2,
        renderer: '3d',
        person: 'official.sunny',
        style: 'official.a2',
        room: 'official.sunset',
      },
    )
    outdoor.goOutside()
  }

  function resize() {
    canvas.width = Math.round(innerWidth * Math.min(devicePixelRatio, 2))
    canvas.height = Math.round(innerHeight * Math.min(devicePixelRatio, 2))
    scale = Math.min(innerWidth / 480, (innerHeight - 135) / 270) * zoom
    offsetX = (innerWidth - 480 * scale) / 2
    offsetY = Math.max(75, (innerHeight - 270 * scale) / 2)
    for (const spot of spots) {
      const left = Math.max(35, Math.min(innerWidth - 40, offsetX + spot.x * scale))
      spot.button.style.left = `${left}px`
      spot.button.style.top = `${offsetY + spot.y * scale}px`
      spot.button.hidden = outside || !spot.show()
    }
    hint.style.left = `${offsetX + 220 * scale}px`
    hint.style.top = `${offsetY + 90 * scale}px`
  }
  back.onclick = () => {
    outside = false
    back.hidden = true
    resize()
  }
  resize()
  window.addEventListener('resize', resize)
  const click = (e: PointerEvent) => {
    const x = (e.clientX - offsetX) / scale,
      y = (e.clientY - offsetY) / scale
    if (outside) {
      act('walk')
      return
    }
    const hit = loaded?.room.furniture.find(
      (f) => Math.abs(x - f.anchor[0] * 480) < 65 && Math.abs(y - f.anchor[1] * 270) < 70,
    )
    if (hit?.kind === 'sofa' || hit?.kind === 'bed') {
      action = 'rest'
      until = performance.now() + 15000
    } else if (hit?.kind === 'desk') {
      action = 'work'
      until = performance.now() + 15000
    } else {
      action = 'walk'
      until = performance.now() + 8000
    }
  }
  canvas.addEventListener('pointerup', click)
  let animation = 0,
    prev = 0
  function frame(now: number) {
    animation = requestAnimationFrame(frame)
    if (document.hidden || outside || now - prev < 1000 / 12) return
    prev = now
    const ratio = Math.min(devicePixelRatio, 2)
    context.setTransform(ratio, 0, 0, ratio, 0, 0)
    context.fillStyle = outside ? '#9cb7af' : '#ead9c7'
    context.fillRect(0, 0, innerWidth, innerHeight)
    context.save()
    context.translate(offsetX, offsetY)
    context.scale(scale, scale)
    if (loaded) {
      if (outside) {
        context.fillStyle = '#638c6a'
        context.fillRect(0, 80, 480, 190)
        context.fillStyle = '#f1d29c'
        context.fillRect(40, 90, 100, 95)
        context.fillStyle = '#9b5b4e'
        context.beginPath()
        context.moveTo(30, 90)
        context.lineTo(90, 40)
        context.lineTo(150, 90)
        context.fill()
        paintPerson(context, loaded, 'walk', reduced ? 0 : now / 1000, 240, 220, 104)
      } else
        paintHome(context, loaded, actionForMode(now < until ? action : 'type'), reduced ? 0 : now / 1000)
      if (gift && !outside) {
        const slot = loaded.room.furniture.find((f) => f.kind === 'souvenir')
        const x = (slot?.anchor[0] ?? 0.375) * 480,
          y = (slot?.anchor[1] ?? 0.6) * 270
        context.fillStyle = '#8bd0d1'
        context.fillRect(x - 7, y + 12, 5, 8)
      }
      if (!outside && action === 'cat' && now < until) {
        const slot = loaded.room.furniture.find((f) => f.kind === 'cat')
        if (slot) {
          const cx = slot.anchor[0] * 480,
            cy = slot.anchor[1] * 270
          context.fillStyle = '#ed967e'
          context.font = '12px sans-serif'
          context.fillText('♡', cx - 4, cy - 38 - (reduced ? 0 : Math.sin(now / 180) * 3))
        }
      }
      if (!outside) {
        const plant = loaded.room.furniture.find((f) => f.kind === 'plant')
        if (plant) {
          const x = plant.anchor[0] * 480,
            y = plant.anchor[1] * 270
          context.fillStyle = '#477c4d'
          context.fillRect(x + 1, y - growth * 20, 2, growth * 20 + 4)
          if (growth > 0) {
            context.fillRect(x - 5, y - 5 - growth * 12, 7, 3)
            context.fillRect(x + 3, y - 11 - growth * 12, 7, 3)
          }
          if (growth >= 1) {
            context.fillStyle = '#f6bf80'
            for (const [px, py] of [
              [-3, -14],
              [4, -14],
              [1, -18],
              [1, -10],
            ])
              context.fillRect(x + px - 1, y + py, 5, 5)
            context.fillStyle = '#f9e8a0'
            context.fillRect(x, y - 15, 4, 4)
          }
        }
      }
    }
    context.restore()
    if (now >= until) hint.hidden = true
  }
  animation = requestAnimationFrame(frame)
  return {
    renderer: '2d' as const,
    goOutside,
    async setAppearance(value: Appearance) {
      const request = ++revision
      const next = await loadAppearance(value, registry)
      if (!disposed && request === revision) {
        loaded = next
        canvas.dataset.pack = next.pack.id
        canvas.dataset.person = next.selection.person
        canvas.dataset.style = next.selection.style
        canvas.dataset.room = next.selection.room
        rebuildSpots()
        resize()
      }
      return next.warning
    },
    dispose() {
      disposed = true
      revision++
      outdoor?.dispose()
      outdoorCanvas?.remove()
      cancelAnimationFrame(animation)
      clearTimeout(giftTimer)
      window.removeEventListener('resize', resize)
      canvas.removeEventListener('pointerup', click)
      back.onclick = null
      back.hidden = true
      document.body.classList.remove('outdoors', 'travelling')
      spots.forEach((s) => s.button.remove())
      spots = []
    },
    setTime(date: Date) {
      void date
    },
    grow(cups: number, goal: number) {
      growth = Math.max(0, Math.min(1, cups / Math.max(1, goal)))
    },
    ownGift(owned = true) {
      gift = owned
      resize()
    },
    deliver(done: () => void) {
      clearTimeout(giftTimer)
      gift = false
      resize()
      giftTimer = setTimeout(
        () => {
          gift = true
          resize()
          done()
        },
        reduced ? 0 : 900,
      )
    },
    reset() {
      if (outdoor) {
        outdoor.reset()
        return
      }
      zoom = 1
      resize()
    },
    show(mode: string, message: string, duration = 2200) {
      if (outdoor) return outdoor.show(mode, message, duration)
      action = mode
      until = performance.now() + duration
      hint.textContent = message
      hint.hidden = false
      const current = until
      return () => {
        if (current === until) {
          until = 0
          hint.hidden = true
        }
      }
    },
  } satisfies WorldAdapter
}
