const { chromium } = require('../apps/desktop/node_modules/playwright-core')
const assert = require('node:assert/strict'),
  fs = require('node:fs')
const fixture = require('./exercise-browser-fixture.cjs')
const dir = '.local-tools/exercise-rewards'
const nativeFixtures = JSON.parse(
  fs.readFileSync(process.env.EXERCISE_REWARD_UI_FIXTURE || `${dir}/native-fixtures.json`, 'utf8'),
)
// Real Rust Store snapshots: no second JS implementation of settlement.
function rewardsFixture(value) {
  const RealDate = Date,
    fixed = new RealDate(`${value.record.day}T12:00:00+08:00`).getTime()
  window.Date = class extends RealDate {
    constructor(...args) {
      super(...(args.length ? args : [fixed]))
    }
    static now() {
      return fixed
    }
  }
  crypto.randomUUID = () => value.record.session
  localStorage.setItem('qa/exercise-world', JSON.stringify(value.before))
  const invoke = window.__TAURI_INTERNALS__.invoke
  let calls = 0
  window.__TAURI_INTERNALS__.invoke = async (cmd, args) => {
    if (cmd === 'exercise_begin' || cmd === 'exercise_complete') {
      if (!Object.keys(value.record).every((key) => args.record[key] === value.record[key]))
        throw Error('UI and native fixture records differ')
      if (cmd === 'exercise_begin') return value.origin
      localStorage.setItem('qa/exercise-world', JSON.stringify(value.after))
      if (calls++ === 0) throw Error('Native commit succeeded but response was lost')
      return
    }
    return invoke(cmd, args)
  }
}
;(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const results = []
  try {
    for (const value of nativeFixtures) {
      const expected = value.round === 1 ? 5 : value.round === 8 ? 15 : 0
      const context = await browser.newContext({ viewport: { width: 1100, height: 900 } })
      const p = await context.newPage(),
        errors = []
      p.on('pageerror', (e) => errors.push(e.message))
      await p.addInitScript({
        content: fixture + `;(${rewardsFixture.toString()})(${JSON.stringify(value)});`,
      })
      await p.goto(process.env.EXERCISE_QA_URL || 'http://127.0.0.1:5194/')
      await p.click('#rest')
      await p.getByRole('button', { name: value.record.label, exact: true }).click()
      await p.getByRole('button', { name: '20秒', exact: true }).click()
      await p.getByRole('button', { name: '开始这一轮', exact: true }).click()
      await p.waitForFunction(
        () => document.querySelector('.exercise-panel').dataset.status === 'completed',
        null,
        { timeout: 30000 },
      )
      await p.getByRole('button', { name: '重试保存', exact: true }).waitFor()
      assert.equal(await p.locator('.exercise-reward').count(), 0)
      assert.equal(await p.locator('.reward-card').count(), 0, 'Lost responses must not celebrate')
      await p.getByRole('button', { name: '重试保存', exact: true }).click()
      await p.waitForFunction(() => document.querySelector('.exercise-message')?.textContent === '已记录')
      assert.equal(await p.locator('.reward-card').count(), 0, 'Retries must not replay live rewards')
      const reward = await p.getByLabel('本次运动经验').innerText()
      assert.equal(reward, `人生 +${expected} · 健康 +${expected ? 5 : 0}`)
      assert.equal(await p.locator('.exercise-record-banner strong').innerText(), String(value.round))
      await p.screenshot({ path: `${dir}/round-${value.round}-desktop.png` })
      await p.setViewportSize({ width: 390, height: 844 })
      await p.getByLabel('本次运动经验').scrollIntoViewIfNeeded()
      await p.screenshot({ path: `${dir}/round-${value.round}-narrow.png` })
      await p.getByRole('button', { name: '查看本次和今日记录', exact: true }).click()
      await p.screenshot({ path: `${dir}/round-${value.round}-history.png` })
      assert(await p.locator('.exercise-panel').evaluate((e) => e.scrollWidth <= e.clientWidth + 1))
      assert.deepEqual(errors, [])
      results.push({ round: value.round, reward, errors, ledger: 'real isolated Rust Store snapshots' })
      await context.close()
    }
    fs.writeFileSync(`${dir}/result.json`, JSON.stringify(results, null, 2))
    console.log('PASS native-ledger completion UI', JSON.stringify(results))
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
