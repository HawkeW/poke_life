import { cp, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const fromHere = (path) => fileURLToPath(new URL(path, import.meta.url))
const demo = createRequire(fromHere('../demo/package.json'))
const { build } = await import(pathToFileURL(demo.resolve('vite')))
await build({
  root: fromHere('../demo/'),
  base: './',
  build: { outDir: fromHere('./dist/'), emptyOutDir: true },
})
await cp(fromHere('./ui'), fromHere('./dist'), { recursive: true })
// Load the native save adapter before the game's module, only inside Tauri.
const index = fromHere('dist/index.html')
const html = await readFile(index, 'utf8')
await writeFile(index, html.replace('<head>', '<head>\n    <script src="./native.js"></script>'))
