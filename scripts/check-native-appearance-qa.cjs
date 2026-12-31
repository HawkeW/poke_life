// Isolated native appearance QA. Uses a separately identified QA build, so the real player save is never touched.
const fs = require('node:fs'), path = require('node:path'), cp = require('node:child_process'), net = require('node:net'), assert = require('node:assert/strict')
const { chromium } = require('../apps/desktop/node_modules/playwright-core')

const repo = path.resolve('.')
const out = path.join(repo, 'docs/verification/v0.6.0')
const exe = path.join(repo, 'apps/desktop/src-tauri/target/debug/poke-life.exe')
const delay = (ms) => new Promise((r) => setTimeout(r, ms))
const freePort = () => new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const port = s.address().port; s.close(() => resolve(port)) }) })
const results = []
function record(name, detail) { results.push({ name, detail }); console.log('PASS ' + name + ' :: ' + detail) }

async function launch(port) {
  const app = cp.spawn(exe, [], { windowsHide: true, env: { ...process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: '--remote-debugging-port=' + port }, stdio: ['ignore', 'pipe', 'pipe'] })
  app.stdout.on('data', (d) => process.stdout.write('[app] ' + d))
  app.stderr.on('data', (d) => process.stdout.write('[app-err] ' + d))
  let browser
  for (let i = 0; i < 80; i++) { try { browser = await chromium.connectOverCDP('http://127.0.0.1:' + port); break } catch { await delay(250) } }
  assert(browser, 'QA WebView did not start')
  const context = browser.contexts()[0]
  context.setDefaultTimeout(15000)
  let room, pet
  for (let i = 0; i < 240; i++) {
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
  return { app, browser, context, room, pet }
}

async function run() {
  const port = await freePort()
  const { app, browser, room, pet } = await launch(port)
  await delay(2500)
  const roomResult = await room.evaluate(() => window.__nativeQA())
  assert.equal(roomResult.window, 'room', 'the room page must report as the room window')
  const petResult = await pet.evaluate(() => window.__nativeQA())
  const roomHash = await room.evaluate(() => document.querySelector('canvas#room').toDataURL().slice(-80))
  const petHash = await pet.evaluate(() => document.querySelector('canvas').toDataURL().slice(-80))
  // The room and the pet render the style that was saved in this run, so name the files after it.
  const label = roomResult.saved.style.replace('official.', '')
  await room.screenshot({ path: path.join(out, 'native-' + label + '-room.png') })
  await pet.screenshot({ path: path.join(out, 'native-' + label + '-pet.png') })
  const payload = { label, roomResult, petResult, roomHash, petHash }
  await browser.close()
  // Windows keeps the WebView2 children alive; kill the whole tree so the next run can open its own window.
  try { cp.execSync('taskkill /PID ' + app.pid + ' /T /F', { stdio: 'ignore' }) } catch { app.kill() }
  await delay(3000)
  return payload
}

;(async () => {
  fs.mkdirSync(out, { recursive: true })
  assert(fs.existsSync(exe), 'QA build missing: ' + exe)
  const bytes = fs.readFileSync(exe)
  assert(bytes.includes(Buffer.from('com.oncew.pokelife.qa.v060')), 'QA identifier missing from the executable')
  const appData = path.join(process.env.APPDATA, 'com.oncew.pokelife.qa.v060')
  // Start from an empty QA folder so the run is reproducible and never touches the player save.
  fs.rmSync(appData, { recursive: true, force: true })
  record('isolated-build', 'QA executable uses its own identifier, so the player save directory is untouched')

  const first = await run()
  assert.equal(first.roomResult.progressUnchanged, true, 'saving an appearance must not change native progress')
  assert.ok(first.roomResult.cups >= 1, 'the QA run must hold real progress')
  assert.equal(first.petResult.restored.style, first.roomResult.restored.style, 'both windows must read the same persisted preference')
  assert.equal(first.petResult.broadcast, first.roomResult.saved.style, 'the pet window must follow the native appearance broadcast')
  record('native-first-run', `restored ${first.roomResult.restored.style}, saved ${first.roomResult.saved.style}, cups ${first.roomResult.cups}, progress unchanged`)

  const second = await run()
  assert.equal(second.roomResult.restored.style, first.roomResult.saved.style, 'a restart must restore the previously saved style')
  assert.equal(second.roomResult.progressUnchanged, true, 'saving an appearance must not change native progress')
  assert.ok(second.roomResult.cups >= first.roomResult.cups, 'native progress must survive the restart')
  assert.equal(second.petResult.restored.style, second.roomResult.restored.style, 'both windows must read the same persisted preference')
  assert.equal(second.petResult.broadcast, second.roomResult.saved.style, 'the pet window must follow the native appearance broadcast')
  record('native-restart', `restart restored ${second.roomResult.restored.style} and saved ${second.roomResult.saved.style}, cups ${second.roomResult.cups}`)
  assert.notEqual(first.roomHash, second.roomHash, 'A1 and A2 must render different pixels in the native room')
  assert.notEqual(first.petHash, second.petHash, 'A1 and A2 must render different pixels in the native pet')
  record('native-renders', 'A1 and A2 produce different room and pet renders in the native build')

  fs.writeFileSync(path.join(out, 'native-qa-result.json'), JSON.stringify({ appData, first, second, results }, null, 2))
  console.log('ALL NATIVE QA PASSED')
})().catch((error) => { console.error('NATIVE QA FAILED: ' + error.stack); process.exit(1) })







