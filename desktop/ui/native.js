// Loaded only by the packaged room, before its module runs.
{
  const { invoke } = window.__TAURI__.core
  const { listen } = window.__TAURI__.event
  let pending = Promise.resolve()
  window.pokeStore = {
    async read(onChange) {
      await listen('water-changed', ({ payload }) => onChange(payload))
      return invoke('snapshot')
    },
    save({ tasks, name, sound, musicVolume }) {
      const update = { tasks: structuredClone(tasks), name, sound, volume: musicVolume }
      // Preserve edit order through rapid changes in the room.
      const result = pending.then(() => invoke('save_room', update))
      pending = result.catch(() => {})
      return result
    },
    drink(day, delta) {
      return invoke('water', { id: crypto.randomUUID(), day, delta })
    },
  }
}
