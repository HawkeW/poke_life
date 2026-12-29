const { chromium } = require('../apps/desktop/node_modules/playwright-core')
const fixture = require('./exercise-browser-fixture.cjs')
const fs = require('node:fs'),
  assert = require('node:assert/strict')
;(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    const context = await browser.newContext({ viewport: { width: 1100, height: 900 } })
    const p = await context.newPage(),
      result = []
    await p.addInitScript({ content: fixture })
    await p.addInitScript(() => {
      window.qaStarts = []
      window.qaRecords = []
      window.qaCues = []
      const invoke = window.__TAURI_INTERNALS__.invoke
      window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
        if (cmd === 'exercise_begin') window.qaRecords.push(args.record)
        return invoke(cmd, args)
      }
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (at, offset, ...rest) {
        window.qaStarts.push({
          at,
          offset,
          rate: this.playbackRate.value,
          loopStart: this.loopStart,
          loopEnd: this.loopEnd,
        })
        return start.call(this, at, offset, ...rest)
      }
      const osc = OscillatorNode.prototype.start
      OscillatorNode.prototype.start = function (at) {
        window.qaCues.push(at)
        return osc.call(this, at)
      }
    })
    await p.goto(process.env.EXERCISE_QA_URL || 'http://127.0.0.1:5192/')
    await p.click('#rest')
    for (const name of ['坐姿勾脚尖', '握拳 · 张手', '呼吸放松'])
      for (const seconds of [20, 60, 180, 300])
        for (const speed of [0.8, 1, 1.2]) {
          await p.getByRole('button', { name, exact: true }).click()
          await p
            .getByRole('button', { name: seconds === 20 ? '20秒' : `${seconds / 60}分钟`, exact: true })
            .click()
          await p.getByRole('button', { name: `${speed}×`, exact: true }).click()
          await p.evaluate(() => {
            window.qaCues = []
          })
          await p.getByRole('button', { name: '开始这一轮', exact: true }).click()
          await p.waitForFunction(
            () => document.querySelector('.exercise-panel').dataset.status === 'running',
          )
          const stats = await p.evaluate(() => ({
            start: window.qaStarts.at(-1),
            record: window.qaRecords.at(-1),
            firstCue: window.qaCues[0],
          }))
          assert.equal(stats.record.duration, seconds * 1000)
          assert(Math.abs(stats.start.rate - speed) < 1e-6)
          const length = stats.start.loopEnd - stats.start.loopStart
          const expected = stats.start.loopStart + (((-2.5 % length) + length) % length)
          assert(Math.abs(stats.start.offset - expected) < 1e-6)
          assert(Math.abs(stats.firstCue - stats.start.at) < 1e-6)
          await p.getByRole('button', { name: '提前结束', exact: true }).click()
          assert.equal(await p.locator('.exercise-record-banner strong').innerText(), '0')
          result.push({ name, seconds, speed, ...stats })
        }
    fs.mkdirSync('.local-tools/exercise-rhythm', { recursive: true })
    fs.writeFileSync('.local-tools/exercise-rhythm/combinations.json', JSON.stringify(result, null, 2))
    console.log('PASS audio clock and duration combinations', result.length)
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
