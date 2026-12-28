import { expect, test } from 'vitest'
import { pinch } from '../src/pinch'
test('pinch clamps zoom and consumes both pointer releases without a scene interaction', () => {
  const g = pinch()
  expect(g.down(1, 0, 0, 1)).toBe(false)
  g.move(1, 10, 0)
  expect(g.down(2, 110, 0, 1)).toBe(true)
  expect(g.move(2, 140, 0)).toBeCloseTo(1.3)
  expect(g.move(2, 410, 0)).toBe(1.6)
  expect(g.move(1, 409, 0)).toBe(0.77)
  expect(g.up(2)).toBe(true)
  expect(g.up(1)).toBe(true)
  g.down(3, 1, 1, 1)
  expect(g.up(3)).toBe(false)
})
