import { invoke } from '@tauri-apps/api/core'
import {
  installedPackSchema,
  installedPacksSchema,
  packSchema,
  type PackManifest,
} from '@poke-life/contracts'

export { installedPackSchema }
export type { InstalledPack } from '@poke-life/contracts'

export const listPacks = async () => installedPacksSchema.parse(await invoke('packs_list'))
export const importPack = async (path: string) =>
  installedPackSchema.parse(await invoke('pack_import', { path }))
export const setPackEnabled = async (id: string, enabled: boolean) =>
  installedPacksSchema.parse(await invoke('pack_set_enabled', { id, enabled }))
export const uninstallPack = async (id: string) =>
  installedPacksSchema.parse(await invoke('pack_uninstall', { id }))
export const readPackManifest = async (id: string): Promise<PackManifest> =>
  packSchema.parse(await invoke('pack_manifest', { id }))

// Pack files are read through the native bridge and handed to the renderer as
// object URLs, so a pack never needs a URL of its own.
export async function packAssetUrl(id: string, path: string) {
  const encoded = String(await invoke('pack_asset', { id, path }))
  const binary = atob(encoded)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i)
  const type = path.endsWith('.glb') ? 'model/gltf-binary' : 'image/png'
  return URL.createObjectURL(new Blob([bytes], { type }))
}
