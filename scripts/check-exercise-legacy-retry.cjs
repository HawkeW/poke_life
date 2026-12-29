const { chromium } = require('../apps/desktop/node_modules/playwright-core')
const fs = require('node:fs'),
  assert = require('node:assert/strict')
const setup =
  "\n let seq=1;const handlers=new Map();const fresh={name:'小满',started:'2026-12-29',days:{},tasks:[],library:{skills:[]},grants:[],sound:false,musicVolume:0,cliRevision:0};\n const read=()=>JSON.parse(localStorage.getItem('qa/exercise-world')||JSON.stringify(fresh));const put=s=>localStorage.setItem('qa/exercise-world',JSON.stringify(s));\n window.__TAURI_INTERNALS__={transformCallback:cb=>{const id=seq++;window['_'+id]=cb;return id},invoke:async(cmd,args={})=>{if(cmd==='plugin:event|listen'){handlers.set(args.event,args.handler);return seq++}if(cmd==='plugin:event|unlisten')return;if(cmd==='snapshot')return read();if(cmd==='grants')return read().grants;if(cmd==='exercise_preferences')return true;if(cmd==='exercise_consume_open')return false;if(cmd==='exercise_rest')return;if(cmd==='sync_status')return {server:'',username:'',connected:false,live:false,pending:0};if(cmd==='exercise_complete'){let s=read();if(!s.tasks.some(t=>t.id==='exercise/'+args.record.session)){s.tasks.push({id:'exercise/'+args.record.session,title:'陪练 · '+args.record.label,created:args.record.day,done:args.record.day,exercise:args.record,plan:{mode:'check',target:1,value:1,xp:{life:0}}});s.cliRevision++;put(s)}if(!localStorage.getItem('qa/response-lost')){localStorage.setItem('qa/response-lost','true');throw Error('模拟响应丢失')}return;}if(cmd==='save_room')return;throw Error('Unexpected QA native command '+cmd)},convertFileSrc:x=>x};\n window.__TAURI_EVENT_PLUGIN_INTERNALS__={unregisterListener:()=>{}};"
;(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  fs.mkdirSync('.local-tools', { recursive: true })
  const results = []
  try {
    for (const mode of ['ipc', 'quarantine', 'remove']) {
      const context = await browser.newContext(),
        page = await context.newPage()
      await page.addInitScript({
        content:
          setup +
          `
        const old={session:'2393d4fc-76b4-42d0-9f83-871f162228b7',action:'toe-taps',label:'legacy',day:'2026-12-29',duration:26000};
        window.original=JSON.stringify(old);localStorage.setItem('poke-life/exercise-pending',window.original);
        window.fail=true;window.calls=0;window.writes=0;window.begins=0;window.gate=false;
        const invoke=window.__TAURI_INTERNALS__.invoke;
        window.__TAURI_INTERNALS__.invoke=async(cmd,args)=>{
          if(cmd==='exercise_legacy_saved'){window.calls++;if(window.gate)await new Promise(r=>window.release=r);if(window.fail&&'${mode}'==='ipc')throw Error('ipc unavailable');return false}
          if(cmd==='exercise_complete'){window.writes++;throw Error('must not upload legacy')}
          if(cmd==='exercise_begin'){window.begins++;return {world:'f09720bd-d030-4f17-9d48-7e77bf527dc8',binding:null}}
          return invoke(cmd,args)
        };
        const set=Storage.prototype.setItem,remove=Storage.prototype.removeItem;
        Storage.prototype.setItem=function(k,v){if(window.fail&&'${mode}'==='quarantine'&&k==='poke-life/exercise-legacy-pending')throw Error('storage unavailable');return set.call(this,k,v)};
        Storage.prototype.removeItem=function(k){if(window.fail&&'${mode}'==='remove'&&k==='poke-life/exercise-pending')throw Error('remove unavailable');return remove.call(this,k)};
      `,
      })
      await page.goto(process.env.EXERCISE_QA_URL || 'http://127.0.0.1:5188/')
      await page.click('#rest')
      const retry = page.getByRole('button', { name: '\u91cd\u8bd5\u6838\u5bf9\u65e7\u8bb0\u5f55' })
      await retry.waitFor()
      assert.equal(
        await page.evaluate(() => localStorage.getItem('poke-life/exercise-pending') === window.original),
        true,
      )
      const start = page.getByRole('button', { name: '\u5f00\u59cb\u8fd9\u4e00\u8f6e' })
      assert.equal(await start.isDisabled(), true)
      await start.evaluate((el) => el.dispatchEvent(new MouseEvent('click', { bubbles: true })))
      assert.equal(await page.evaluate(() => window.begins), 0)
      await page.evaluate(() => {
        window.fail = false
        window.gate = true
      })
      await retry.click()
      await page.waitForFunction(() => !!window.release)
      assert.equal(await retry.isDisabled(), true)
      await retry.evaluate((el) => {
        el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
        el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
      })
      assert.equal(await page.evaluate(() => window.calls), 2)
      await page.evaluate(() => window.release())
      await page.waitForFunction(() => localStorage.getItem('poke-life/exercise-pending') === null)
      assert.equal(
        await page.getByRole('button', { name: '\u91cd\u8bd5\u6838\u5bf9\u65e7\u8bb0\u5f55' }).count(),
        0,
      )
      assert.equal(
        await page.evaluate(
          () => JSON.parse(localStorage.getItem('poke-life/exercise-legacy-pending')).length,
        ),
        1,
      )
      assert.equal(await page.evaluate(() => window.writes), 0)
      await page.getByRole('button', { name: '\u5f00\u59cb\u8fd9\u4e00\u8f6e' }).click()
      await page.waitForFunction(() => window.begins === 1)
      await page.screenshot({ path: '.local-tools/exercise-legacy-retry-' + mode + '.png' })
      results.push({
        mode,
        originalRetained: true,
        retryInPlace: true,
        concurrentCalls: 1,
        quarantinedOnce: true,
        uploads: 0,
        unlocked: true,
      })
      await context.close()
    }
    fs.writeFileSync('.local-tools/exercise-legacy-retry-result.json', JSON.stringify(results, null, 2))
    console.log('PASS', JSON.stringify(results))
  } finally {
    await browser.close()
  }
})().catch((e) => {
  console.error(e)
  process.exitCode = 1
})
