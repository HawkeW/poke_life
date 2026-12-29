import fs from 'node:fs/promises'
import http from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'
const root = process.cwd()
const { chromium } = createRequire(path.join(root, 'apps/desktop/package.json'))('playwright-core')
const three = createRequire(path.join(root, 'packages/game-renderer/package.json'))
  .resolve('three')
  .replace(/three\.cjs$/, 'three.module.js')
const files = new Map([
  ['/scene.mjs', path.join(root, 'scripts/exercise-clay-scene.mjs')],
  ['/vendor/claymation/claykit.js', path.join(root, 'scripts/vendor/claymation/claykit.js')],
  ['/three.js', three],
  ['/three.core.js', path.join(path.dirname(three), 'three.core.js')],
])
const server = http.createServer(async (req, res) => {
  if (req.url === '/') {
    res.setHeader('content-type', 'text/html')
    res.end(
      '<script type="importmap">{"imports":{"three":"/three.js"}}</script><canvas></canvas><script type="module" src="/scene.mjs"></script>',
    )
    return
  }
  const file = files.get(req.url)
  if (!file) {
    res.writeHead(404).end()
    return
  }
  try {
    res.setHeader('content-type', 'text/javascript')
    res.end(await fs.readFile(file))
  } catch {
    res.writeHead(404).end()
  }
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const browser = await chromium.launch({
    channel: process.env.EXERCISE_BROWSER ?? (process.platform === 'win32' ? 'msedge' : 'chrome'),
    headless: true,
  }),
  page = await browser.newPage()
page.on('pageerror', (e) => console.error(e.message))
try {
  await page.goto(`http://127.0.0.1:${server.address().port}`)
  await page.waitForFunction(() => typeof window.renderExerciseFrame === 'function')
  const out = path.join(root, 'apps/desktop/public/exercise')
  await fs.mkdir(out, { recursive: true })
  for (const [kind, count] of [
    ['feet', 18],
    ['hands', 6],
    ['breath', 6],
  ])
    for (let index = 0; index < count; index++) {
      const data = await page.evaluate(([k, i]) => window.renderExerciseFrame(k, i), [kind, index])
      await fs.writeFile(path.join(out, `${kind}-${index}.webp`), Buffer.from(data.split(',')[1], 'base64'))
    }
  console.log('Generated 30 original transparent clay frames using Claymation 1.5.0.')
} finally {
  await browser.close()
  server.close()
}
