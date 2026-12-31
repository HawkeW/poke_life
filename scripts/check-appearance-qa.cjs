// Isolated appearance QA. Uses synthetic Web fixtures only: no player save, no sync, no native bridge.
const fs = require('node:fs'), path = require('node:path'), crypto = require('node:crypto'), assert = require('node:assert/strict')
const { chromium } = require('../apps/desktop/node_modules/playwright-core')

const base = 'http://127.0.0.1:1420/appearance-qa/index.html'
const out = path.resolve('docs/verification/v0.6.0')
const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
const results = []
function record(name, detail) { results.push({ name, detail }); console.log('PASS ' + name + ' :: ' + detail) }
const sha = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16)

async function waitPreview(page) {
  await page.waitForFunction(() => {
    const status = document.querySelector('.appearance-settings p[role=status]')?.textContent || ''
    const button = document.querySelector('.appearance-settings .primary')
    return !status.includes('正在加载预览') && !!button && !button.disabled
  }, null, { timeout: 20000 })
}
async function openSettings(page) {
  await page.click('#settings')
  await page.waitForSelector('.appearance-settings')
  await waitPreview(page)
}
async function closeSettings(page) {
  await page.click('#close')
  await page.waitForFunction(() => !document.querySelector('#modal')?.open)
  await page.waitForTimeout(300)
}
async function selectRaw(page, label, value) {
  await page.locator('.appearance-settings label').filter({ hasText: label }).locator('select').selectOption(value)
}
async function select(page, label, value) {
  await selectRaw(page, label, value)
  await waitPreview(page)
}
async function saveAppearance(page) {
  await waitPreview(page)
  await page.getByRole('button', { name: '保存外观' }).click()
  await page.waitForFunction(() => (document.querySelector('.appearance-settings p[role=status]')?.textContent || '').includes('已保存'), null, { timeout: 10000 })
}
async function waitCanvas(page, expected, timeout = 25000) {
  await page.waitForFunction((e) => {
    const c = document.querySelector('#room')
    if (!c || !c.dataset.pack) return false
    return (!e.renderer || c.dataset.renderer === e.renderer) && (!e.pack || c.dataset.pack === e.pack) &&
      (!e.person || c.dataset.person === e.person) && (!e.style || c.dataset.style === e.style) && (!e.room || c.dataset.room === e.room)
  }, expected, { timeout })
}
async function imageStats(page, buffer) {
  return page.evaluate(async (base64) => {
    const img = new Image()
    img.src = 'data:image/png;base64,' + base64
    await img.decode()
    const canvas = document.createElement('canvas')
    canvas.width = Math.min(img.width, 240)
    canvas.height = Math.min(img.height, 160)
    const ctx = canvas.getContext('2d')
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data
    const colors = new Set()
    let bright = 0
    for (let i = 0; i < data.length; i += 4) {
      colors.add(((data[i] >> 4) << 8) | ((data[i + 1] >> 4) << 4) | (data[i + 2] >> 4))
      if (data[i] + data[i + 1] + data[i + 2] > 300) bright++
    }
    return { width: img.width, height: img.height, colors: colors.size, bright }
  }, buffer.toString('base64'))
}
async function fullShot(page, name) {
  const buffer = await page.screenshot({ path: path.join(out, name) })
  return { buffer, hash: sha(buffer) }
}
async function canvasShot(page, name) {
  const buffer = await page.locator('#room').screenshot({ path: path.join(out, name) })
  const stats = await imageStats(page, buffer)
  return { buffer, hash: sha(buffer), stats }
}

;(async () => {
  fs.mkdirSync(out, { recursive: true })
  const browser = await chromium.launch({ executablePath: edge, args: ['--enable-unsafe-swiftshader'] })
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 } })
  const errors = []
  const room = await context.newPage()
  room.on('pageerror', (e) => errors.push('room: ' + e.message))
  await room.goto(base)
  await room.waitForSelector('#room')
  await room.waitForFunction(() => !!window.appearanceQA)

  // 1. Default renderer is the 3D world, and it really draws into a WebGL canvas.
  await waitCanvas(room, { renderer: '3d', pack: 'official.home', person: 'official.sunny', style: 'official.a2', room: 'official.sunset' })
  const initial = await room.evaluate(() => ({
    selection: window.appearanceQA.selection(), canvas: window.appearanceQA.canvas(),
    registry: window.appearanceQA.registryIds(), unchanged: window.appearanceQA.unchanged(),
    webgl: !!document.querySelector('#room').getContext('webgl2'),
  }))
  assert.equal(initial.selection.renderer, '3d', '3D must be the default renderer')
  assert.equal(initial.selection.person, 'official.sunny')
  assert.equal(initial.selection.style, 'official.a2')
  assert.equal(initial.selection.room, 'official.sunset')
  assert.deepEqual(initial.registry, ['official.home'], 'official manifest is loaded through the shared pack loader')
  assert.equal(initial.webgl, true, 'the default room must use a WebGL2 canvas')
  assert.equal(initial.unchanged, true)
  const defaultShot = await canvasShot(room, 'web-default-3d-canvas.png')
  assert.ok(defaultShot.stats.colors >= 20 && defaultShot.stats.bright > 100, '3D room must render a visible scene: ' + JSON.stringify(defaultShot.stats))
  await fullShot(room, 'web-default-3d.png')
  record('default-3d', `renderer 3d, WebGL2 true, ${defaultShot.stats.colors} sampled colours in ${defaultShot.stats.width}x${defaultShot.stats.height}, pack official.home`)

  // 2. Switching person, style and room in 3D keeps life state intact.
  await openSettings(room)
  await selectRaw(room, '人物形象', 'official.river')
  await selectRaw(room, '美术风格', 'official.a1')
  await selectRaw(room, '房间主题', 'official.moon')
  await waitPreview(room)
  await saveAppearance(room)
  await closeSettings(room)
  await waitCanvas(room, { renderer: '3d', pack: 'official.home', person: 'official.river', style: 'official.a1', room: 'official.moon' })
  assert.equal(await room.evaluate(() => window.appearanceQA.unchanged()), true, '3D switching must not touch life state')
  record('switch-3d-keeps-progress', '3D person official.river, style official.a1, room official.moon; life state unchanged')

  // Restore the original selection so later screenshots compare against it.
  await openSettings(room)
  await selectRaw(room, '人物形象', 'official.sunny')
  await selectRaw(room, '美术风格', 'official.a2')
  await selectRaw(room, '房间主题', 'official.sunset')
  await waitPreview(room)
  await saveAppearance(room)
  await closeSettings(room)
  await waitCanvas(room, { renderer: '3d', pack: 'official.home', person: 'official.sunny', style: 'official.a2', room: 'official.sunset' })

  // 3. Import the external fixture pack through the real settings UI and synthetic dialog/IPC bridge.
  await openSettings(room)
  assert.ok((await room.locator('.pack-settings').innerText()).includes('还没有导入资源包'))
  await room.evaluate(() => window.appearanceQA.nextDialog('C:/QA/test-replace.pokepack'))
  await room.locator('.pack-settings button', { hasText: '选择文件' }).click()
  await room.waitForFunction(() => {
    const li = document.querySelector('.pack-settings li')
    return document.querySelectorAll('.pack-settings li').length === 1 && (li?.textContent || '').includes('test.replace')
  }, null, { timeout: 15000 })
  await room.waitForFunction(() => (document.querySelector('.pack-settings p[role=status]')?.textContent || '').includes('已导入'))
  await waitCanvas(room, { renderer: '3d', pack: 'official.home' })
  const imported = await room.evaluate(() => ({ installed: window.appearanceQA.installed(), registry: window.appearanceQA.registryIds(), options: window.appearanceQA.options(), selection: window.appearanceQA.selection(), unchanged: window.appearanceQA.unchanged() }))
  assert.equal(imported.installed.length, 1)
  assert.equal(imported.installed[0].id, 'test.replace')
  assert.equal(imported.installed[0].enabled, true)
  assert.equal(imported.installed[0].files, 8, 'installed file count comes from the validated manifest')
  assert.deepEqual(imported.registry, ['test.replace', 'official.home'], 'installed pack is registered before the built-in pack')
  assert.ok(imported.options.people.includes('test.person') && imported.options.styles.includes('test.style') && imported.options.rooms.includes('test.room'))
  assert.equal(imported.selection.style, 'official.a2', 'importing must not change the current appearance')
  assert.equal(imported.unchanged, true)
  await fullShot(room, 'web-pack-panel.png')
  record('pack-import', `test.replace imported and enabled (${imported.installed[0].files} files); registry ${imported.registry.join(' > ')}; current look unchanged`)

  // 4. A rejected import leaves the installed list and current look untouched.
  const beforeInvalid = await room.evaluate(() => JSON.stringify({ installed: window.appearanceQA.installed(), selection: window.appearanceQA.selection(), canvas: window.appearanceQA.canvas() }))
  await room.evaluate(() => window.appearanceQA.nextDialog('C:/QA/invalid.pokepack'))
  await room.locator('.pack-settings button', { hasText: '选择文件' }).click()
  await room.waitForFunction(() => /校验失败|invalid/i.test(document.querySelector('.pack-settings p[role=status]')?.textContent || ''), null, { timeout: 10000 })
  const afterInvalid = await room.evaluate(() => JSON.stringify({ installed: window.appearanceQA.installed(), selection: window.appearanceQA.selection(), canvas: window.appearanceQA.canvas() }))
  assert.equal(afterInvalid, beforeInvalid, 'invalid import must not change installed packs or appearance')
  record('pack-invalid-isolated', 'rejected invalid.pokepack: installed list, saved appearance and canvas unchanged')

  // 5. Select the external person/style/room; the 3D renderer loads its GLB models.
  await selectRaw(room, '人物形象', 'test.person')
  await selectRaw(room, '美术风格', 'test.style')
  await selectRaw(room, '房间主题', 'test.room')
  await waitPreview(room)
  await fullShot(room, 'web-pack-preview.png')
  await saveAppearance(room)
  await closeSettings(room)
  await waitCanvas(room, { renderer: '3d', pack: 'test.replace', person: 'test.person', style: 'test.style', room: 'test.room' })
  assert.equal(await room.evaluate(() => window.appearanceQA.unchanged()), true, 'switching to the pack must not touch life state')
  const resolved2d = await room.evaluate(() => window.appearanceQA.resolved())
  assert.equal(resolved2d.pack, 'test.replace')
  assert.equal(resolved2d.sprite, 'person.png')
  assert.equal(resolved2d.roomFile, 'room.png')
  assert.ok(resolved2d.layers.includes('room-front.png'), '2D front layer from the pack must be resolved')
  assert.equal(resolved2d.warning, '')
  const pack3dShot = await canvasShot(room, 'web-pack-imported-3d-canvas.png')
  assert.ok(pack3dShot.stats.colors >= 8, 'pack GLB scene must render visibly: ' + JSON.stringify(pack3dShot.stats))
  assert.notEqual(pack3dShot.hash, defaultShot.hash, 'the external pack must change the 3D render')
  await fullShot(room, 'web-pack-imported-3d.png')
  record('external-pack-3d', `3D GLB person/room/furniture loaded for test.replace; scene hash ${defaultShot.hash} -> ${pack3dShot.hash}; 2D sprite ${resolved2d.sprite}, room ${resolved2d.roomFile}, layers ${resolved2d.layers.join(',')}`)

  // 6. 2D pixel room is an optional renderer over the same pack and state.
  await openSettings(room)
  await select(room, '渲染器', '2d')
  await saveAppearance(room)
  await closeSettings(room)
  await waitCanvas(room, { renderer: '2d', pack: 'test.replace', person: 'test.person' })
  assert.equal(await room.evaluate(() => window.appearanceQA.unchanged()), true, 'switching to 2D must not touch life state')
  const exit2d = await room.locator('.pixel-spot.exit').innerText()
  assert.ok(exit2d.includes('测试出门'), '2D hotspot label must come from the pack interactions: ' + exit2d)
  const pack2dShot = await canvasShot(room, 'web-pack-imported-2d-canvas.png')
  assert.ok(pack2dShot.stats.colors >= 4, '2D pack room must render visibly: ' + JSON.stringify(pack2dShot.stats))
  assert.notEqual(pack2dShot.hash, pack3dShot.hash, '2D and 3D renderers must differ')
  await fullShot(room, 'web-pack-imported-2d.png')
  record('2d-optional', `renderer 2d with test.replace; exit label "${exit2d.trim()}"; canvas hash differs from 3D`)

  // 2D exit still opens the 3D planet and returns.
  await room.locator('.pixel-spot.exit').click()
  await room.waitForFunction(() => document.body.classList.contains('outdoors'), null, { timeout: 10000 })
  await room.waitForTimeout(900)
  await fullShot(room, 'web-2d-outdoor.png')
  await room.click('#back')
  await room.waitForFunction(() => !document.body.classList.contains('outdoors'), null, { timeout: 10000 })
  await waitCanvas(room, { renderer: '2d', pack: 'test.replace' })
  assert.equal(await room.evaluate(() => window.appearanceQA.unchanged()), true)
  record('2d-outdoor-roundtrip', '2D exit opened the 3D planet and 返回 restored the 2D pack room')

  // 7. Switch back to 3D without losing the pack selection; 3D exit/return works.
  await openSettings(room)
  await select(room, '渲染器', '3d')
  await saveAppearance(room)
  await closeSettings(room)
  await waitCanvas(room, { renderer: '3d', pack: 'test.replace', person: 'test.person', style: 'test.style', room: 'test.room' })
  assert.equal(await room.evaluate(() => window.appearanceQA.unchanged()), true)
  const exit3d = await room.locator('#hotspots .spot.exit').getAttribute('aria-label')
  assert.equal(exit3d, '测试出门', '3D marker label must come from the pack interactions')
  await room.locator('#hotspots .spot.exit').click()
  await room.waitForFunction(() => document.body.classList.contains('outdoors'), null, { timeout: 12000 })
  await room.waitForTimeout(1200)
  const outdoorShot = await fullShot(room, 'web-3d-outdoor.png')
  assert.ok(outdoorShot.buffer.length > 20000, '3D planet screenshot must not be empty')
  await room.click('#back')
  await room.waitForFunction(() => !document.body.classList.contains('outdoors'), null, { timeout: 12000 })
  await waitCanvas(room, { renderer: '3d', pack: 'test.replace', person: 'test.person' })
  record('switch-3d-exit-return', `3D restored test.replace; exit label "${exit3d}", planet opened and returned with state intact`)

  // 8. Restart: pack, selection and renderer all come back from storage.
  await room.reload()
  await room.waitForSelector('#room')
  await room.waitForFunction(() => !!window.appearanceQA)
  await waitCanvas(room, { renderer: '3d', pack: 'test.replace', person: 'test.person', style: 'test.style', room: 'test.room' })
  const restarted = await room.evaluate(() => ({ selection: window.appearanceQA.selection(), installed: window.appearanceQA.installed(), canvas: window.appearanceQA.canvas(), unchanged: window.appearanceQA.unchanged() }))
  assert.equal(restarted.selection.renderer, '3d')
  assert.equal(restarted.selection.person, 'test.person')
  assert.equal(restarted.installed.length, 1)
  assert.equal(restarted.installed[0].enabled, true)
  assert.equal(restarted.canvas.pack, 'test.replace')
  record('restart-recovers-pack', `reload restored renderer 3d + test.person and the enabled test.replace pack (GLB reloaded)`)

  // 9. Disable the pack while it is selected: fall back to official without losing progress.
  await openSettings(room)
  const packLi = room.locator('.pack-settings li').filter({ hasText: 'test.replace' })
  await packLi.locator('button', { hasText: '停用' }).click()
  await room.waitForFunction(() => (document.querySelector('.pack-settings p[role=status]')?.textContent || '').includes('已停用'), null, { timeout: 10000 })
  await waitCanvas(room, { renderer: '3d', pack: 'official.home', person: 'official.sunny' })
  const disabled = await room.evaluate(async () => ({ selection: window.appearanceQA.selection(), installed: window.appearanceQA.installed(), options: window.appearanceQA.options(), resolved: await window.appearanceQA.resolved(), unchanged: window.appearanceQA.unchanged() }))
  assert.equal(disabled.installed[0].enabled, false)
  assert.equal(disabled.options.people.includes('test.person'), false, 'disabled packs must leave the option list')
  assert.equal(disabled.selection.person, 'test.person', 'disabling must not rewrite the saved preference')
  assert.ok(disabled.resolved.warning.length > 0, 'fallback must report why official art is shown')
  assert.equal(disabled.unchanged, true)
  await fullShot(room, 'web-pack-disabled-fallback.png')
  record('disable-fallback', `disabled test.replace while selected: canvas fell back to official.home (${disabled.resolved.warning})`)

  // 10. Enable again: the same selection comes back.
  await room.locator('.pack-settings li').filter({ hasText: 'test.replace' }).locator('button', { hasText: '启用' }).click()
  await room.waitForFunction(() => (document.querySelector('.pack-settings p[role=status]')?.textContent || '').includes('已启用'), null, { timeout: 10000 })
  await waitCanvas(room, { renderer: '3d', pack: 'test.replace', person: 'test.person', style: 'test.style', room: 'test.room' })
  assert.equal(await room.evaluate(() => window.appearanceQA.unchanged()), true)
  record('enable-recovers', 're-enabled test.replace; saved test.person selection rendered again')

  // 11. Uninstall: the same selection falls back to official and the pack stays gone after restart.
  await room.locator('.pack-settings li').filter({ hasText: 'test.replace' }).locator('button', { hasText: '卸载' }).click()
  await room.waitForFunction(() => (document.querySelector('.pack-settings p[role=status]')?.textContent || '').includes('已卸载'), null, { timeout: 10000 })
  await waitCanvas(room, { renderer: '3d', pack: 'official.home', person: 'official.sunny' })
  const uninstalled = await room.evaluate(async () => ({ selection: window.appearanceQA.selection(), installed: window.appearanceQA.installed(), options: window.appearanceQA.options(), resolved: await window.appearanceQA.resolved(), unchanged: window.appearanceQA.unchanged() }))
  assert.equal(uninstalled.installed.length, 0)
  assert.equal(uninstalled.options.people.includes('test.person'), false)
  assert.equal(uninstalled.selection.person, 'test.person')
  assert.ok(uninstalled.resolved.warning.length > 0)
  assert.equal(uninstalled.unchanged, true)
  await closeSettings(room)
  await fullShot(room, 'web-pack-uninstalled-fallback.png')
  record('uninstall-fallback', `uninstalled test.replace: canvas fell back to official.home with warning, life state unchanged`)

  await room.reload()
  await room.waitForSelector('#room')
  await room.waitForFunction(() => !!window.appearanceQA)
  await waitCanvas(room, { renderer: '3d', pack: 'official.home', person: 'official.sunny' })
  const uninstalledRestart = await room.evaluate(async () => ({ installed: window.appearanceQA.installed(), resolved: await window.appearanceQA.resolved(), unchanged: window.appearanceQA.unchanged() }))
  assert.equal(uninstalledRestart.installed.length, 0, 'uninstalled pack must stay removed after restart')
  assert.ok(uninstalledRestart.resolved.warning.length > 0)
  record('uninstall-restart-fallback', 'after reload the pack stays uninstalled and the stale selection still resolves to official art')

  // 12. Official 2D pixel room remains selectable as an option, then the pet follows the same selection.
  await openSettings(room)
  await selectRaw(room, '渲染器', '2d')
  await selectRaw(room, '人物形象', 'official.sunny')
  await selectRaw(room, '美术风格', 'official.a1')
  await selectRaw(room, '房间主题', 'official.sunset')
  await waitPreview(room)
  await saveAppearance(room)
  await closeSettings(room)
  await waitCanvas(room, { renderer: '2d', pack: 'official.home', person: 'official.sunny', style: 'official.a1', room: 'official.sunset' })
  const official2d = await canvasShot(room, 'web-2d-optional-canvas.png')
  assert.ok(official2d.stats.colors >= 20, 'official 2D room must render visibly: ' + JSON.stringify(official2d.stats))
  assert.equal(await room.evaluate(() => window.appearanceQA.unchanged()), true)
  await fullShot(room, 'web-2d-optional.png')
  record('official-2d-option', `renderer 2d with official.sunny / official.a1 / official.sunset rendered ${official2d.stats.colors} sampled colours`)

  // 12b. Plant growth regression: cups still grow the 2D stem and bloom the eighth-cup flower.
  const plant = () => room.evaluate(() => ({
    stem: window.appearanceQA.regionCount([71, 124, 77], { x0: 320, y0: 104, x1: 362, y1: 148 }),
    flower: window.appearanceQA.regionCount([246, 191, 128], { x0: 320, y0: 104, x1: 362, y1: 148 }),
  }))
  await room.evaluate(() => window.appearanceQA.setCups(0))
  await room.waitForTimeout(1200)
  const dry = await plant()
  await room.evaluate(() => window.appearanceQA.setCups(8))
  await room.waitForTimeout(1200)
  const wet = await plant()
  assert.ok(wet.stem > dry.stem * 2, `the stem must grow with cups: ${dry.stem} -> ${wet.stem}`)
  assert.ok(dry.flower === 0 && wet.flower > 0, `eight cups must bloom the flower: ${dry.flower} -> ${wet.flower}`)
  await room.evaluate(() => window.appearanceQA.setCups(4))
  record('plant-growth', `2D stem ${dry.stem} -> ${wet.stem} px, flower ${dry.flower} -> ${wet.flower} px`)

  const pet = await context.newPage()
  pet.on('pageerror', (e) => errors.push('pet: ' + e.message))
  await pet.goto(base + '?pet')
  await pet.waitForSelector('canvas')
  await pet.waitForFunction(() => !!window.appearanceQA)
  await pet.waitForTimeout(1500)
  const petSelection = await pet.evaluate(() => window.appearanceQA.selection())
  const roomSelection = await room.evaluate(() => window.appearanceQA.selection())
  assert.deepEqual(petSelection, roomSelection, 'pet and room must share one appearance')
  await pet.screenshot({ path: path.join(out, 'web-2d-pet.png') })
  record('pet-room-consistency', `pet and room both ${petSelection.renderer}/${petSelection.person}/${petSelection.style}/${petSelection.room}`)

  // 13. A 3D-only pack must keep its selection in preview and save. Previously the
  // preview resolved 2D, fell back to official.sunny and saved that instead.
  await openSettings(room)
  await room.evaluate(() => window.appearanceQA.nextDialog('C:/QA/only3d-3d-only.pokepack'))
  await room.locator('.pack-settings button', { hasText: '选择文件' }).click()
  await room.waitForFunction(() => {
    const li = document.querySelector('.pack-settings li')
    return document.querySelectorAll('.pack-settings li').length === 1 && (li?.textContent || '').includes('test.only3d')
  }, null, { timeout: 15000 })
  await room.waitForFunction(() => (document.querySelector('.pack-settings p[role=status]')?.textContent || '').includes('已导入'))
  await selectRaw(room, '渲染器', '3d')
  await selectRaw(room, '人物形象', 'test.person')
  await selectRaw(room, '美术风格', 'test.style')
  await selectRaw(room, '房间主题', 'test.room')
  await waitPreview(room)
  const only3dPreview = await room.evaluate(() => ({
    status: document.querySelector('.appearance-settings p[role=status]')?.textContent || '',
    saveDisabled: window.appearanceQA.saveDisabled(),
  }))
  assert.equal(only3dPreview.saveDisabled, false, '3D-only preview must stay saveable')
  assert.ok(only3dPreview.status.includes('该包无 2D 预览'), '3D-only preview must explain the missing 2D art: ' + only3dPreview.status)
  await room.locator('.appearance-settings canvas').scrollIntoViewIfNeeded()
  await room.waitForTimeout(200)
  await fullShot(room, 'web-3d-only-pack-preview.png')
  await saveAppearance(room)
  const only3dSaved = await room.evaluate(() => ({ selection: window.appearanceQA.selection(), saved: window.appearanceQA.saved(), unchanged: window.appearanceQA.unchanged() }))
  assert.equal(only3dSaved.selection.renderer, '3d')
  assert.equal(only3dSaved.selection.person, 'test.person', 'saving a 3D-only pack must keep test.person')
  assert.equal(only3dSaved.selection.style, 'test.style')
  assert.equal(only3dSaved.selection.room, 'test.room')
  assert.equal(JSON.parse(only3dSaved.saved).person, 'test.person', 'persisted preference must keep test.person instead of official.sunny')
  assert.equal(only3dSaved.unchanged, true)
  await closeSettings(room)
  await waitCanvas(room, { renderer: '3d', pack: 'test.only3d', person: 'test.person', style: 'test.style', room: 'test.room' })
  const only3dShot = await canvasShot(room, 'web-3d-only-pack-canvas.png')
  assert.ok(only3dShot.stats.colors >= 8, '3D-only pack GLB scene must render visibly: ' + JSON.stringify(only3dShot.stats))
  await fullShot(room, 'web-3d-only-pack.png')
  record('3d-only-pack-preview-save', `3D-only preview "${only3dPreview.status.trim()}"; save kept renderer 3d + test.person/test.style/test.room with pack test.only3d`)

  assert.deepEqual(errors, [], 'no page errors: ' + errors.join(' | '))
  fs.writeFileSync(path.join(out, 'web-qa-result.json'), JSON.stringify(results, null, 2))
  await browser.close()
  console.log('ALL WEB QA PASSED')
})().catch((error) => { console.error('WEB QA FAILED: ' + error.stack); process.exit(1) })
