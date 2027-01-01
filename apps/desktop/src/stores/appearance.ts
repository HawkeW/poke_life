import { ref } from 'vue'
import { defaultAppearance, type Appearance } from '@poke-life/contracts'
import { appearancePreferences, onAppearanceChanged } from '../services/native'

export const appearance = ref<Appearance>({ ...defaultAppearance })
let connecting: Promise<void> | undefined
export function connectAppearance() {
  connecting ??= (async () => {
    // Subscribe before reading so a save from another window cannot be missed.
    let revision = 0
    await onAppearanceChanged((value) => {
      revision++
      appearance.value = value
    })
    const before = revision
    const value = await appearancePreferences()
    if (before === revision) appearance.value = value
  })().catch((error: unknown) => {
    connecting = undefined
    throw error
  })
  return connecting
}
export async function saveAppearance(value: Appearance) {
  const saved = await appearancePreferences(value)
  appearance.value = saved
}
