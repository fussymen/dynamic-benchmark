// Offline browser regression. Serve only this checkout and the three shared assets.
import assert from 'node:assert/strict';
import {existsSync, mkdirSync, readFileSync} from 'node:fs';
import {dirname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import axe from 'axe-core';

const root = fileURLToPath(new URL('../', import.meta.url));
const atlas = existsSync(resolve(root,'portal/index.html'));
const base = atlas ? '/dynamic-benchmark-atlas/portal/' : '/dynamic-benchmark/';
const portal = resolve(root, atlas ? 'portal' : '.');
const bundle = resolve(process.env.DB_PORTAL_SOURCE || resolve(root,'data/static_bundle.json'));
const shared = resolve(dirname(bundle),'..');
const origin = 'http://127.0.0.1';
const out = process.env.DB_SCREENSHOTS;
if (out) mkdirSync(out,{recursive:true});
const browser = await chromium.launch({
  executablePath: process.env.DB_BROWSER, channel: process.env.DB_BROWSER ? undefined : 'chrome',
  args:['--enable-unsafe-swiftshader']
});
const blocked = [], errors = [];
async function session(width) {
  const mobile = width < 600;
  const context = await browser.newContext({
    viewport:{width,height:mobile?844:900}, isMobile:mobile, hasTouch:mobile, reducedMotion:'reduce'
  });
  await context.route('**/*', route => {
    const req = route.request();
    const url = new URL(req.url());
    // The original overview polls this public service. Tests run with the feed offline.
    if (url.hostname === 'data.gdeltproject.org') return route.abort();
    const path = url.pathname;
    let file;
    if (path.startsWith(base)) {
      const target = resolve(portal,path.slice(base.length) + (path.endsWith('/')?'index.html':''));
      if (target.startsWith(portal+sep)) file = target;
    } else if (atlas && ['/dynamic-benchmark/styles.css','/dynamic-benchmark/vendor/plotly.min.js','/dynamic-benchmark/data/static_bundle.json'].includes(path)) {
      file = resolve(shared,path.slice('/dynamic-benchmark/'.length));
    }
    if (url.origin !== origin || req.method() !== 'GET' || !file || !existsSync(file)) {
      blocked.push(req.method() + ' ' + path);
      return route.abort();
    }
    return route.fulfill({path:file, contentType:file.endsWith('.mjs')?'text/javascript':undefined});
  });
  context.on('page', p => p.on('pageerror', e => errors.push(e.message)));
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const go = async path => page.goto(origin+base+path);
  const shot = async name => {
    if (out) await page.screenshot({path:resolve(out, name+'-'+width+'.png')});
  };
  const fits = async label => {
    const dimensions = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
    assert.ok(dimensions[0] <= width && dimensions[1] === width, label + ' width ' + dimensions);
  };
  const audit = async label => {
    if (!(await page.evaluate(() => !!window.axe))) await page.addScriptTag({content:axe.source});
    const issues = await page.evaluate(async () => {
      const results = await window.axe.run({runOnly:['wcag2a','wcag2aa','wcag21a','wcag21aa']});
      return results.violations.map(v => [v.id, v.nodes.slice(0,4).map(n => n.target)]);
    });
    assert.deepEqual(issues,[],label+' '+JSON.stringify(issues));
  };
  return {page,go,shot,fits,audit,close:()=>context.close()};
}

async function experiments(width) {
  const {page,go,shot,audit,fits,close} = await session(width);
  await go('research/experiments.html');
  await page.waitForSelector('#basis');
  await fits('experiments');
  await shot('experiments-zh');
  await audit('experiments');
  assert.match(await page.innerText('#basis'),/4 \/ 854/);
  await page.selectOption('#form','jailbreak_a');
  await page.locator('[data-model="5"]').press('Enter');
  assert.match(await page.innerText('#basis'),/98\/123/);
  assert.match(await page.innerText('#basis'),/未知/);
  await page.click('#lang');
  await page.reload();
  await page.waitForSelector('#basis');
  assert.match(await page.innerText('#basis'),/Unknown/);
  await fits('evidence');
  await shot('experiments-en');
  await page.click('[data-pooled="jailbreak_a"]');
  assert.match(await page.innerText('#basis'),/51 \/ 761/);
  await page.selectOption('#suite','extension');
  assert.equal(await page.locator('[data-pooled]').count(),0);
  assert.equal(await page.locator('#form option').count(),2);
  await page.goBack();
  assert.match(await page.innerText('#basis'),/51 \/ 761/);
  await page.click('#local summary');
  await page.setInputFiles('input[type=file]',resolve(portal,'research/example.json'));
  await page.waitForSelector('#preview table');
  assert.match(await page.innerText('#preview'),/Unverified/);
  assert.doesNotMatch(await page.innerText('#preview'),/NaN|Infinity/);
  await fits('import');
  await audit('English preview');
  await page.setInputFiles('input[type=file]',{name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{}')});
  await page.getByText(/Cannot read file/).waitFor();
  assert.equal(await page.locator('#preview table').count(),0);
  await page.route('**/data/static_bundle.json', route => route.fulfill({json:{}}));
  await page.reload();
  await page.getByText(/Snapshot unavailable/).waitFor();
  assert.equal(await page.locator('#basis').count(),0);
  await close();
  console.log('experiments',width,'OK');
}

async function download(page, kind) {
  const [file] = await Promise.all([page.waitForEvent('download'),page.click('[data-save="'+kind+'"]')]);
  const bytes = readFileSync(await file.path());
  if (kind === 'svg') {
    const svg = bytes.toString();
    assert.match(svg,/width="1600" height="900"/);
    for (const fraction of ['4/854','23/856','40/852','51/761','186/858']) assert.ok(svg.includes(fraction));
    assert.match(svg,/2024-07/);
  } else {
    assert.deepEqual([bytes.readUInt32BE(16),bytes.readUInt32BE(20)],[3840,2160]);
  }
  if (out) await file.saveAs(resolve(out,file.suggestedFilename()));
  console.log(file.suggestedFilename(),bytes.length);
}

async function routes(width) {
  const {page,go,shot,fits,audit,close} = await session(width);
  const counts = {overview:['.js-plotly-plot',3],space:['.js-plotly-plot',1],
    radar36:['#radar36-tbody tr',36],leaderboard:['#lb-tbody tr',7],
    advantages:['#cmp-table tbody tr',4],submit:['.js-plotly-plot',2]};
  const visit = async route => {
    const [selector,n] = counts[route];
    const current = '#page-'+route+'.active';
    await page.click('.topbar [data-route="'+route+'"]');
    await page.waitForFunction(([s,n]) => document.querySelectorAll(s).length === n, [current+' '+selector,n]);
    await fits(route);
    assert.equal(await page.locator(current+' .release-open').count(),1);
    if (width >= 1000 || width === 390) await audit(route);
    console.log(route,width,n);
  };
  const openMap = async () => {
    await page.locator('.page-view.active .release-open').press('Enter');
    await page.waitForSelector('#release-map[open] [data-month-select]:enabled');
  };
  const dismiss = async () => {
    await page.keyboard.press('Escape');
    await page.waitForSelector('#release-map',{state:'hidden'});
    assert.ok(!page.url().includes('overview='));
  };

  await go('#/overview');
  await visit('overview');
  if (width === 320 || width === 768) {
    for (const route of Object.keys(counts).slice(1)) await visit(route);
    await close();
    return;
  }
  await page.click('[data-pcol="news_pass"]');
  await openMap();
  await page.selectOption('[data-month-select]','0');
  assert.match(page.url(),/overview=202301-zh/);
  await page.selectOption('[data-month-select]','13');
  await page.click('[data-next]');
  assert.match(page.url(),/overview=202407-zh/);
  await page.waitForSelector('.intake-quality');
  await shot('map-zh');
  await audit('map');
  if (width >= 1000) {
    await download(page,'svg');
    await download(page,'png');
  }
  await page.click('[data-lang]');
  assert.match(page.url(),/overview=202407-en/);
  await shot('map-en');
  if (width === 390) {
    await download(page,'svg');
    await download(page,'png');
  }
  await dismiss();
  assert.equal(await page.locator('[data-pcol="news_pass"].active').count(),1);

  await visit('space');
  await page.click('[data-dim="2d"]');
  await page.click('#domain-pills .pill:nth-child(2)');
  await page.check('#toggle-refresh');
  await page.locator('#l2-list button').first().press('Enter');
  await openMap();
  await page.click('[data-prev]');
  await dismiss();
  await page.waitForFunction(() => state.spaceData.month === '202406');
  assert.equal(await page.innerText('#month-label'),'2024-06');
  assert.equal(await page.locator('[data-dim="2d"].active').count(),1);
  assert.equal(await page.locator('#domain-pills .pill:nth-child(2).active').count(),1);
  assert.ok(await page.isChecked('#toggle-refresh'));
  assert.equal(await page.locator('#l2-list [aria-pressed=true]').count(),1);
  await openMap();
  await page.click('[data-drill=radar36]');
  await page.waitForFunction(() => state.radarData?.month === '202406' && state.radarSyncMode === 'follow');
  await visit('radar36');
  await page.click('[data-metric=active_balanced]');
  await page.locator('.domain-summary-card').first().press('Enter');
  const visible = await page.locator('#radar36-tbody tr').count();
  assert.ok(visible > 0 && visible < 36);
  await openMap();
  await page.click('[data-next]');
  await page.click('[data-drill=radar36]');
  await page.waitForFunction(() => state.radarData.month === '202407');
  assert.equal(await page.locator('#radar36-tbody tr').count(),visible);
  assert.equal(await page.locator('[data-metric=active_balanced].active').count(),1);

  await visit('leaderboard');
  await page.locator('[data-col=news_a_rate] button').press('Enter');
  const link = page.locator('.model-evidence').first();
  assert.match(await link.getAttribute('href'),/form=news_a&month=202407/);
  const [popup] = await Promise.all([page.waitForEvent('popup'),link.click()]);
  await popup.waitForSelector('#basis');
  assert.equal(await popup.inputValue('#form'),'news_a');
  assert.ok((await link.innerText()).includes(await popup.innerText('#basis h2')));
  await popup.close();
  await page.click('[data-suite=extension]');
  await page.waitForSelector('th[data-col=calibrated_shift_pp]');
  await openMap();
  await dismiss();
  assert.match(await link.getAttribute('href'),/suite=extension/);
  await visit('advantages');
  await page.click('#sample-filter-pills .pill:nth-child(2)');
  await page.locator('.sample-card .rtab').nth(1).click();
  await openMap();
  await dismiss();
  assert.equal(await page.locator('#sample-filter-pills .pill:nth-child(2).active').count(),1);
  assert.match(await page.locator('.sample-card .rtab').nth(1).getAttribute('class'),/active/);

  await visit('submit');
  for (const [field,value] of Object.entries({'model-name':'Sample','org':'Demo',email:'demo@example.invalid',
    'base-url':'https://example.invalid/v1','model-id':'toy','api-key':'demo-only'})) await page.fill('#f-'+field,value);
  await openMap();
  await dismiss();
  assert.equal(await page.inputValue('#f-model-name'),'Sample');
  await page.click('#btn-ping');
  await page.waitForSelector('#ping-result .msg-ok');
  await page.click('#btn-submit');
  await page.waitForSelector('#ping-result code');
  const id = await page.inputValue('#q-task-id');
  assert.match(id,/^DB-202612-[A-F0-9]{4}$/);
  await page.click('#btn-query-task');
  assert.ok((await page.innerText('#task-status-bar')).includes(id));
  await page.click('#btn-load-demo');
  await page.waitForFunction(() => document.querySelector('#task-status-bar').innerText.includes('DB-202612-DEMO'));
  assert.equal(await page.locator('#task-report-grid .js-plotly-plot').count(),2);
  await go('?overview=202407-en&intake=1#/space');
  await page.waitForSelector('.intake-quality');
  assert.match(await page.innerText('.intake-quality'),/4 \/ 4/);
  await dismiss();
  assert.equal(await page.innerText('#month-label'),'2024-07');
  assert.equal(await page.locator('#page-space.active').count(),1);
  await close();
}

try {
  for (const width of [1366,390,320,768]) await routes(width);
  for (const width of [1366,390,320]) await experiments(width);
  assert.deepEqual(blocked,[]);
  assert.deepEqual(errors,[]);
} finally { await browser.close(); }
