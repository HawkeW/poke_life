import { afterEach, expect, test, vi } from 'vitest'
import { startRoomLifecycle } from './lifecycle'

afterEach(() => vi.unstubAllGlobals())

test('foreground tracking starts before delayed initialization and follows background and resume', async () => {
  const events = new EventTarget()
  const doc = {
    hidden: true,
    addEventListener: events.addEventListener.bind(events),
    removeEventListener: events.removeEventListener.bind(events),
  }
  vi.stubGlobal('document', doc)
  vi.stubGlobal('window', {
    setInterval: () => 1,
    clearInterval: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })
  let finish = () => {}
  const init = new Promise<void>((resolve) => {
    finish = resolve
  })
  const sync = vi.fn<(active: boolean) => Promise<void>>(async () => {})
  const lifecycle = startRoomLifecycle(() => init, vi.fn(), sync)
  expect(sync).toHaveBeenLastCalledWith(false)
  doc.hidden = false
  events.dispatchEvent(new Event('visibilitychange'))
  expect(sync).toHaveBeenLastCalledWith(true)
  doc.hidden = true
  events.dispatchEvent(new Event('visibilitychange'))
  expect(sync).toHaveBeenLastCalledWith(false)
  finish()
  await lifecycle.ready
  expect(sync).toHaveBeenLastCalledWith(false)
  doc.hidden = false
  events.dispatchEvent(new Event('visibilitychange'))
  expect(sync).toHaveBeenLastCalledWith(true)
  lifecycle.stop()
  const count = sync.mock.calls.length
  events.dispatchEvent(new Event('visibilitychange'))
  expect(sync).toHaveBeenCalledTimes(count)
})
