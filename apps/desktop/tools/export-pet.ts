import { writeFile } from 'node:fs/promises'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'
import { fileURLToPath } from 'node:url'

const server = await createServer({
  configFile: false,
  root: fileURLToPath(new URL('../../../packages/game-renderer/', import.meta.url)),
  server: { host: '127.0.0.1', port: 5278, strictPort: true },
})
try {
  await server.listen()
  const browser = await chromium.launch({
    channel: process.env.PET_BROWSER ?? (process.platform === 'win32' ? 'msedge' : 'chrome'),
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    const page = await browser.newPage()
    await page.route('**/empty.html', (route) =>
      route.fulfill({ contentType: 'text/html', body: '<!doctype html>' }),
    )
    await page.goto(server.resolvedUrls!.local[0] + 'empty.html')
    const url = await page.evaluate(
      async (modulePath) => (await import(modulePath)).renderAtlas(),
      '/tools/atlas.ts',
    )
    if (!url.startsWith('data:image/webp;base64,')) throw Error('Cannot export WebP')
    await writeFile(
      new URL('../src/pages/pet/pet.webp', import.meta.url),
      Buffer.from(url.split(',')[1], 'base64'),
    )
  } finally {
    await browser.close()
  }
} finally {
  await server.close()
}
