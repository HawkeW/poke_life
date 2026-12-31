import { computed, ref, shallowRef } from 'vue'
import {
  buildRegistry,
  listOptions,
  officialPackSource,
  officialSource,
  type PackRegistry,
} from '@poke-life/game-renderer'
import { listPacks, packAssetUrl, readPackManifest, type InstalledPack } from '../services/packs'

// The registry is the single source of every resource the room draws. Installed
// packs are listed first so an imported pack can replace official art, and the
// official manifest.json goes through the same loader and schema as any pack.
export const packRegistry = shallowRef<PackRegistry>(buildRegistry([officialPackSource]))
export const installedPacks = ref<InstalledPack[]>([])
export const packOptions = computed(() => listOptions(packRegistry.value))
// Bumped whenever the registry changes so the room can rebuild itself.
export const packRevision = ref(0)
export const packProblem = ref('')

async function officialSourceFromDisk() {
  try {
    const response = await fetch('/packs/official/manifest.json')
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    return officialSource(await response.json())
  } catch {
    // The bundled copy keeps the app working offline; it is parsed by the same loader.
    return officialPackSource
  }
}

export async function connectPacks() {
  packProblem.value = ''
  try {
    installedPacks.value = await listPacks()
    const sources = []
    for (const pack of installedPacks.value.filter((p) => p.enabled)) {
      try {
        const manifest = await readPackManifest(pack.id)
        sources.push({
          id: pack.id,
          manifest,
          kind: 'installed' as const,
          asset: (path: string) => packAssetUrl(pack.id, path),
        })
      } catch (error) {
        packProblem.value = `资源包 ${pack.id} 无法读取：${String(error)}`
      }
    }
    sources.push(await officialSourceFromDisk())
    packRegistry.value = buildRegistry(sources)
    packRevision.value++
  } catch (error) {
    packProblem.value = `无法读取已安装资源包：${String(error)}`
  }
}
