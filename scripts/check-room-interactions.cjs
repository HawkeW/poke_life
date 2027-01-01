// Run against the isolated Vite appearance fixture only, with Edge on Windows.
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { chromium } = require('../apps/desktop/node_modules/playwright-core')

const url = 'http://127.0.0.1:' + Number(process.argv[2] || 1420) + '/appearance-qa/index.html'
const out = path.resolve('.local-tools/interactions')
const gift = '.spot.souvenir'
const selection = { version: 2, person: 'official.sunny', style: 'official.a2', room: 'official.sunset' }

async function check(browser) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } })
  const errors = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.setDefaultTimeout(12000)
  const shot = (name) => page.screenshot({ path: path.join(out, name + '.jpg'), quality: 90 })
  async function open(renderer, room = selection.room) {
    await page.evaluate((value) => localStorage.setItem('appearance-qa-only', JSON.stringify(value)), {
      ...selection,
      renderer,
      room,
    })
    await page.reload()
    await page.waitForSelector('#room[data-room="' + room + '"][data-renderer="' + renderer + '"]')
    await page.waitForTimeout(800)
  }
  async function click(x, y, speech) {
    await page.mouse.move(x, y)
    const hit = await page.evaluate(
      ([x, y]) => {
        const el = document.elementFromPoint(x, y)
        return [el.id, el.style.cursor]
      },
      [x, y],
    )
    assert.deepEqual(hit, ['room', 'pointer'], 'canvas hit at ' + [x, y] + ': ' + hit)
    await page.mouse.click(x, y)
    if (speech) await page.locator('#speech:visible').filter({ hasText: speech }).waitFor()
    console.log('canvas', x, y, speech || 'hit')
  }
  // Markers bob continuously. Click their visible center without waiting
  // for Playwright's stationary-element check.
  async function spot(selector) {
    const element = await page.waitForSelector(selector)
    const box = await element.boundingBox()
    assert(box)
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
  }
  async function setGift(status) {
    await page.evaluate(async (status) => {
      const { useLife } = await import('/src/stores/life.ts')
      useLife().state.souvenir = status && {
        grant: 'test',
        rule: 'first-eight/1',
        status,
        memory: { id: crypto.randomUUID(), day: '2027-01-01' },
        item: { id: crypto.randomUUID(), kind: 'water-drop', position: 'office/desk' },
      }
    }, status)
  }
  await page.goto(url)
  await page.waitForSelector('#room[data-room="official.sunset"][data-renderer="3d"]')
  await page.waitForTimeout(1000)
  if (process.argv[3] === 'walls') {
    for (const room of ['official.sunset', 'official.moon']) {
      await open('3d', room)
      await shot(room)
      await page.mouse.move(715, 625)
      await page.mouse.down()
      await page.mouse.move(850, 590, { steps: 8 })
      await page.mouse.up()
      await page.waitForTimeout(1500)
      await shot(room + '-angle')
    }
    assert.deepEqual(errors, [])
    return
  }
  await shot('new')
  assert.equal(await page.locator(gift).isHidden(), true)
  await click(688, 387, '今天也一起加油')
  await shot('person')
  await click(496, 532, '小花')
  await click(828, 508, '咕噜')
  await click(892, 660, '小橘喜欢你')
  await page.waitForTimeout(500)
  await shot('cat')
  await spot('.spot.cat')
  await page.waitForSelector('#speech', { state: 'hidden' })
  await page.waitForTimeout(1000)
  await shot('reset')
  await page.mouse.move(652, 488)
  assert.equal(await page.locator('#room').evaluate((c) => c.style.cursor), 'grab')
  await setGift('pending')
  await page.waitForSelector('#unwrap')
  assert.equal(await page.locator(gift).isHidden(), true)
  await shot('pending')
  await page.click('#unwrap')
  await page.waitForTimeout(750)
  await shot('parcel')
  await page.waitForSelector('#keepsake[open]')
  assert.equal(await page.evaluate(() => window.appearanceQA.calls.includes('present')), true)
  await page.click('#keepsake .primary')
  await page.waitForSelector(gift)
  await shot('seen')
  await click(652, 488)
  await page.click('#keepsake .secondary')
  await page.waitForSelector(gift, { state: 'hidden' })
  await page.click('#keepsake[open] .primary')
  await page.mouse.move(715, 625)
  await page.mouse.down()
  await page.mouse.move(790, 600, { steps: 5 })
  await page.mouse.up()
  await page.mouse.wheel(0, -110)
  await page.waitForTimeout(1800)
  await shot('rotated')
  await spot(gift)
  await page.click('#keepsake[open] .primary')
  await setGift(null)
  await page.waitForSelector(gift, { state: 'hidden' })
  await setGift('pending')
  await page.click('#skip')
  await page.waitForSelector(gift)
  console.log('gift absent, pending, unwrap, seen, replay, rotate/zoom, removal, skip passed')
  for (const room of ['official.sunset', 'official.moon']) {
    await open('3d', room)
    await click(1136, 408)
    await page.waitForSelector('#back')
    await page.waitForFunction(() => !document.body.classList.contains('travelling'))
    await shot(room + '-outside')
    await page.click('#back')
    await page.waitForSelector('#back', { state: 'hidden' })
    await page.waitForFunction(() => !document.body.classList.contains('travelling'))
    console.log(room, 'door and return passed')
  }
  await page.addInitScript(() => {
    const draw = CanvasRenderingContext2D.prototype.drawImage
    CanvasRenderingContext2D.prototype.drawImage = function (image, ...args) {
      if (this.canvas.id === 'room' && image.width === 384 && image.height === 1408) {
        window.spriteRow = args[1] / 128
      }
      return draw.call(this, image, ...args)
    }
  })
  await open('2d')
  assert.equal(await page.evaluate(() => window.spriteRow), 3)
  await spot('.spot.cat')
  await page.waitForFunction(() => window.spriteRow === 10)
  await page.waitForTimeout(500)
  await shot('pixel-cat')
  await page.waitForSelector('#speech', { state: 'hidden' })
  await page.waitForFunction(() => window.spriteRow === 3)
  await shot('pixel-work')
  assert.deepEqual(errors, [])
  console.log('2D work (3) -> cat (10) -> work (3), no page errors')
}

fs.mkdirSync(out, { recursive: true })
chromium
  .launch({
    executablePath: 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    args: ['--enable-unsafe-swiftshader'],
  })
  .then(async (browser) => {
    try {
      await check(browser)
    } finally {
      await browser.close()
    }
  })
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
