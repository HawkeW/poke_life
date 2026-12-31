// Isolated appearance QA. Uses synthetic Web fixtures only: no player save, no sync, no native bridge.
const fs = require('node:fs'), path = require('node:path'), assert = require('node:assert/strict')
const { chromium } = require('../apps/desktop/node_modules/playwright-core')

const base = 'http://127.0.0.1:1420/appearance-qa/index.html'
const out = path.resolve('docs/verification/v0.6.0')
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const results = []
function record(name, detail) { results.push({ name, detail }); console.log('PASS ' + name + ' :: ' + detail) }

async function select(page, label, value) {
  await page.locator('.appearance-settings label').filter({ hasText: label }).locator('select').selectOption(value)
}
async function saveStyle(page, style) {
  await select(page, '美术风格', style)
  await page.waitForTimeout(1200)
  await page.getByRole('button', { name: '保存外观' }).click()
  await page.waitForTimeout(1500)
}
async function roomHash(page) {
  return page.evaluate(() => document.querySelector('#room').toDataURL().length + ':' + document.querySelector('#room').toDataURL().slice(-64))
}

;(async () => {
  fs.mkdirSync(out, { recursive: true })
  const browser = await chromium.launch({ executablePath: edge })
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } })
  const errors = []
  const room = await context.newPage()
  room.on('pageerror', (e) => errors.push('room: ' + e.message))
  await room.goto(base)
  await room.waitForSelector('#room')
  await room.waitForFunction(() => !!window.appearanceQA)

  // 1. Plant growth visualization: no cups, then eight cups bloom the flower.
  const plant = () => room.evaluate(() => ({
    stem: window.appearanceQA.regionCount([71, 124, 77], { x0: 330, y0: 110, x1: 356, y1: 134 }),
    flower: window.appearanceQA.regionCount([246, 191, 128], { x0: 330, y0: 110, x1: 356, y1: 134 }),
  }))
  await room.evaluate(() => window.appearanceQA.setCups(0))
  await room.waitForTimeout(1500)
  const dry = await plant()
  await room.evaluate(() => window.appearanceQA.setCups(8))
  await room.waitForTimeout(1500)
  const wet = await plant()
  assert.ok(wet.stem > dry.stem, `the stem must grow with cups: ${dry.stem} -> ${wet.stem}`)
  assert.ok(wet.flower > dry.flower, `eight cups must bloom the flower: ${dry.flower} -> ${wet.flower}`)
  record('plant-growth', `stem ${dry.stem} -> ${wet.stem} px, flower ${dry.flower} -> ${wet.flower} px`)

  // 2. Open the appearance panel.
  await room.click('#settings')
  await room.waitForSelector('.appearance-settings')
  await room.waitForFunction(() => !document.querySelector('.appearance-settings .primary')?.disabled)
  const savedBefore = await room.evaluate(() => window.appearanceQA.saved())

  // 3. Preview another style, then cancel: nothing may be written.
  await select(room, '美术风格', 'official.a2')
  await room.waitForTimeout(1200)
  const previewStatus = await room.locator('.appearance-settings p[role=status]').innerText()
  assert.equal(previewStatus.includes('正在加载预览'), false, 'preview must settle')
  await room.screenshot({ path: path.join(out, 'web-a2-preview.png') })
  await room.click('.appearance-settings .secondary')
  await room.waitForTimeout(900)
  assert.equal(await room.evaluate(() => window.appearanceQA.saved()), savedBefore, 'cancel must not save')
  record('preview-cancel', `cancel kept ${savedBefore ?? 'default'}`)

  // 4. Switch person, room and style: progress must survive.
  const stateBefore = await room.evaluate(() => window.appearanceQA.state())
  await select(room, '人物形象', 'official.river')
  await select(room, '房间主题', 'official.moon')
  await room.waitForTimeout(1400)
  assert.equal(await room.evaluate(() => window.appearanceQA.unchanged()), true, 'switching style must not touch life state')
  await select(room, '人物形象', 'official.sunny')
  await select(room, '房间主题', 'official.sunset')
  await select(room, '美术风格', 'official.a1')
  await room.waitForTimeout(1400)
  await room.getByRole('button', { name: '保存外观' }).click()
  await room.waitForTimeout(1500)
  const saved = await room.evaluate(() => window.appearanceQA.saved())
  assert.ok(saved && JSON.parse(saved).style === 'official.a1', 'A1 must be the saved style')
  assert.equal(await room.evaluate(() => window.appearanceQA.unchanged()), true, 'saving must not touch life state')
  record('switch-keeps-progress', `life state unchanged across person, room and style switch (${stateBefore.length} bytes)`)
  record('save-a1', 'saved style official.a1 with person official.sunny and room official.sunset')

  // 5. Restart: the saved appearance must come back and progress must be intact.
  await room.reload()
  await room.waitForSelector('#room')
  await room.waitForFunction(() => !!window.appearanceQA)
  await room.waitForTimeout(1800)
  const restored = await room.evaluate(() => window.appearanceQA.selection())
  assert.equal(restored.style, 'official.a1', 'restart must restore the saved style')
  assert.equal(restored.person, 'official.sunny', 'restart must restore the saved person')
  assert.equal(restored.room, 'official.sunset', 'restart must restore the saved room')
  record('restart-restores', `restored ${restored.person}/${restored.style}/${restored.room}`)

  // 6. Broken images: the save button must lock, and a retry must recover it.
  await room.click('#settings')
  await room.waitForSelector('.appearance-settings')
  await room.waitForFunction(() => !document.querySelector('.appearance-settings .primary')?.disabled)
  await room.evaluate(() => window.appearanceQA.failImages())
  await select(room, '美术风格', 'official.a2')
  await room.waitForTimeout(1800)
  const locked = await room.evaluate(() => window.appearanceQA.saveDisabled())
  assert.equal(locked, true, 'save must lock when every image fails to decode')
  const failedStatus = await room.locator('.appearance-settings p[role=status]').innerText()
  await room.evaluate(() => window.appearanceQA.restoreImages())
  await room.getByRole('button', { name: '重试加载预览' }).click()
  await room.waitForTimeout(2000)
  const unlocked = await room.evaluate(() => window.appearanceQA.saveDisabled())
  assert.equal(unlocked, false, 'save must recover after a successful retry')
  record('image-failure-fallback', `save locked while images failed (status: ${failedStatus.trim()}) and recovered on retry`)

  // 7. A1 and A2 room renders for delivery. The style must be saved, not only previewed.
  await room.click('#close')
  await room.waitForTimeout(600)
  await room.evaluate(() => window.appearanceQA.setCups(8))
  await room.evaluate(() => window.appearanceQA.gift())
  await room.waitForTimeout(900)
  await room.screenshot({ path: path.join(out, 'web-a1.png') })
  const a1Hash = await roomHash(room)
  const a1Selection = await room.evaluate(() => window.appearanceQA.selection())
  const a1Resolved = await room.evaluate(() => window.appearanceQA.resolved())
  assert.equal(a1Selection.style, 'official.a1', 'the A1 screenshot must use the A1 style')

  await room.click('#settings')
  await room.waitForSelector('.appearance-settings')
  await saveStyle(room, 'official.a2')
  await room.click('#close')
  await room.waitForTimeout(900)
  await room.screenshot({ path: path.join(out, 'web-a2.png') })
  const a2Hash = await roomHash(room)
  const a2Selection = await room.evaluate(() => window.appearanceQA.selection())
  assert.equal(a2Selection.style, 'official.a2', 'the A2 screenshot must use the A2 style')
  const a2Resolved = await room.evaluate(() => window.appearanceQA.resolved())
  assert.notEqual(a1Resolved.sprite, a2Resolved.sprite, 'A1 and A2 must use different sprite sheets')
  assert.notEqual(a1Resolved.roomFile, a2Resolved.roomFile, 'A1 and A2 must use different room sheets')
  assert.notEqual(a1Hash, a2Hash, 'A1 and A2 must render different pixels')

  record('web-renders', `captured A1 ${a1Resolved.sprite} / ${a1Resolved.roomFile} and A2 ${a2Resolved.sprite} / ${a2Resolved.roomFile}`)

  // 8. Outdoor: the existing 3D planet must still open and return.
  const exit = room.locator('.pixel-spot.exit')
  await exit.click()
  await room.waitForTimeout(3000)
  const outdoors = await room.evaluate(() => document.body.classList.contains('outdoors'))
  assert.equal(outdoors, true, 'outdoor mode must open')
  await room.screenshot({ path: path.join(out, 'web-outdoor.png') })
  await room.click('#back')
  await room.waitForTimeout(900)
  const backHome = await room.evaluate(() => !document.body.classList.contains('outdoors'))
  assert.equal(backHome, true, 'returning home must restore the room')
  record('outdoor-roundtrip', '出门 opened the 3D planet and 返回 restored the room')

  // 9. The desktop pet must follow the same appearance as the room.
  const pet = await context.newPage()
  pet.on('pageerror', (e) => errors.push('pet: ' + e.message))
  await pet.goto(base + '?pet')
  await pet.waitForSelector('canvas')
  await pet.waitForFunction(() => !!window.appearanceQA)
  await pet.waitForTimeout(2000)
  const petSelection = await pet.evaluate(() => window.appearanceQA.selection())
  const roomSelection = await room.evaluate(() => window.appearanceQA.selection())
  assert.deepEqual(petSelection, roomSelection, 'pet and room must share one appearance')
  await pet.screenshot({ path: path.join(out, 'web-a2-pet.png') })
  record('pet-room-consistency', `pet and room both ${petSelection.person}/${petSelection.style}/${petSelection.room}`)

  assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '))
  fs.writeFileSync(path.join(out, 'web-qa-result.json'), JSON.stringify(results, null, 2))
  await browser.close()
  console.log('ALL WEB QA PASSED')
})().catch((error) => { console.error('WEB QA FAILED: ' + error.stack); process.exit(1) })


