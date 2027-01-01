import type { Appearance, RendererId } from '@poke-life/contracts'

// Both renderers answer the same behaviour interface, so the room can switch
// between them without the behaviour logic forking. Every renderer (3D world or
// 2D pixel home) is consumed only through this adapter.
export type WorldAdapter = {
  readonly renderer: RendererId
  // Applies a selection and returns a warning when the pack cannot be drawn.
  // A failure must keep the last usable picture instead of blanking the room.
  setAppearance(value: Appearance): Promise<string>
  show(mode: string, message: string, duration?: number): (() => void) | void
  grow(cups: number, goal: number): void
  ownGift(owned?: boolean): void
  deliver(done: () => void): void
  reset(): void
  setTime(date: Date): void
  goOutside(): void
  dispose(): void
}
