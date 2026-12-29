const { chromium } = require('../apps/desktop/node_modules/playwright-core')
const fs = require('node:fs'),
  assert = require('node:assert/strict')
const fixture = require('./exercise-browser-fixture.cjs')
const dir = '.local-tools/exercise-rhythm'
fs.mkdirSync(dir, { recursive: true })
;(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  try {
    const context = await browser.newContext({ viewport: { width: 1100, height: 900 } })
    const p = await context.newPage()
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.addInitScript({ content: fixture })
    await p.addInitScript(() => {
      window.qaStarts = []
      window.qaFrames = []
      window.qaCues = []
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (at, offset, ...rest) {
        window.qaAudio = this.context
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
        window.qaCues.push({ at, scheduled: this.context.currentTime })
        return osc.call(this, at)
      }
      const sample = () => {
        const e = document.querySelector('.exercise-stage')
        if (e && window.qaAudio && document.querySelector('.exercise-panel').dataset.status === 'running')
          window.qaFrames.push({
            elapsed: Number(e.dataset.elapsed),
            clock: window.qaAudio.getOutputTimestamp().contextTime,
          })
        requestAnimationFrame(sample)
      }
      requestAnimationFrame(sample)
    })
    await p.goto(process.env.EXERCISE_QA_URL || 'http://127.0.0.1:5192/')
    await p.click('#rest')
    await p.getByRole('button', { name: '呼吸放松', exact: true }).click()
    await p.getByRole('button', { name: '5分钟', exact: true }).click()
    await p.getByRole('button', { name: '1.2×', exact: true }).click()
    await p.getByRole('button', { name: '开始这一轮', exact: true }).click()
    await p.waitForFunction(() => Number(document.querySelector('.exercise-stage').dataset.elapsed) > 9300)
    assert(await p.getByRole('button', { name: '20秒', exact: true }).isDisabled())
    await p.getByRole('button', { name: '暂停', exact: true }).click()
    const paused = Number(await p.locator('.exercise-stage').getAttribute('data-elapsed'))
    await p.waitForTimeout(700)
    assert.equal(Number(await p.locator('.exercise-stage').getAttribute('data-elapsed')), paused)
    await p.getByRole('button', { name: '继续', exact: true }).click()
    await p.waitForFunction(() => document.querySelector('.exercise-panel').dataset.status === 'running')
    await p.screenshot({ path: `${dir}/long-resumed.png` })
    await p.waitForFunction(
      () => document.querySelector('.exercise-panel').dataset.status === 'completed',
      null,
      { timeout: 310000 },
    )
    // The fixture commits then loses the response once. Retry must preserve ID.
    await p.getByRole('button', { name: '重试保存', exact: true }).click()
    await p.waitForFunction(() => document.querySelector('.exercise-message')?.textContent === '已记录')
    const result = await p.evaluate(() => {
      const starts = window.qaStarts
      const anchor = starts.at(-1).at
      const offset = Number(document.querySelector('.exercise-stage').dataset.elapsed)
      const frames = window.qaFrames.filter((f) => f.elapsed > 15000 && f.elapsed < 299000)
      const drifts = frames.map((f) => f.elapsed - (f.clock - anchor) * 1000)
      const percentile = (values, p) =>
        [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * p)]
      const first = frames
        .filter((f) => f.elapsed < 45000)
        .map((f) => f.elapsed - (f.clock - anchor) * 1000)
      const last = frames
        .filter((f) => f.elapsed > 270000)
        .map((f) => f.elapsed - (f.clock - anchor) * 1000)
      return {
        starts,
        offset,
        clockDriftRangeMs: Math.max(...drifts) - Math.min(...drifts),
        clockDriftCentral98RangeMs: percentile(drifts, 0.99) - percentile(drifts, 0.01),
        clockAccumulatedDriftMs: percentile(last, 0.5) - percentile(first, 0.5),
        maxSchedulerLatenessMs: Math.max(...window.qaCues.map((c) => (c.scheduled - c.at) * 1000)),
        world: JSON.parse(localStorage.getItem('qa/exercise-world')),
        frames: frames.length,
      }
    })
    // Keep diagnostics even if an assertion fails. rAF samples can be one frame
    // behind audio; median drift over time distinguishes that from clock drift.
    fs.writeFileSync(`${dir}/long-result.json`, JSON.stringify({ ...result, errors }, null, 2))
    assert.equal(result.offset, 300000)
    assert.equal(result.world.tasks.length, 1)
    assert.equal(result.world.tasks[0].exercise.duration, 300000)
    assert(result.clockDriftCentral98RangeMs < 45)
    assert(Math.abs(result.clockAccumulatedDriftMs) < 15)
    assert(result.maxSchedulerLatenessMs < 15)
    assert.equal(result.starts.length, 2)
    for (const start of result.starts) {
      assert(Math.abs(start.rate - 1.2) < 1e-6)
      assert(start.offset >= start.loopStart && start.offset < start.loopEnd)
    }
    await p.screenshot({ path: `${dir}/long-completed.png` })
    await p.getByRole('button', { name: '开始这一轮', exact: true }).click()
    await p.waitForTimeout(1000)
    await p.getByRole('button', { name: '提前结束', exact: true }).click()
    assert.equal(await p.locator('.exercise-record-banner strong').innerText(), '1')
    assert.deepEqual(errors, [])
    fs.writeFileSync(
      `${dir}/long-result.json`,
      JSON.stringify({ ...result, errors, interruptedCount: 0, duplicateCount: 0 }, null, 2),
    )
    console.log('PASS longest session', JSON.stringify(result))
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
