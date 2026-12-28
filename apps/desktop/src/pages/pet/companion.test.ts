import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { createCompanion, greeting } from './companion'

beforeEach(() => {
  vi.useFakeTimers()
})
afterEach(() => {
  vi.clearAllTimers()
  vi.useRealTimers()
})

test('the eighth cup transitions once from drinking to celebrating', () => {
  const pet = createCompanion()
  pet.visible(true)
  pet.sip(8)
  expect(pet.pose.value).toBe('drink')
  vi.advanceTimersByTime(1250)
  expect(pet.pose.value).toBe('yay')
  vi.advanceTimersByTime(2500)
  expect(pet.pose.value).toBe('type')
  pet.sip(9)
  vi.advanceTimersByTime(1250)
  expect(pet.pose.value).toBe('drink')
})
test('rest is uninterrupted by task completion and may be stopped early', () => {
  const pet = createCompanion()
  pet.visible(true)
  pet.rest()
  pet.celebrate()
  vi.advanceTimersByTime(9000)
  expect(pet.seconds.value).toBe(6)
  pet.rest()
  expect(pet.seconds.value).toBe(0)
  pet.rest()
  vi.advanceTimersByTime(15000)
  expect(pet.pose.value).toBe('stretch')
  pet.celebrate()
  expect(pet.pose.value).toBe('yay')
})
test('hidden pets stop scheduling, including any pending celebration', () => {
  const pet = createCompanion()
  pet.visible(true)
  pet.sip(8)
  pet.visible(false)
  pet.celebrate()
  expect(vi.getTimerCount()).toBe(0)
  expect(pet.bubble.value).toBe('')
  expect(greeting(7)).not.toEqual(greeting(22))
})
