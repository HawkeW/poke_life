const { chromium } = require('../apps/desktop/node_modules/playwright-core')
const fixture = require('./exercise-browser-fixture.cjs')
const fs = require('node:fs'),
  assert = require('node:assert/strict')
const baseline = process.env.EXERCISE_QA_BASELINE === '1'
const dir = `.local-tools/exercise-rhythm/${baseline ? 'v051' : 'v052'}`
fs.mkdirSync(dir, { recursive: true })
;(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    const context = await browser.newContext({ viewport: { width: 1100, height: 900 } })
    const p = await context.newPage(),
      result = []
    await p.addInitScript({ content: fixture })
    await p.goto(process.env.EXERCISE_QA_URL || 'http://127.0.0.1:5192/')
    await p.locator('#rest').waitFor()
    await p.screenshot({ path: `${dir}/room.png` })
    if (!baseline) assert.equal(await p.locator('#rest > span > svg').count(), 1)
    await p.click('#rest')
    for (const [name, renderer] of [
      ['坐姿勾脚尖', 'feet'],
      ['握拳 · 张手', 'hands'],
      ['呼吸放松', 'breath'],
    ]) {
      await p.getByRole('button', { name, exact: true }).click()
      await p.locator('.exercise-demo img').evaluate((e) => e.decode())
      for (const [width, zoom] of [
        [1100, 1],
        [1100, 0.8],
        [1100, 1.25],
        [1100, 1.5],
        [390, 1],
        [320, 1],
      ]) {
        await p.setViewportSize({ width, height: width < 400 ? 844 : 900 })
        await p.evaluate((value) => {
          document.documentElement.style.zoom = String(value)
        }, zoom)
        const stats = await p.locator('.exercise-panel').evaluate((e) => ({
          overflow: e.scrollWidth - e.clientWidth,
          buttonWidths: [...e.querySelectorAll('.exercise-tabs button')].map(
            (b) => b.getBoundingClientRect().width,
          ),
          labelRadii: [...e.querySelectorAll('.exercise-tabs span')].map(
            (b) => getComputedStyle(b).borderRadius,
          ),
          buttonsVisible: [...e.querySelectorAll('.exercise-buttons button')].every((b) => {
            const rect = b.getBoundingClientRect(),
              panel = e.getBoundingClientRect()
            return rect.left >= panel.left && rect.right <= panel.right
          }),
        }))
        if (!baseline) {
          assert(stats.overflow <= 1)
          assert(Math.max(...stats.buttonWidths) - Math.min(...stats.buttonWidths) < 1)
          assert(stats.labelRadii.every((r) => r === '0px'))
          assert(stats.buttonsVisible)
        }
        result.push({ renderer, width, zoom, ...stats })
        await p.screenshot({ path: `${dir}/${renderer}-${width}-${zoom}.png` })
      }
      await p.setViewportSize({ width: 1100, height: 900 })
      await p.evaluate(() => {
        document.documentElement.style.zoom = ''
      })
    }
    if (!baseline) {
      for (const scale of [1.25, 1.5]) {
        const scaled = await browser.newContext({
          viewport: { width: Math.floor(1100 / scale), height: Math.floor(900 / scale) },
          deviceScaleFactor: scale,
        })
        const page = await scaled.newPage()
        await page.addInitScript({ content: fixture })
        await page.goto(process.env.EXERCISE_QA_URL || 'http://127.0.0.1:5192/')
        await page.click('#rest')
        for (const [name, renderer] of [
          ['坐姿勾脚尖', 'feet'],
          ['握拳 · 张手', 'hands'],
          ['呼吸放松', 'breath'],
        ]) {
          await page.getByRole('button', { name, exact: true }).click()
          await page.locator('.exercise-demo img').evaluate((e) => e.decode())
          assert(await page.locator('.exercise-panel').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
          await page.screenshot({ path: `${dir}/${renderer}-dpi-${scale}.png` })
          await page.getByRole('button', { name: '开始这一轮', exact: true }).scrollIntoViewIfNeeded()
          await page.screenshot({ path: `${dir}/${renderer}-dpi-${scale}-controls.png` })
          result.push({ renderer, deviceScaleFactor: scale, controlsReachable: true, overflow: 0 })
        }
        await scaled.close()
      }
    }
    fs.writeFileSync(`${dir}/layout.json`, JSON.stringify(result, null, 2))
    console.log('PASS layout', baseline ? 'v0.5.1 baseline' : 'v0.5.2', result.length)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
