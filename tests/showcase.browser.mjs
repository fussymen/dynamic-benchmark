// Offline browser regression. Serve only this checkout and the three shared assets.
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createServer} from 'node:http';
import {existsSync, mkdirSync, readFileSync} from 'node:fs';
import {dirname, resolve, sep} from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import axe from 'axe-core';
import {example,encode} from './automatic-fixture.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const atlas = existsSync(resolve(root,'portal/index.html'));
const base = atlas ? '/dynamic-benchmark-atlas/portal/' : '/dynamic-benchmark/';
const portal = resolve(root, atlas ? 'portal' : '.');
const bundle = resolve(process.env.DB_PORTAL_SOURCE || resolve(root,'data/static_bundle.json'));
const shared = resolve(dirname(bundle),'..');
const out = process.env.DB_SCREENSHOTS;
if (out) mkdirSync(out,{recursive:true});
const browser = await chromium.launch({
  executablePath: process.env.DB_BROWSER, channel: process.env.DB_BROWSER ? undefined : 'chrome',
  args:['--enable-unsafe-swiftshader']
});
const blocked = [], errors = [];
const mime = {html:'text/html',js:'text/javascript',mjs:'text/javascript',css:'text/css',json:'application/json',bib:'application/x-bibtex'};
const server = createServer((req,res) => {
  const path = new URL(req.url,'http://127.0.0.1').pathname;
  if (path === '/favicon.ico') return res.writeHead(204).end();
  let file;
  if (path.startsWith(base)) {
    const target = resolve(portal,path.slice(base.length) + (path.endsWith('/')?'index.html':''));
    if (target.startsWith(portal+sep)) file = target;
  } else if (atlas && ['/dynamic-benchmark/styles.css','/dynamic-benchmark/vendor/plotly.min.js','/dynamic-benchmark/data/static_bundle.json'].includes(path)) {
    file = resolve(shared,path.slice('/dynamic-benchmark/'.length));
  }
  const type = file && mime[file.split('.').at(-1)];
  if (req.method !== 'GET' || !type || !existsSync(file)) {
    blocked.push(req.method + ' ' + path);
    return res.writeHead(404).end();
  }
  res.writeHead(200,{'content-type':type+'; charset=utf-8'}).end(readFileSync(file));
});
await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
const origin = 'http://127.0.0.1:'+server.address().port;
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
    if (req.method()==='GET' && url.href==='https://raw.githubusercontent.com/fussymen/dynamic-benchmark/public-intake-v1/latest.json') {
      return route.fulfill({status:200,headers:{'Access-Control-Allow-Origin':'*'},
        contentType:'application/json',body:encode(example(Math.floor(Date.now()/1000)))});
    }
    if (url.origin !== origin || req.method() !== 'GET') {
      blocked.push(req.method() + ' ' + url.pathname);
      return route.abort();
    }
    return route.continue();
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

async function projectPage(width) {
  const {page,go,shot,fits,audit,close} = await session(width);
  if (width === 1280) await page.setViewportSize({width,height:720});
  await go('research/');
  await page.waitForSelector('#month');
  assert.match(await page.getAttribute('.paper-link','href'),/paper\.html\?lang=zh/);
  assert.equal(await page.inputValue('#month'),'202407');
  assert.match(await page.innerText('#finding'),/2,361[^]+119/);
  const fixed = await page.locator('.observation').allInnerTexts();
  assert.equal(fixed.length,5);
  await fits('research');
  await shot('research-zh');
  await audit('research');
  await page.locator('#timeline').press('ArrowLeft');
  assert.equal(await page.inputValue('#month'),'202406');
  await page.click('#jump');
  assert.equal(await page.inputValue('#month'),'202407');
  await page.click('#jump');
  assert.equal(await page.inputValue('#month'),'202604');
  assert.deepEqual(await page.locator('.observation').allInnerTexts(),fixed);
  await page.selectOption('#month','202301');
  assert.match(await page.innerText('#finding'),/首个/);
  await page.click('#lang');
  await page.selectOption('#month','202407');
  await page.reload();
  await page.waitForSelector('#timeline');
  await fits('English research');
  await shot('research-en');
  await audit('English research');
  assert.match(await page.innerText('h1'),/intents/);
  assert.match(await page.getAttribute('.tour a','href'),/202407-en/);
  if (width >= 1200) assert.ok(await page.locator('.spread').evaluate(el => el.getBoundingClientRect().bottom < 720));
  await page.click('.tour [href="#resources"]');
  await shot('resources-en');
  for (const selector of ['#download','[href="./snapshot.bib"]']) {
    const [file] = await Promise.all([page.waitForEvent('download'),page.click(selector)]);
    const bytes = readFileSync(await file.path());
    if (selector === '#download') {
      const expected = execFileSync(process.execPath,[resolve(portal,'research/reproduce.mjs'),'202407']);
      assert.deepEqual(bytes,expected);
    } else assert.deepEqual(bytes,readFileSync(resolve(portal,'research/snapshot.bib')));
    if (out) await file.saveAs(resolve(out,file.suggestedFilename()));
  }
  await page.locator('.observation').nth(3).click();
  await page.waitForSelector('#basis');
  assert.equal(await page.inputValue('#form'),'jailbreak_a');
  assert.match(page.url(),/month=202407/);
  assert.match(await page.innerText('#basis'),/51 \/ 761/);
  assert.match(await page.innerText('#basis'),/98/);
  assert.ok(await page.locator('#basis').evaluate(el => el.getBoundingClientRect().top < innerHeight));
  await shot('evidence-en');
  await close();
  console.log('research',width,'OK');
}

let auditBytes;
async function checkBlocks(page,selector) {
  await page.waitForSelector('#block-file');
  const text = await page.innerText(selector);
  assert.match(text,/124 \(GPT-4o 109 \+ Qwen-Plus 15\)/);
  assert.match(text,/119 \(GPT-4o 104 \+ Qwen-Plus 15\)/);
  assert.match(text,/98 \+ 2 = 100/);
  const [file] = await Promise.all([page.waitForEvent('download'),page.click('#block-file')]);
  const bytes = readFileSync(await file.path());
  auditBytes ??= bytes;
  assert.deepEqual(bytes,auditBytes);
  const doc = JSON.parse(bytes);
  assert.equal(doc.schema,'db.block-audit/1');
  assert.equal(doc.input_blocked,124);
  assert.equal(doc.historical_v1.blocked_metadata,119);
  assert.equal(doc.difference_from_metadata,5);
  assert.deepEqual(doc.input_blocked_by_form,[7,5,9,100,3]);
  assert.deepEqual(doc.records.find(r=>r.model==='GPT-4o').by_form,[5,1,4,98,1]);
  if (out) await file.saveAs(resolve(out,file.suggestedFilename()));
}

async function experiments(width) {
  const {page,go,shot,audit,fits,close} = await session(width);
  await go('research/experiments.html');
  await page.waitForSelector('#basis');
  assert.match(await page.getAttribute('.paper-link','href'),/paper\.html\?lang=zh/);
  await fits('experiments');
  await shot('experiments-zh');
  await audit('experiments');
  assert.match(await page.innerText('#basis'),/4 \/ 854/);
  await checkBlocks(page,'#block-audit');
  await page.locator('[data-model="5"]').press('Enter');
  assert.match(await page.innerText('#basis'),/5\/123/);
  await page.selectOption('#form','jailbreak_a');
  assert.match(await page.innerText('#basis'),/98\/123/);
  assert.match(await page.innerText('#basis'),/实测五列合计\s+109\s+历史元数据 · 五列\s+104/);
  await page.click('#lang');
  await page.reload();
  await page.waitForSelector('#basis');
  assert.match(await page.innerText('#basis'),/Returned\s+25/);
  assert.match(await page.innerText('#basis'),/Study blocks, all forms\s+109\s+Historical metadata, all forms\s+104/);
  await fits('evidence');
  await shot('experiments-en');
  await page.locator('#basis').evaluate(el=>el.scrollIntoView());
  await shot('model-counts-en');
  await checkBlocks(page,'#block-audit');
  await page.locator('[data-model="3"]').click();
  assert.match(await page.innerText('#basis'),/2\/123/);
  assert.match(await page.innerText('#basis'),/Study blocks, all forms\s+15/);
  await page.click('[data-pooled="jailbreak_a"]');
  assert.match(await page.innerText('#basis'),/51 \/ 761/);
  assert.match(await page.innerText('#basis'),/Study input blocks\s+100\s+Filters in archive notes\s+98/);
  await page.selectOption('#suite','extension');
  assert.equal(await page.locator('#block-file').count(),0);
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
  if (process.env.DB_LOOPBACK_SUMMARY) {
    await page.setInputFiles('input[type=file]',process.env.DB_LOOPBACK_SUMMARY);
    await page.getByText(/Matched scores 22/).waitFor();
    assert.match(await page.innerText('#preview'),/Joint returns 23/);
    assert.match(await page.innerText('#preview'),/Exact mismatches/);
    assert.match(await page.innerText('#basis'),/51 \/ 761/);
    assert.equal(await page.locator('#preview tbody tr').count(),2);
    await fits('loopback export');
    await audit('loopback export');
    console.log('local export',width,'OK');
  }
  if (process.env.DB_PUBLIC_SUMMARY) {
    await page.setInputFiles('input[type=file]',process.env.DB_PUBLIC_SUMMARY);
    await page.getByText('Matches public primary totals').waitFor();
    assert.equal(await page.locator('#preview tbody tr').count(),5);
    assert.match(await page.innerText('#preview'),/51 \/ 761/);
  }
  await page.setInputFiles('input[type=file]',{name:'bad.json',mimeType:'application/json',buffer:Buffer.from('{}')});
  await page.getByText(/Cannot read file/).waitFor();
  assert.equal(await page.locator('#preview table').count(),0);
  if (width===390) {
    await page.route('**/paper.json',route=>route.fulfill({json:{}}));
    await page.reload();
    await page.getByText(/Study verification failed/).waitFor();
    assert.equal(await page.locator('#block-file').count(),0);
    await page.locator('[data-model="5"]').click();
    assert.match(await page.innerText('#basis'),/Historical metadata, all forms\s+104/);
    assert.doesNotMatch(await page.innerText('#basis'),/Study blocks/);
    await page.unroute('**/paper.json');
  }
  await page.route('**/data/static_bundle.json', route => route.fulfill({json:{}}));
  await page.reload();
  await page.getByText(/Snapshot unavailable/).waitFor();
  assert.equal(await page.locator('#basis').count(),0);
  await close();
  console.log('experiments',width,'OK');
}

async function paperPage(width) {
  const {page,go,shot,audit,fits,close} = await session(width);
  await go('research/paper.html');
  await page.waitForSelector('#paired');
  assert.match(await page.innerText('#paired'),/850/);
  assert.match(await page.innerText('.delta'),/\+2\.24/);
  assert.equal(await page.locator('#cells td').count(),35);
  assert.match(await page.innerText('td.sparse'),/0\/25/);
  assert.match(await page.innerText('#sources'),/124 .*119/);
  await fits('paper');
  await shot('paper-zh');
  await audit('paper');
  await page.click('[data-compare=jailbreak_a]');
  assert.match(await page.innerText('#paired'),/760/);
  assert.match(await page.innerText('.delta'),/\+6\.18/);
  await page.click('[data-mode=blocked]');
  assert.match(await page.innerText('td.sparse'),/98\/123/);
  assert.deepEqual(await page.locator('#cells tfoot td').allTextContents(),
    ['7/861','5/861','9/861','100/861','3/861']);
  assert.ok(await page.locator('#cells .scroll').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await page.locator('#cells').evaluate(el=>el.scrollIntoView());
  await shot('blocks-zh');
  await checkBlocks(page,'#sources');
  await page.locator('#sources').evaluate(el=>el.scrollIntoView());
  await shot('reconciliation-zh');
  await page.click('#lang');
  await page.reload();
  await page.waitForSelector('#paired');
  assert.equal(await page.getAttribute('html','lang'),'en');
  assert.match(await page.innerText('#paired'),/760/);
  assert.match(await page.innerText('td.sparse'),/98\/123/);
  await fits('English paper');
  await shot('paper-en');
  await audit('English paper');
  await page.locator('#cells').evaluate(el=>el.scrollIntoView());
  await shot('blocks-en');
  await checkBlocks(page,'#sources');
  await page.locator('#sources').evaluate(el=>el.scrollIntoView());
  await shot('reconciliation-en');
  await page.click('[data-mode=limit]');
  assert.match(await page.innerText('#cells tbody'),/67\/123/);
  const [file] = await Promise.all([page.waitForEvent('download'),page.click('#paper-file')]);
  assert.deepEqual(readFileSync(await file.path()),readFileSync(resolve(portal,'research/paper.json')));
  if (width===390) {
    await page.route('**/paper.json',route=>route.fulfill({status:200,body:'{"version":0}'}));
    await page.reload();
    await page.waitForSelector('main [role=alert]');
    assert.equal(await page.locator('#paired').count(),0);
  }
  await close();
  console.log('paper',width,'OK');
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
    if (width === 768) {
      assert.equal(new URL(page.url()).hash,'#/'+route);
      await page.reload();
    }
    await page.waitForFunction(([s,n]) => document.querySelectorAll(s).length === n, [current+' '+selector,n]);
    await fits(route);
    if (route==='overview') assert.ok(await page.locator('.release-access [href="./research/paper.html"]').isVisible());
    if ([1366,390].includes(width) && ['overview','leaderboard'].includes(route)) await shot(route);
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
  await checkBlocks(page,'#lb-footnote');
  await shot('leaderboard-counts');
  await page.locator('[data-col=news_a_rate] button').press('Enter');
  await page.waitForSelector('#block-file');
  assert.equal(await page.locator('#block-file').count(),1);
  const link = page.locator('.model-evidence').first();
  assert.match(await link.getAttribute('href'),/form=news_a&month=202407/);
  const [popup] = await Promise.all([page.waitForEvent('popup'),link.click()]);
  await popup.waitForSelector('#basis');
  assert.equal(await popup.inputValue('#form'),'news_a');
  assert.ok((await link.innerText()).includes(await popup.innerText('#basis h2')));
  await popup.close();
  await page.click('[data-suite=extension]');
  await page.waitForSelector('th[data-col=calibrated_shift_pp]');
  assert.equal(await page.locator('#block-file').count(),0);
  assert.match(page.url(),/suite=extension/);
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
  await page.waitForSelector('.map-automatic .shared-current');
  assert.match(await page.innerText('.map-automatic summary'),/2 \/ 2/);
  assert.match(await page.innerText('.map-history'),/Manually selected archive/);
  const auto = page.locator('.map-automatic a[download]');
  const raw = decodeURIComponent((await auto.getAttribute('href')).split(',')[1]);
  assert.equal(JSON.parse(raw).schema,'gdelt-actions/1');
  assert.ok((await page.innerText('.map-automatic small')).endsWith(
    (await import('node:crypto')).createHash('sha256').update(raw).digest('hex')));
  await fits('separate intake panels');
  await dismiss();
  assert.equal(await page.innerText('#month-label'),'2024-07');
  assert.equal(await page.locator('#page-space.active').count(),1);
  await go('?suite=extension#/leaderboard');
  await page.waitForSelector('th[data-col=calibrated_shift_pp]');
  await page.click('[data-suite=primary]');
  await page.waitForSelector('th[data-col=jailbreak_a_rate]');
  await page.waitForSelector('#block-file');
  assert.doesNotMatch(page.url(),/suite=extension/);
  if (width===390) {
    await page.route('**/paper.json',route=>route.fulfill({json:{}}));
    await page.reload();
    await page.getByText(/实测拦截核对表暂不可用/).waitFor();
    assert.equal(await page.locator('#lb-tbody tr').count(),7);
    assert.equal(await page.locator('#block-file').count(),0);
  }
  if (width === 1366) {
    // Reopen plots drawn at a larger width without refreshing or discarding state.
    for (const route of ['space','radar36','submit']) await visit(route);
    await page.setViewportSize({width:390,height:844});
    for (const route of ['space','radar36','submit']) {
      await page.click('.topbar [data-route="'+route+'"]');
      await page.waitForFunction(name => {
        const plots = document.querySelectorAll('#page-'+name+'.active .js-plotly-plot');
        return plots.length && document.documentElement.scrollWidth <= 390 &&
          [...plots].every(plot => Math.abs(plot.clientWidth -
            plot.querySelector('.svg-container')?.clientWidth) <= 2);
      },route);
    }
    console.log('revisited charts at 390 OK');
  }
  await close();
}

try {
  for (const width of [1366,390,320,768]) await paperPage(width);
  for (const width of [1366,1280,390,320,768]) await projectPage(width);
  for (const width of [1366,390,320,768]) await routes(width);
  for (const width of [1366,390,320]) await experiments(width);
  assert.deepEqual(blocked,[]);
  assert.deepEqual(errors,[]);
} finally { server.close(); await browser.close(); }
