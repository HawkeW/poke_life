// Isolated native QA. Uses a separately identified QA build, so the real player save is never touched.
// Covers the v0.6.0 acceptance scope through the real Rust IPC: 3D default, optional 2D,
// real .pokepack ZIP import/enable/disable/uninstall/restart and invalid-pack isolation.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), net = require('node:net'), assert = require('node:assert/strict'), crypto = require('node:crypto'), zlib = require('node:zlib')
const { chromium } = require('../apps/desktop/node_modules/playwright-core')

const repo = path.resolve('.')
const out = path.join(repo, 'docs/verification/v0.6.0')
const exe = path.join(repo, 'apps/desktop/src-tauri/target/debug/poke-life.exe')
const fixture = path.join(repo, 'fixtures/pokepack/test-replace.pokepack')
const delay = (ms) => new Promise((r) => setTimeout(r, ms))
const sha = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex').slice(0, 16)
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const port = s.address().port; s.close(() => resolve(port)) }) })
const results = []
function record(name, detail) { results.push({ name, detail }); console.log('PASS ' + name + ' :: ' + detail) }

// Minimal deterministic ZIP writer for the intentionally invalid native fixture.
const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0 })
function crc32(bytes) { let c = 0xffffffff; for (const b of bytes) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0 }
function zipSingle(name, data) {
  const nameBytes = Buffer.from(name, 'utf8')
  const compressed = zlib.deflateRawSync(data, { level: 9 })
  const crc = crc32(data)
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(0, 6); local.writeUInt16LE(8, 8)
  local.writeUInt16LE(0, 10); local.writeUInt16LE(0x5c21, 12); local.writeUInt32LE(crc, 14)
  local.writeUInt32LE(compressed.length, 18); local.writeUInt32LE(data.length, 22); local.writeUInt16LE(nameBytes.length, 26); local.writeUInt16LE(0, 28)
  const central = Buffer.alloc(46)
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(0, 8); central.writeUInt16LE(8, 10)
  central.writeUInt16LE(0, 12); central.writeUInt16LE(0x5c21, 14); central.writeUInt32LE(crc, 16); central.writeUInt32LE(compressed.length, 20)
  central.writeUInt32LE(data.length, 24); central.writeUInt16LE(nameBytes.length, 28); central.writeUInt16LE(0, 30); central.writeUInt16LE(0, 32)
  central.writeUInt16LE(0, 34); central.writeUInt16LE(0, 36); central.writeUInt32LE(0, 38); central.writeUInt32LE(0, 42)
  const centralBytes = Buffer.concat([central, nameBytes])
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(0, 4); end.writeUInt16LE(0, 6); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10)
  end.writeUInt32LE(centralBytes.length, 12); end.writeUInt32LE(local.length + nameBytes.length + compressed.length, 16); end.writeUInt16LE(0, 20)
  return Buffer.concat([local, nameBytes, compressed, centralBytes, end])
}

async function launch(port) {
  const app = cp.spawn(exe, [], { windowsHide: true, env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port }, stdio: ['ignore', 'pipe', 'pipe'] })
  app.stdout.on('data', (d) => process.stdout.write('[app] ' + d))
  app.stderr.on('data', (d) => process.stdout.write('[app-err] ' + d))
  let browser
  for (let i = 0; i < 120; i++) { try { browser = await chromium.connectOverCDP('http://127.0.0.1:' + port); break } catch { await delay(250) } }
  assert(browser, 'QA WebView did not start')
  const context = browser.contexts()[0]
  context.setDefaultTimeout(20000)
  let room, pet
  for (let i = 0; i < 300; i++) {
    // Windows open the pet page as about:blank first, so match the settled URLs only.
    for (const page of context.pages()) {
      const url = page.url()
      if (url.includes('pet.html')) pet = pet || page
      else if (url.endsWith('/') || url.includes('index.html')) room = room || page
    }
    if (room && pet) break
    await delay(200)
  }
  assert(room, 'QA room window did not open')
  assert(!room.url().includes('pet.html'), 'the room page must be the one without pet.html')
  assert(pet, 'QA pet window did not open')
  await room.waitForSelector('#native-qa-result')
  await pet.waitForSelector('#native-qa-result')
  await room.waitForFunction(() => !!window.__nativeQA)
  await pet.waitForFunction(() => !!window.__nativeQA)
  return { app, browser, context, room, pet }
}
async function close({ app, browser }) {
  await browser.close().catch(() => {})
  // Windows keeps the WebView2 children alive; kill the whole tree so the next run can open its own window.
  try { cp.execSync('taskkill /PID ' + app.pid + ' /T /F', { stdio: 'ignore' }) } catch { app.kill() }
  await delay(3000)
}

async function snapshot(page) {
  return page.evaluate(() => window.__nativeQA.snapshot())
}
async function waitCanvas(page, expected, timeout = 35000) {
  await page.waitForFunction((e) => {
    const c = document.querySelector('#room')
    if (!c || !c.dataset.pack) return false
    return (!e.renderer || c.dataset.renderer === e.renderer) && (!e.pack || c.dataset.pack === e.pack) &&
      (!e.person || c.dataset.person === e.person) && (!e.style || c.dataset.style === e.style) &&
      (!e.room || c.dataset.room === e.room)
  }, expected, { timeout })
  // Let the renderer draw a few frames after the final asset loaded.
  await page.waitForTimeout(700)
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
  assert(fs.existsSync(exe), 'QA build missing: ' + exe)
  assert(fs.existsSync(fixture), 'fixture pack missing: ' + fixture)
  const bytes = fs.readFileSync(exe)
  assert(bytes.includes(Buffer.from('com.oncew.pokelife.qa.v060')), 'QA identifier missing from the executable')
  const appData = path.join(process.env.APPDATA, 'com.oncew.pokelife.qa.v060')
  // Start from an empty QA folder so the run is reproducible and never touches the player save.
  fs.rmSync(appData, { recursive: true, force: true })
  record('isolated-build', 'QA executable uses its own identifier, so the player save directory is untouched')

  fs.mkdirSync(path.join(repo, '.local-tools'), { recursive: true })
  const badSchema = path.join(repo, '.local-tools/qa-invalid-schema.pokepack')
  fs.writeFileSync(badSchema, zipSingle('manifest.json', Buffer.from(JSON.stringify({ schemaVersion: 1, id: 'test.invalid', version: '1.0.0', name: '坏包', license: 'test' }))))
  const badBytes = path.join(repo, '.local-tools/qa-invalid-bytes.pokepack')
  fs.writeFileSync(badBytes, Buffer.from('this is not a zip archive'))

  const runs = {}

  // -------------------------------------------------------------------------
  // Run 1: fresh QA data. 3D default, real ZIP import, invalid isolation, 2D option.
  // -------------------------------------------------------------------------
  {
    const port = await freePort()
    const session = await launch(port)
    const { room, pet } = session
    await waitCanvas(room, { renderer: '3d', pack: 'official.home', person: 'official.sunny', style: 'official.a2', room: 'official.sunset' })
    const initial = await snapshot(room)
    const petInitial = await snapshot(pet)
    assert.equal(initial.stored.renderer, '3d', '3D must be the default renderer')
    assert.equal(initial.stored.version, 2)
    assert.equal(initial.canvas.renderer, '3d')
    assert.equal(initial.canvas.webgl, true, 'the default room must use a WebGL2 canvas')
    assert.deepEqual(initial.registry, ['official.home'], 'official manifest is loaded through the shared pack loader')
    assert.equal(petInitial.stored.renderer, '3d', 'pet reads the same persisted preference')
    const drink = await room.evaluate(() => window.__nativeQA.drink())
    assert.equal(drink.cups, 1, 'the QA run records one real cup through the native water command')
    const progress = drink.after
    const defaultCanvas = await canvasShot(room, 'native-default-3d-canvas.png')
    assert.ok(defaultCanvas.stats.colors >= 20 && defaultCanvas.stats.bright > 100, '3D room must render a visible scene: ' + JSON.stringify(defaultCanvas.stats))
    await fullShot(room, 'native-default-3d-room.png')
    await pet.screenshot({ path: path.join(out, 'native-default-3d-pet.png') })
    record('default-3d', 'renderer 3d, WebGL2 true, pack official.home; ' + defaultCanvas.stats.colors + ' sampled colours; cups ' + drink.cups)

    // Import the external fixture package through the real Rust ZIP importer.
    const imported = await room.evaluate((file) => window.__nativeQA.importPack(file), fixture)
    assert.equal(imported.ok, true, 'valid fixture pack must import: ' + imported.error)
    assert.equal(imported.pack.id, 'test.replace')
    assert.equal(imported.pack.files, 8)
    assert.equal(imported.state.installed.length, 1)
    assert.equal(imported.state.installed[0].enabled, true)
    assert.deepEqual(imported.state.registry, ['test.replace', 'official.home'], 'installed pack is registered before the built-in pack')
    assert.equal(imported.state.stored.person, initial.stored.person, 'importing must not change the current appearance')
    assert.equal(imported.state.stored.renderer, '3d')
    assert.equal(imported.state.project, progress, 'importing must not touch progress')
    assert.ok(fs.existsSync(path.join(appData, 'packs/test.replace/manifest.json')), 'pack must persist under the app data directory')
    await waitCanvas(room, { renderer: '3d', pack: 'official.home', person: 'official.sunny' })
    record('pack-import', 'real ZIP test.replace imported and enabled (8 files) under app data; registry test.replace > official.home; current look and progress unchanged')

    // Invalid packs must be rejected without disturbing the installed pack or appearance.
    const beforeBad = await snapshot(room)
    const badSchemaResult = await room.evaluate((file) => window.__nativeQA.importPack(file), badSchema)
    assert.equal(badSchemaResult.ok, false, 'schema-invalid archive must be rejected')
    assert.match(badSchemaResult.error, /版本|清单|资源包/)
    const badBytesResult = await room.evaluate((file) => window.__nativeQA.importPack(file), badBytes)
    assert.equal(badBytesResult.ok, false, 'non-ZIP file must be rejected')
    const afterBad = await snapshot(room)
    assert.deepEqual(afterBad.installed, beforeBad.installed, 'invalid imports must not change installed packs')
    assert.deepEqual(afterBad.stored, beforeBad.stored, 'invalid imports must not change saved appearance')
    assert.deepEqual(afterBad.canvas, beforeBad.canvas, 'invalid imports must not change the room')
    assert.equal(afterBad.project, progress)
    assert.ok(fs.existsSync(path.join(appData, 'packs/test.replace/manifest.json')), 'installed pack files must stay intact')
    record('pack-invalid-isolated', 'rejected schema-invalid ZIP (' + badSchemaResult.error.slice(0, 40) + '…) and non-ZIP bytes; installed list, appearance, canvas and progress unchanged')

    // Select the imported pack in 3D: person, room and furniture GLBs replace official content.
    const save3d = await room.evaluate(() => window.__nativeQA.save({ version: 2, renderer: '3d', person: 'test.person', style: 'test.style', room: 'test.room' }))
    assert.equal(save3d.progressUnchanged, true)
    await waitCanvas(room, { renderer: '3d', pack: 'test.replace', person: 'test.person', style: 'test.style', room: 'test.room' })
    const pack3d = await snapshot(room)
    assert.equal(pack3d.canvas.webgl, true)
    assert.equal(pack3d.project, progress, 'switching to the pack must keep progress')
    const pack3dShot = await canvasShot(room, 'native-pack-3d-canvas.png')
    assert.ok(pack3dShot.stats.colors >= 8, 'pack GLB scene must render visibly: ' + JSON.stringify(pack3dShot.stats))
    assert.notEqual(pack3dShot.hash, defaultCanvas.hash, 'the external pack must change the 3D render')
    await fullShot(room, 'native-pack-3d-room.png')
    await delay(600)
    const petAfter = await snapshot(pet)
    assert.equal(petAfter.store.person, 'test.person', 'the pet follows the native appearance broadcast')
    await pet.screenshot({ path: path.join(out, 'native-pack-3d-pet.png') })
    record('external-pack-3d', '3D GLB person/room/furniture loaded for test.replace; scene hash ' + defaultCanvas.hash + ' -> ' + pack3dShot.hash)

    // Switch to the optional 2D pixel renderer while keeping the pack, selection and progress.
    const save2d = await room.evaluate(() => window.__nativeQA.save({ version: 2, renderer: '2d', person: 'test.person', style: 'test.style', room: 'test.room' }))
    assert.equal(save2d.progressUnchanged, true)
    await waitCanvas(room, { renderer: '2d', pack: 'test.replace', person: 'test.person', style: 'test.style', room: 'test.room' })
    const pack2d = await snapshot(room)
    assert.equal(pack2d.canvas.webgl, false, '2D renderer uses a 2D canvas')
    assert.equal(pack2d.project, progress, 'switching renderer must keep progress')
    const exitLabel = await room.locator('.pixel-spot.exit').innerText()
    assert.ok(exitLabel.includes('测试出门'), '2D hotspot label must come from the pack interactions: ' + exitLabel)
    const pack2dShot = await canvasShot(room, 'native-pack-2d-canvas.png')
    assert.ok(pack2dShot.stats.colors >= 4, '2D pack room must render visibly: ' + JSON.stringify(pack2dShot.stats))
    assert.notEqual(pack2dShot.hash, pack3dShot.hash, '2D and 3D renderers must differ')
    await fullShot(room, 'native-pack-2d-room.png')
    await delay(500)
    await pet.screenshot({ path: path.join(out, 'native-pack-2d-pet.png') })
    record('2d-optional', 'renderer 2d with test.replace; exit label "' + exitLabel.trim() + '"; canvas hash differs from 3D; progress kept')

    // 2D exit opens the original 3D planet and returns to the 2D room.
    await room.locator('.pixel-spot.exit').click()
    await room.waitForFunction(() => document.body.classList.contains('outdoors'), null, { timeout: 12000 })
    await room.waitForTimeout(1200)
    await fullShot(room, 'native-2d-outdoor.png')
    await room.click('#back')
    await room.waitForFunction(() => !document.body.classList.contains('outdoors'), null, { timeout: 12000 })
    await waitCanvas(room, { renderer: '2d', pack: 'test.replace', person: 'test.person' })
    assert.equal((await snapshot(room)).project, progress)
    const pet2d = await snapshot(pet)
    assert.deepEqual(pet2d.store, pack2d.stored, 'pet and room share the same persisted selection')
    runs.fresh = {
      initial: { stored: initial.stored, canvas: initial.canvas, registry: initial.registry, cups: drink.cups },
      imported: { pack: imported.pack, registry: imported.state.registry },
      invalid: { schema: badSchemaResult.error, bytes: badBytesResult.error },
      pack3d: { stored: pack3d.stored, canvas: pack3d.canvas, hash: pack3dShot.hash, stats: pack3dShot.stats },
      pack2d: { stored: pack2d.stored, canvas: pack2d.canvas, hash: pack2dShot.hash, stats: pack2dShot.stats, exitLabel: exitLabel.trim() },
    }
    record('2d-outdoor-roundtrip', '2D exit opened the 3D planet and 返回 restored the 2D pack room; progress kept')
    // Keep renderer 2d + test.replace saved for the restart check.
    await close(session)
  }

  // -------------------------------------------------------------------------
  // Run 2: restart restores renderer + pack + progress; switch back to 3D; disable/enable/uninstall.
  // -------------------------------------------------------------------------
  {
    const port = await freePort()
    const session = await launch(port)
    const { room } = session
    await waitCanvas(room, { renderer: '2d', pack: 'test.replace', person: 'test.person', style: 'test.style', room: 'test.room' })
    const restored = await snapshot(room)
    assert.equal(restored.stored.renderer, '2d')
    assert.equal(restored.stored.person, 'test.person')
    assert.equal(restored.installed.length, 1)
    assert.equal(restored.installed[0].enabled, true)
    assert.ok(restored.cups >= 1, 'progress must survive the restart')
    const progress = restored.project
    await fullShot(room, 'native-restart-2d-room.png')
    record('restart-recovers-pack', 'restart restored renderer 2d + test.person + enabled test.replace from disk; cups ' + restored.cups)

    // Switch back to 3D with the same selected pack.
    const save3d = await room.evaluate(() => window.__nativeQA.save({ version: 2, renderer: '3d', person: 'test.person', style: 'test.style', room: 'test.room' }))
    assert.equal(save3d.progressUnchanged, true)
    await waitCanvas(room, { renderer: '3d', pack: 'test.replace', person: 'test.person', style: 'test.style', room: 'test.room' })
    assert.equal((await snapshot(room)).project, progress, 'switching renderers must keep progress')
    record('switch-3d-keeps-progress', '2D -> 3D with test.replace kept progress and restored the GLB scene')

    // The original 3D planet exit/return still works.
    const exit3d = await room.locator('#hotspots .spot.exit').getAttribute('aria-label')
    assert.equal(exit3d, '测试出门', '3D marker label must come from the pack interactions')
    await room.locator('#hotspots .spot.exit').click()
    await room.waitForFunction(() => document.body.classList.contains('outdoors'), null, { timeout: 14000 })
    await room.waitForTimeout(1400)
    const outdoorShot = await fullShot(room, 'native-3d-outdoor.png')
    const outdoorStats = await imageStats(room, outdoorShot.buffer)
    assert.ok(outdoorShot.buffer.length > 20000 && outdoorStats.colors >= 10, '3D planet screenshot must not be empty: ' + JSON.stringify(outdoorStats))
    await room.click('#back')
    await room.waitForFunction(() => !document.body.classList.contains('outdoors'), null, { timeout: 14000 })
    await waitCanvas(room, { renderer: '3d', pack: 'test.replace', person: 'test.person' })
    assert.equal((await snapshot(room)).project, progress)
    record('switch-3d-exit-return', '3D exit label "' + exit3d + '", planet opened and returned to test.replace; progress kept')

    // Disable the selected pack: the room falls back to official art without losing the saved selection or progress.
    const disabled = await room.evaluate(() => window.__nativeQA.setEnabled('test.replace', false))
    assert.equal(disabled.ok, true, disabled.error)
    assert.equal(disabled.state.installed[0].enabled, false)
    await waitCanvas(room, { renderer: '3d', pack: 'official.home', person: 'official.sunny', style: 'official.a2', room: 'official.sunset' })
    const afterDisable = await snapshot(room)
    assert.equal(afterDisable.stored.person, 'test.person', 'disabling keeps the saved selection for a later re-enable')
    assert.equal(afterDisable.project, progress)
    assert.deepEqual(afterDisable.registry, ['official.home'])
    await fullShot(room, 'native-pack-disabled-fallback.png')
    record('disable-fallback', 'disabled test.replace while selected: room fell back to official.home; saved selection and progress kept')

    // Re-enable: the saved selection renders the imported pack again.
    const enabled = await room.evaluate(() => window.__nativeQA.setEnabled('test.replace', true))
    assert.equal(enabled.ok, true, enabled.error)
    await waitCanvas(room, { renderer: '3d', pack: 'test.replace', person: 'test.person', style: 'test.style', room: 'test.room' })
    record('enable-recovers', 're-enabled test.replace: saved test.person selection rendered the imported GLB scene again')

    // Uninstall: fall back to official art, remove pack files from app data.
    const uninstalled = await room.evaluate(() => window.__nativeQA.uninstall('test.replace'))
    assert.equal(uninstalled.ok, true, uninstalled.error)
    assert.equal(uninstalled.state.installed.length, 0)
    assert.equal(fs.existsSync(path.join(appData, 'packs/test.replace')), false, 'uninstall must delete pack files')
    await waitCanvas(room, { renderer: '3d', pack: 'official.home', person: 'official.sunny', style: 'official.a2', room: 'official.sunset' })
    const afterUninstall = await snapshot(room)
    assert.equal(afterUninstall.project, progress)
    await fullShot(room, 'native-pack-uninstalled-fallback.png')
    runs.restart = {
      restored: { stored: restored.stored, installed: restored.installed, cups: restored.cups },
      disabled: { stored: afterDisable.stored, canvas: afterDisable.canvas, installed: afterDisable.installed },
      uninstalled: { stored: afterUninstall.stored, canvas: afterUninstall.canvas, registry: afterUninstall.registry },
    }
    record('uninstall-fallback', 'uninstalled test.replace: room fell back to official.home with the stale selection and progress intact')

    // Leave the uninstalled state for the final restart check.
    await close(session)
  }

  // -------------------------------------------------------------------------
  // Run 3: the uninstalled pack stays gone after restart; official 2D styles still differ.
  // -------------------------------------------------------------------------
  {
    const port = await freePort()
    const session = await launch(port)
    const { room } = session
    await waitCanvas(room, { renderer: '3d', pack: 'official.home', person: 'official.sunny', style: 'official.a2', room: 'official.sunset' })
    const afterRestart = await snapshot(room)
    assert.equal(afterRestart.installed.length, 0, 'uninstalled pack must stay removed after restart')
    assert.deepEqual(afterRestart.registry, ['official.home'])
    assert.equal(afterRestart.stored.person, 'test.person', 'stale saved selection is kept but resolves to official art')
    assert.ok(afterRestart.cups >= 1, 'progress must survive the uninstall restart')
    const progress = afterRestart.project
    await fullShot(room, 'native-restart-uninstalled-fallback.png')
    record('uninstall-restart-fallback', 'after restart the pack stays uninstalled and the stale selection resolves to official art; cups ' + afterRestart.cups)

    // Official A1 / A2 pixel styles remain distinguishable in the optional 2D renderer.
    const saveA1 = await room.evaluate(() => window.__nativeQA.save({ version: 2, renderer: '2d', person: 'official.sunny', style: 'official.a1', room: 'official.sunset' }))
    assert.equal(saveA1.progressUnchanged, true)
    await waitCanvas(room, { renderer: '2d', pack: 'official.home', person: 'official.sunny', style: 'official.a1', room: 'official.sunset' })
    const a1 = await canvasShot(room, 'native-official-a1-2d-canvas.png')
    const saveA2 = await room.evaluate(() => window.__nativeQA.save({ version: 2, renderer: '2d', person: 'official.sunny', style: 'official.a2', room: 'official.sunset' }))
    assert.equal(saveA2.progressUnchanged, true)
    await waitCanvas(room, { renderer: '2d', pack: 'official.home', person: 'official.sunny', style: 'official.a2', room: 'official.sunset' })
    const a2 = await canvasShot(room, 'native-official-a2-2d-canvas.png')
    assert.ok(a1.stats.colors >= 20 && a2.stats.colors >= 20)
    assert.notEqual(a1.hash, a2.hash, 'A1 and A2 must render different pixels')
    assert.equal((await snapshot(room)).project, progress)
    await fullShot(room, 'native-official-a2-2d-room.png')
    record('official-a1-a2-2d', 'optional 2D official A1/A2 render distinct pixels; progress kept')
    // Leave a clean default preference in the QA database.
    await room.evaluate(() => window.__nativeQA.save({ version: 2, renderer: '3d', person: 'official.sunny', style: 'official.a2', room: 'official.sunset' }))
    await waitCanvas(room, { renderer: '3d', pack: 'official.home', person: 'official.sunny', style: 'official.a2', room: 'official.sunset' })
    await close(session)
  }

  fs.writeFileSync(path.join(out, 'native-qa-result.json'), JSON.stringify({ appData, runs, results }, null, 2))
  console.log('ALL NATIVE QA PASSED')
})().catch((error) => { console.error('NATIVE QA FAILED: ' + error.stack); process.exit(1) })
