// Suppress the trailing tap after either finger leaves a pinch.
export function pinch() {
  const points = new Map<number, { x: number; y: number }>()
  let anchor: number | undefined
  let scale = 1
  function distance() {
    const [a, b] = points.values()
    return Math.max(1, Math.hypot(a.x - b.x, a.y - b.y))
  }
  return {
    down(id: number, x: number, y: number, zoom: number) {
      points.set(id, { x, y })
      if (points.size === 2) {
        anchor = distance()
        scale = zoom
      }
      return points.size > 1
    },
    move(id: number, x: number, y: number) {
      if (!points.has(id)) return
      points.set(id, { x, y })
      if (points.size === 2 && anchor !== undefined)
        return Math.min(1.6, Math.max(0.77, (scale * distance()) / anchor))
    },
    up(id: number) {
      points.delete(id)
      const wasPinching = anchor !== undefined
      if (!points.size) anchor = undefined
      return wasPinching
    },
    get active() {
      return anchor !== undefined
    },
  }
}
