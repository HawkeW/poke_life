import { expect, test, vi } from 'vitest'
import { presentationOwner } from './presentation'
test('skip and normal completion are idempotent and cannot end a newer reward or unrelated hint', () => {
  const own = presentationOwner(),
    first = vi.fn(),
    next = vi.fn(),
    hint = vi.fn()
  const skip = own(first)
  skip()
  skip()
  expect(first).toHaveBeenCalledTimes(1)
  const finishNext = own(next)
  skip()
  expect(next).not.toHaveBeenCalled()
  const finishHint = own(hint)
  finishNext()
  expect(hint).not.toHaveBeenCalled()
  finishHint()
  finishHint()
  expect(hint).toHaveBeenCalledTimes(1)
})
