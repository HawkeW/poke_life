// Install listeners before starting asynchronous save initialization: Android
// can enter the background while the first snapshot is still being read.
export function startRoomLifecycle(
  init: () => Promise<void>,
  tick: () => void,
  sync?: (active: boolean) => Promise<void>,
) {
  function visibility() {
    tick()
    void sync?.(!document.hidden).catch(() => {})
  }
  document.addEventListener('visibilitychange', visibility)
  window.addEventListener('focus', tick)
  const clock = window.setInterval(tick, 10000)
  visibility()
  return {
    ready: init(),
    stop() {
      window.clearInterval(clock)
      window.removeEventListener('focus', tick)
      document.removeEventListener('visibilitychange', visibility)
    },
  }
}
