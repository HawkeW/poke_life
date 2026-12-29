const { chromium } = require('../apps/desktop/node_modules/playwright-core')
const fs = require('node:fs'),
  assert = require('node:assert/strict')
const fixture = require('./exercise-browser-fixture.cjs')
const dir = '.local-tools/exercise-rhythm'
const runId = `long-${new Date().toISOString().replace(/[:.]/g, '-')}-${process.pid}`
fs.mkdirSync(dir, { recursive: true })
;(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  let page, summary, failure, rawSnapshot
  const dump = async () => {
    if (!page) return
    const raw =
      rawSnapshot ??
      (await page.evaluate(() => ({
        starts: window.qaStarts ?? [],
        frames: window.qaFrames ?? [],
        cues: window.qaCues ?? [],
        raf: window.qaRaf ?? [],
      })))
    if (summary) rawSnapshot = raw
    fs.writeFileSync(`${dir}/${runId}-raw.json`, JSON.stringify(raw))
    fs.writeFileSync(
      `${dir}/${runId}-summary.json`,
      JSON.stringify(
        {
          runId,
          summary,
          failure: failure?.message,
          workload: process.env.EXERCISE_QA_LOAD_LABEL ?? 'not specified',
          firstOriginalFailure:
            'Original v0.5.2 first-run raw data was not retained and cannot be reconstructed.',
        },
        null,
        2,
      ),
    )
  }
  try {
    const context = await browser.newContext({ viewport: { width: 1100, height: 900 } })
    const p = await context.newPage()
    page = p
    const errors = []
    p.on('pageerror', (e) => errors.push(e.message))
    await p.addInitScript({
      content: fixture + ";localStorage.setItem('poke-life/exercise-muted','false');",
    })
    await p.addInitScript(() => {
      window.qaStarts = []
      window.qaFrames = []
      window.qaCues = []
      window.qaRaf = []
      let previous
      const cadence = (timestamp) => {
        const e = document.querySelector('.exercise-stage')
        const running = document.querySelector('.exercise-panel')?.dataset.status === 'running'
        const segment = window.qaStarts.length - 1
        const callback = performance.now()
        window.qaCurrentFrame = { timestamp, callback }
        if (running && previous?.segment === segment) {
          window.qaRaf.push({
            timestamp,
            callback,
            interval: timestamp - previous.timestamp,
            callbackInterval: callback - previous.callback,
            elapsed: Number(e.dataset.elapsed),
            segment,
          })
        }
        previous = running ? { timestamp, callback, segment } : undefined
        requestAnimationFrame(cadence)
      }
      requestAnimationFrame(cadence)
      const start = AudioBufferSourceNode.prototype.start
      AudioBufferSourceNode.prototype.start = function (at, offset, ...rest) {
        window.qaAudio = this.context
        window.qaStarts.push({
          at,
          offset,
          rate: this.playbackRate.value,
          loopStart: this.loopStart,
          loopEnd: this.loopEnd,
          elapsed: Number(document.querySelector('.exercise-stage')?.dataset.elapsed ?? 0),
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
            segment: window.qaStarts.length - 1,
            committedAt: performance.now(),
            frameCallbackAt: window.qaCurrentFrame?.callback,
            phase: e.dataset.phase,
          })
      }
      // Observe committed Vue DOM updates, rather than reading the preceding
      // animation frame before the component's rAF callback has run.
      new MutationObserver(sample).observe(document, {
        subtree: true,
        attributes: true,
        attributeFilter: ['data-elapsed', 'data-status'],
      })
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
    await p.screenshot({ path: `${dir}/${runId}-resumed.png` })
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
      const frames = window.qaFrames
      const drift = (f) => {
        const start = starts[f.segment]
        const expected = Math.max(start.elapsed, start.elapsed + (f.clock - start.at) * 1000)
        return f.elapsed - expected
      }
      const drifts = frames.map(drift)
      const legacy = frames
        .filter((f) => f.elapsed > 15000 && f.elapsed < 299000)
        .map((f) => f.elapsed - (f.clock - anchor) * 1000)
      const percentile = (values, p) =>
        [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * p)]
      const first = frames.filter((f) => f.elapsed < 45000).map(drift)
      const last = frames.filter((f) => f.elapsed > 270000).map(drift)
      return {
        starts,
        offset,
        clockDriftRangeMs: Math.max(...drifts) - Math.min(...drifts),
        legacyWindow: {
          fromMs: 15000,
          toMs: 299000,
          clockDriftRangeMs: Math.max(...legacy) - Math.min(...legacy),
          frames: legacy.length,
        },
        fullWindow: {
          fromMs: Math.min(...frames.map((f) => f.elapsed)),
          toMs: Math.max(...frames.map((f) => f.elapsed)),
          segments: starts.map((_, i) => frames.filter((f) => f.segment === i).length),
          phases: [...new Set(frames.map((f) => f.phase))],
        },
        clockDriftCentral98RangeMs: percentile(drifts, 0.99) - percentile(drifts, 0.01),
        clockAccumulatedDriftMs: percentile(last, 0.5) - percentile(first, 0.5),
        frameCadence: {
          samples: window.qaRaf.length,
          over45ms: window.qaRaf.filter((f) => f.interval > 45).length,
          callbackOver45ms: window.qaRaf.filter((f) => f.callbackInterval > 45).length,
          maxIntervalMs: Math.max(...window.qaRaf.map((f) => f.interval)),
          maxCallbackIntervalMs: Math.max(...window.qaRaf.map((f) => f.callbackInterval)),
          longFrames: window.qaRaf.filter((f) => f.interval > 45 || f.callbackInterval > 45),
          maxCommitWorkMs: Math.max(
            ...frames
              .filter((f) => f.frameCallbackAt !== undefined)
              .map((f) => f.committedAt - f.frameCallbackAt),
          ),
          slowCommits: frames.filter(
            (f) => f.frameCallbackAt !== undefined && f.committedAt - f.frameCallbackAt > 45,
          ),
        },
        maxSchedulerLatenessMs: Math.max(...window.qaCues.map((c) => (c.scheduled - c.at) * 1000)),
        oscillatorCount: window.qaCues.length,
        world: JSON.parse(localStorage.getItem('qa/exercise-world')),
        frames: frames.length,
      }
    })
    summary = result
    await dump()
    // Persist full-window committed-frame error and actual independent rAF
    // cadence before enforcing either original 45ms hard assertion.
    fs.writeFileSync(`${dir}/long-result.json`, JSON.stringify({ ...result, errors }, null, 2))
    assert.equal(result.offset, 300000)
    assert.equal(result.world.tasks.length, 1)
    assert.equal(result.world.tasks[0].exercise.duration, 300000)
    assert(result.clockDriftRangeMs < 45)
    assert(result.legacyWindow.clockDriftRangeMs < 45)
    assert(result.fullWindow.fromMs < 30 && result.fullWindow.toMs > 299900)
    assert.deepEqual(result.fullWindow.phases, ['prepare', 'play', 'finish'])
    assert.equal(result.oscillatorCount, 74)
    assert(result.clockDriftCentral98RangeMs < 45)
    assert(Math.abs(result.clockAccumulatedDriftMs) < 15)
    assert(result.maxSchedulerLatenessMs < 15)
    assert.equal(result.starts.length, 2)
    for (const start of result.starts) {
      assert(Math.abs(start.rate - 1.2) < 1e-6)
      assert(start.offset >= start.loopStart && start.offset < start.loopEnd)
    }
    await p.screenshot({ path: `${dir}/${runId}-completed.png` })
    await p.getByRole('button', { name: '开始这一轮', exact: true }).click()
    await p.waitForTimeout(1000)
    await p.getByRole('button', { name: '提前结束', exact: true }).click()
    assert.equal(await p.locator('.exercise-record-banner strong').innerText(), '1')
    assert.deepEqual(errors, [])
    summary = { ...result, interruptedCount: 0, duplicateCount: 0, errors }
    fs.writeFileSync(
      `${dir}/long-result.json`,
      JSON.stringify({ ...result, errors, interruptedCount: 0, duplicateCount: 0 }, null, 2),
    )
    console.log('PASS longest session', JSON.stringify(result))
    console.log('Evidence', `${dir}/${runId}-raw.json`, `${dir}/${runId}-summary.json`)
  } catch (error) {
    failure = error
    throw error
  } finally {
    await dump()
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
