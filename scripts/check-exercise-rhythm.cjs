const { chromium } = require('../apps/desktop/node_modules/playwright-core')
const fs = require('node:fs'),
  assert = require('node:assert/strict')
const fixture = require('./exercise-browser-fixture.cjs')
const url = process.env.EXERCISE_QA_URL || 'http://127.0.0.1:5192/'
fs.mkdirSync('.local-tools/exercise-rhythm', { recursive: true })
;(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    const context = await browser.newContext({ viewport: { width: 1100, height: 900 } }),
      p = await context.newPage()
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.addInitScript({
      content:
        fixture +
        ";if(localStorage.getItem('poke-life/exercise-muted')===null)localStorage.setItem('poke-life/exercise-muted','false');",
    })
    await p.addInitScript(() => {
      const Real = window.AudioContext,
        connect = AudioNode.prototype.connect
      window.qaOsc = []
      window.qaMusic = []
      window.qaFrames = []
      window.AudioContext = class extends Real {
        constructor(options) {
          super(options)
          window.qaContext = this
          window.qaStream = this.createMediaStreamDestination()
        }
      }
      AudioNode.prototype.connect = function (destination, ...rest) {
        const result = connect.call(this, destination, ...rest)
        if (destination === this.context.destination && !window.qaTap) {
          window.qaTap = this.context.createScriptProcessor(1024, 1, 1)
          const silent = this.context.createGain()
          silent.gain.value = 0
          connect.call(this, window.qaTap)
          connect.call(window.qaTap, silent)
          connect.call(silent, this.context.destination)
          window.qaTap.onaudioprocess = (e) => {
            if (window.qaPCM) window.qaPCM.push(new Float32Array(e.inputBuffer.getChannelData(0)))
            e.outputBuffer.getChannelData(0).fill(0)
          }
        }
        return result
      }
      const oscStart = OscillatorNode.prototype.start,
        bufferStart = AudioBufferSourceNode.prototype.start
      OscillatorNode.prototype.start = function (at) {
        window.qaOsc.push({ at, now: this.context.currentTime })
        return oscStart.call(this, at)
      }
      AudioBufferSourceNode.prototype.start = function (at, offset, ...rest) {
        window.qaMusic.push({ at, offset, duration: this.buffer?.duration, now: this.context.currentTime })
        return bufferStart.call(this, at, offset, ...rest)
      }
      const frame = () => {
        const stage = document.querySelector('.exercise-stage')
        if (stage && document.querySelector('.exercise-panel')?.dataset.status === 'running')
          window.qaFrames.push({
            elapsed: Number(stage.dataset.elapsed),
            clock: window.qaContext.getOutputTimestamp().contextTime,
          })
        requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
      window.qaCapture = async (ms) => {
        window.qaPCM = []
        await new Promise((resolve) => setTimeout(resolve, ms))
        const blocks = window.qaPCM
        window.qaPCM = null
        const size = blocks.reduce((sum, b) => sum + b.length, 0)
        if (!size) throw Error('No output PCM frames')
        const data = new ArrayBuffer(44 + size * 2),
          view = new DataView(data),
          rate = window.qaContext.sampleRate
        const text = (offset, value) =>
          [...value].forEach((c, i) => view.setUint8(offset + i, c.charCodeAt(0)))
        text(0, 'RIFF')
        view.setUint32(4, 36 + size * 2, true)
        text(8, 'WAVEfmt ')
        view.setUint32(16, 16, true)
        view.setUint16(20, 1, true)
        view.setUint16(22, 1, true)
        view.setUint32(24, rate, true)
        view.setUint32(28, rate * 2, true)
        view.setUint16(32, 2, true)
        view.setUint16(34, 16, true)
        text(36, 'data')
        view.setUint32(40, size * 2, true)
        let sum = 0,
          peak = 0,
          index = 0
        for (const block of blocks)
          for (const value of block) {
            sum += value * value
            peak = Math.max(peak, Math.abs(value))
            view.setInt16(44 + index++ * 2, Math.round(Math.max(-1, Math.min(1, value)) * 32767), true)
          }
        const bytes = new Uint8Array(data)
        let binary = ''
        for (let i = 0; i < bytes.length; i += 32768)
          binary += String.fromCharCode(...bytes.subarray(i, i + 32768))
        return { base64: btoa(binary), rms: Math.sqrt(sum / size), peak, duration: size / rate }
      }
    })
    await p.goto(url)
    await p.screenshot({ path: '.local-tools/exercise-rhythm/room-desktop.png' })
    assert.equal(await p.locator('#rest > span > svg').count(), 1)
    assert.equal(await p.locator('#rest > span').evaluate((e) => getComputedStyle(e).borderRadius), '50%')
    await p.click('#rest')
    assert.equal(
      await p.getByRole('button', { name: '1分钟', exact: true }).getAttribute('aria-pressed'),
      'true',
    )
    assert.equal(
      await p.getByRole('button', { name: '1×', exact: true }).getAttribute('aria-pressed'),
      'true',
    )
    await p.getByRole('button', { name: '20秒', exact: true }).click()
    const widths = await p
      .locator('.exercise-tabs button')
      .evaluateAll((buttons) => buttons.map((e) => e.getBoundingClientRect().width))
    assert(Math.max(...widths) - Math.min(...widths) < 1)
    assert.equal(
      await p
        .locator('.exercise-tabs button span')
        .first()
        .evaluate((e) => getComputedStyle(e).borderRadius),
      '0px',
    )
    await p.screenshot({ path: '.local-tools/exercise-rhythm/options-desktop.png' })
    for (const zoom of [0.8, 1.25, 1.5]) {
      await p.evaluate((value) => {
        document.documentElement.style.zoom = String(value)
      }, zoom)
      await p.screenshot({ path: `.local-tools/exercise-rhythm/desktop-zoom-${zoom}.png` })
      assert(await p.locator('.exercise-panel').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
    }
    await p.evaluate(() => {
      document.documentElement.style.zoom = ''
    })
    const results = []
    for (const [label, name] of [
      ['坐姿勾脚尖', 'feet'],
      ['握拳 · 张手', 'hands'],
      ['呼吸放松', 'breath'],
    ]) {
      await p.getByRole('button', { name: label, exact: true }).click()
      assert.equal(
        await p.locator('.exercise-tabs button[aria-pressed="true"] .exercise-selected').count(),
        1,
      )
      await p.getByRole('button', { name: '开始这一轮', exact: true }).click()
      await p.waitForFunction(() => document.querySelector('.exercise-panel').dataset.status === 'running')
      const output = await p.evaluate(() => window.qaCapture(3600))
      assert(output.rms > 0.002 && output.peak < 1)
      fs.writeFileSync(
        `.local-tools/exercise-rhythm/${name}-output.wav`,
        Buffer.from(output.base64, 'base64'),
      )
      await p.waitForFunction(() => Number(document.querySelector('.exercise-stage').dataset.impact) > 0.7)
      await p.screenshot({ path: `.local-tools/exercise-rhythm/${name}-desktop.png` })
      await p.setViewportSize({ width: 390, height: 844 })
      await p.screenshot({ path: `.local-tools/exercise-rhythm/${name}-narrow.png` })
      assert(await p.locator('.exercise-panel').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
      await p.setViewportSize({ width: 1100, height: 900 })
      if (name === 'feet') {
        await p.getByRole('button', { name: '暂停', exact: true }).click()
        await p.waitForTimeout(120)
        const before = await p.locator('.exercise-stage').getAttribute('data-elapsed')
        const silence = await p.evaluate(() => window.qaCapture(600))
        assert(silence.rms < 0.0001)
        assert.equal(await p.locator('.exercise-stage').getAttribute('data-elapsed'), before)
        await p.getByRole('button', { name: '继续', exact: true }).click()
      }
      if (name === 'hands') {
        await p.evaluate(() => {
          Object.defineProperty(document, 'hidden', { configurable: true, value: true })
          document.dispatchEvent(new Event('visibilitychange'))
        })
        await p.waitForFunction(() => document.querySelector('.exercise-panel').dataset.status === 'paused')
        await p.waitForTimeout(120)
        const silence = await p.evaluate(() => window.qaCapture(600))
        assert(silence.rms < 0.0001)
        await p.evaluate(() => {
          Object.defineProperty(document, 'hidden', { configurable: true, value: false })
          document.dispatchEvent(new Event('visibilitychange'))
        })
        assert.equal(await p.locator('.exercise-panel').getAttribute('data-status'), 'paused')
        await p.getByRole('button', { name: '继续', exact: true }).click()
      }
      if (name === 'breath') {
        await p.getByRole('button', { name: '静音音乐', exact: true }).click()
        await p.waitForTimeout(150)
        const silence = await p.evaluate(() => window.qaCapture(600))
        assert(silence.rms < 0.0001)
        await p.getByRole('button', { name: '开启音乐', exact: true }).click()
      }
      await p.waitForFunction(
        () => document.querySelector('.exercise-panel').dataset.status === 'completed',
        null,
        { timeout: 35000 },
      )
      if (name === 'feet') {
        await p.getByRole('button', { name: '重试保存', exact: true }).click()
      }
      await p.waitForFunction(() => document.querySelector('.exercise-message')?.textContent === '已记录')
      assert.equal(
        await p.locator('.exercise-record-banner strong').innerText(),
        String(results.length + 1),
      )
      const stats = await p.evaluate(() => {
        const onsets = window.qaOsc.filter((c) => c.at >= c.now - 0.015)
        const frames = window.qaFrames
        const errors = []
        for (let at = 2500; at < 17500; at += 1250) {
          const frame = frames.find((f) => f.elapsed >= at)
          if (frame) errors.push(frame.elapsed - at)
        }
        return {
          musicStarts: window.qaMusic.length,
          cues: onsets.length,
          minLookahead: Math.min(...onsets.map((c) => c.at - c.now)),
          visualGridErrorMaxMs: Math.max(...errors),
        }
      })
      results.push({ name, rms: output.rms, peak: output.peak, ...stats })
      await p.evaluate(() => {
        window.qaFrames = []
        window.qaOsc = []
        window.qaMusic = []
      })
    }
    await p.screenshot({ path: '.local-tools/exercise-rhythm/completed.png' })
    await p.getByRole('button', { name: '运动历史', exact: true }).click()
    assert.equal(await p.locator('.history-action').count(), 3)
    await p.screenshot({ path: '.local-tools/exercise-rhythm/history.png' })
    await p.getByRole('button', { name: '返回运动', exact: true }).click()
    await p.getByRole('button', { name: '静音音乐', exact: true }).click()
    await p.reload()
    await p.click('#rest')
    assert.equal(await p.locator('.exercise-record-banner strong').innerText(), '3')
    assert.equal(
      await p.getByRole('button', { name: '开启音乐', exact: true }).getAttribute('aria-pressed'),
      'true',
    )
    await p.getByRole('button', { name: '开始这一轮', exact: true }).click()
    await p.waitForTimeout(1000)
    await p.getByRole('button', { name: '提前结束', exact: true }).click()
    assert.equal(await p.locator('.exercise-record-banner strong').innerText(), '3')
    await p.getByRole('button', { name: '换动作', exact: true }).click()
    await p.waitForTimeout(120)
    const silence = await p.evaluate(() => window.qaCapture(600))
    assert(silence.rms < 0.0001)
    assert.deepEqual(errors, [])
    fs.writeFileSync(
      '.local-tools/exercise-rhythm/result.json',
      JSON.stringify(
        {
          results,
          completed: 3,
          reopen: 3,
          interruptedCount: 0,
          retryDuplicateCount: 0,
          mutePersisted: true,
          background: 'injected visibilitychange only',
          errors,
        },
        null,
        2,
      ),
    )
    console.log('PASS', JSON.stringify(results))
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
