import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'

// Keep generated icons out of the desktop icon set and the source tree.
const desktop = new URL('../apps/desktop/', import.meta.url)
const cli = createRequire(desktop).resolve('@tauri-apps/cli/tauri.js')
execFileSync(
  process.execPath,
  [cli, 'icon', 'src-tauri/icons/icon.png', '--output', 'src-tauri/gen/icons'],
  { cwd: fileURLToPath(desktop), stdio: 'inherit' },
)
cpSync(
  new URL('src-tauri/gen/icons/android/', desktop),
  new URL('src-tauri/gen/android/app/src/main/res/', desktop),
  { recursive: true },
)
copyFileSync(
  new URL('src-tauri/android/MainActivity.kt', desktop),
  new URL('src-tauri/gen/android/app/src/main/java/com/hawkew/pokelife/MainActivity.kt', desktop),
)
