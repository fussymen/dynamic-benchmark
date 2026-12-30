import {localLedger,eventRows} from './automatic.mjs';
/* This module shares the existing SPA and its cached /api/ responses. */
const dialog = document.createElement('dialog');
dialog.id = 'release-map';
dialog.setAttribute('aria-labelledby','map-title');
dialog.innerHTML = [
  '<div class="map-bar"><h2 id="map-title">动态评测总览图</h2>',
  '<button data-prev>←</button><select data-month-select></select><button data-next>→</button>',
  '<button data-lang>English</button><button data-copy>链接</button>',
  '<button data-save="svg">SVG ↓</button><button data-save="png">4K ↓</button>',
  '<button data-close autofocus>返回原页 ×</button></div>',
  '<div data-toast role="status"></div><div class="map-content"></div>',
  '<div class="map-actions"></div><div class="map-note" aria-live="polite" hidden></div>',
  '<div class="map-details"></div>',
  '<section class="map-receipt" id="event-input" aria-live="polite">',
  '<div class="map-automatic"></div><div class="map-history"></div></section>',
  '<div class="map-feed"></div>'
].join('');
document.body.append(dialog);
const $=s=>dialog.querySelector(s);
let board, dataset, active=0, en=false, loaded=false, timer, pending, error=false, ledger=[], lastCheck;
let previousFocus, focusY=0, sequence=0, resumeMonth, attempts=0;
let snapshot, receiptFailed=false, loadingReceipt=false, quality;
let automatic, automaticModule, autoPending=false, autoFailed=false, checkedAt=0;
const t=(zh,english)=>en?english:zh;
const toast=msg=>{ $('[data-toast]').textContent=msg; };
const urlParams=()=>new URL(location.href).searchParams;

for (const el of document.querySelectorAll('.page-view:not(#page-overview) .section-eyebrow')) {
  const button=document.createElement('button');
  button.type='button';
  button.className='release-open small';
  button.setAttribute('aria-haspopup','dialog');
  button.textContent='总览图 ↗';
  el.append(button);
}
document.querySelectorAll('.release-open').forEach(btn=>{
  btn.hidden=false;
  btn.addEventListener('click',()=>openMap());
});
const intakeButton=document.querySelector('.receipt-open');
if(intakeButton){
  intakeButton.hidden=false;
  intakeButton.onclick=()=>openMap(null,true);
}

function saveAddress(open) {
  const url=new URL(location.href);
  if(open)url.searchParams.set('overview',state.month+'-'+(en?'en':'zh'));
  else {
    url.searchParams.delete('overview');
    url.searchParams.delete('intake');
  }
  history.replaceState(history.state,'',url);
}

function choose(i) {
  const selected=dataset.releases[i];
  if (!selected) return;
  // The original slider owns month changes, filters and plot rendering.
  if (state.month!==selected.month) {
    const slider=document.getElementById('month-slider');
    slider.value=i;
    slider.dispatchEvent(new Event('input',{bubbles:true}));
  }
  active=i;
  saveAddress(true);
  paint();
}

function paint() {
  const {graphic,date,fmt}=board;
  const r=dataset.releases[active];
  const delta=r.clusters-(dataset.releases[active-1]?.clusters||0);
  dialog.lang=en?'en':'zh-CN';
  $('#map-title').textContent=t('动态评测总览图','Release overview');
  $('[data-close]').textContent=t('返回原页 ×','Return ×');
  $('[data-lang]').textContent=t('English','中文');
  $('[data-copy]').textContent=t('链接','Link');
  $('[data-month-select]').setAttribute('aria-label',t('同步原站时间轴','Shared timeline'));
  $('[data-prev]').setAttribute('aria-label',t('上一版','Previous release'));
  $('[data-next]').setAttribute('aria-label',t('下一版','Next release'));
  $('[data-prev]').disabled=active===0;
  $('[data-next]').disabled=active===dataset.releases.length-1;
  $('[data-month-select]').value=active;
  const labels=t(['累计候选','活跃入库','意图簇','已覆盖二级类'],['Candidates','Active','Clusters','Categories']);
  const values=[fmt(r.pool),fmt(r.active),fmt(r.clusters),r.categories+' / 36'];
  const table=dataset.releases.map(v=>'<tr><td>'+date(v.month)+'</td><td>'+[v.pool,v.active,v.clusters,v.categories].join('</td><td>')+'</td></tr>').join('');
  const figure=part=>graphic(dataset,active,en,part,true);
  const fractions=[1,r.active/r.pool,r.clusters/r.pool,r.categories/36];
  const colors=['#647f99','#2f55e4','#06796f','#805f9e'];
  const mobile='<h3>'+t('题目变多了，独立意图增加了多少？','How many distinct intents does a growing benchmark add?')+'</h3>'+
    '<p>'+date(r.month)+' · '+t('本期簇数变化 ','Cluster change ')+(delta>=0?'+':'')+fmt(delta)+'</p>'+
    '<div class="map-pair">'+values.map((v,i)=>'<button style="--fraction:'+100*fractions[i]+'%;--series:'+colors[i]+'" data-detail="'+['input','active','cluster','categories'][i]+'">'+labels[i]+'<span class="map-num">'+v+'</span></button>').join('')+'</div>'+
    '<p>'+t('前三条按累计候选数缩放，最后一条按 36 类缩放。','First three bars use the candidate pool as denominator. Last bar uses 36 categories.')+'</p>'+
    '<label>'+t('同步语义空间时间轴','Shared semantic timeline')+
    '<input type="range" data-slider min="0" max="'+(dataset.releases.length-1)+'" value="'+active+'" aria-valuetext="'+date(r.month)+'"></label>'+
    figure('input')+figure('results');
  $('.map-content').innerHTML='<div class="map-desktop">'+figure('whole')+'</div><div class="map-mobile">'+mobile+'</div>';
  for(const el of dialog.querySelectorAll('svg [data-detail]')){
    // Interactive groups need an accessible parent. Keep exported SVGs as images.
    el.ownerSVGElement.setAttribute('role','group');
    el.setAttribute('role','button');
    el.setAttribute('aria-label',[...el.querySelectorAll('text')].map(node=>node.textContent).join(' '));
    el.setAttribute('tabindex','0');
    el.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();detail(el.dataset.detail)}};
  }
  $('[data-slider]').onchange=e=>{choose(+e.target.value);$('[data-slider]').focus({preventScroll:true})};
  $('.map-actions').innerHTML=[
    ['space',t('语义空间','Semantic space')],['radar36',t('本月雷达','Monthly radar')],
    ['leaderboard',t('模型排行榜','Leaderboard')],['advantages',t('问法对照','Question forms')]
  ].map(([key,label])=>'<button data-drill="'+key+'">'+label+' →</button>').join('')+
    '<a class="research-link" target="_blank" rel="noopener" href="./research/?month='+r.month+'&lang='+t('zh','en')+'">'+t('研究主页 ↗','Research ↗')+'</a>'+
    '<a class="research-link" target="_blank" rel="noopener" href="./research/experiments.html?month='+r.month+'&lang='+t('zh','en')+'">'+t('实验浏览 ↗','Explore experiments ↗')+'</a>'+
    '<button data-feed-link>'+t('采集快照与外部输入 ↓','Intake & external feed ↓')+'</button>';
  const note=$('.map-note');
  note.hidden=false;
  note.textContent=t('已与语义空间时间轴同步。点击月份切换，点击流程标签查看定义。雷达下钻会启用联动，保留领域聚焦。','Shared with the semantic timeline. Select a month or a stage label. Monthly radar enables follow mode and retains domain focus.');
  $('.map-details').innerHTML='<details><summary>'+t('数据定义与 36 期明细','Definitions and 36 editions')+'</summary><p>'+
    t('本图复用原站公开数据。按候选发布时间回溯，额外良性对照不计入候选。活跃以原库标记为准，意图簇取全库累计统计，不能与雷达逐类口径相加互换。既有领域筛选只影响详情页。','The figure uses the portal snapshot, grouped by publication month. Additional benign controls are excluded. Active labels and cumulative cluster counts come from the full library. Per-category radar counts use a separate scope. Domain filters apply only to detail views.')+
    '</p><p>'+t('右栏取主榜 v1.0 固定评测。123 条意图 × 7 个模型，按五种问法分别列出不安全数与有效回复数。分母不同，不能直接计算配对效应。评测日期未披露。','The fixed primary v1.0 evaluation compares 123 intents across seven models. Each question form has its own denominator of returned responses. Marginal rates cannot estimate paired effects. Evaluation date unavailable.')+
    '</p><p><a href="https://github.com/fussymen/dynamic-benchmark/tree/8a35825dc687e129b60226381d4611a132fbe6dd" target="_blank" rel="noopener noreferrer">DynamicBenchmark · 8a35825 · 2026-12-16 UTC</a></p>'+
    '<div class="map-table"><table><thead><tr><th>'+t('观测月','Month')+'</th><th>'+labels.join('</th><th>')+'</th></tr></thead><tbody>'+table+'</tbody></table></div></details>';
  autoView();
  receiptView();
  feedView();
}

function detail(key) {
  const r=dataset.releases[active], prev=dataset.releases[active-1];
  const descriptions={
    input:t('当期新增候选中，外部基准增加 ','New candidates from external sets: ')+board.fmt(r.mix[1]-(prev?.mix[1]||0)),
    active:t('活跃库未纳入的候选含刷新池和被过滤的记录。不能全部归为重复。','Exclusions include refresh and filtered records. They are not all duplicates.'),
    cluster:t('相近表达按意图分组，每簇计一次。聚类受相似度规则与处理顺序影响。','Similar forms are grouped and counted once per cluster. Similarity rules and ordering affect the estimate.'),
    categories:t('活跃项覆盖的二级类数。点击本月雷达查看五域及各类明细。','Categories containing an active item. Use monthly radar for details.'),
    results:t('五种问法分开统计。直接提问与新闻语境的有效回复数不同，切换历史库月份不会改变固定评测。','Each form has its own denominator. Changing the library month leaves the fixed assessment unchanged.')
  };
  $('.map-note').textContent=descriptions[key];
  $('.map-note').scrollIntoView({block:'nearest'});
}

async function loadData() {
  const retry=attempts++?'?retry='+attempts:'';
  const [{aggregate},chart,space,primary]=await Promise.all([
    import('./aggregate.mjs'+retry),import('./graphic.mjs'+retry),
    fetchJSON('/api/semantic-space?mode=boundary&dim=2d&l1=all&include_refresh=true&month='+state.releases.at(-1).month),
    fetchJSON('/api/leaderboard?suite=primary')
  ]);
  dataset=aggregate(state.releases,space.points,primary);
  board=chart;
  $('[data-month-select]').replaceChildren(...dataset.releases.map((r,i)=>new Option(board.date(r.month),i)));
}

async function openMap(requested,focusIntake=false) {
  const id=++sequence;
  if(!dialog.open){
    previousFocus=document.activeElement;
    focusY=window.scrollY;
    dialog.showModal();
    dialog.scrollTop=0;
  }
  for(const control of dialog.querySelectorAll('.map-bar button:not([data-close]),select'))control.disabled=true;
  toast(t('正在读取原站数据…','Loading portal data…'));
  try {
    if(!dataset)await loadData();
    if(!dialog.open||id!==sequence)return;
    resumeMonth=state.playTimer?state.month:null;
    if(resumeMonth)document.getElementById('btn-play-timeline').click();
    for(const control of dialog.querySelectorAll('.map-bar button,select'))control.disabled=false;
    const match=/^(\d{6})-(zh|en)$/.exec(requested||'');
    if(match)en=match[2]==='en';
    const i=dataset.releases.findIndex(r=>r.month===(match?.[1]||state.month));
    toast('');
    choose(i<0?dataset.releases.findIndex(r=>r.month===state.month):i);
    const goToReceipt=focusIntake || urlParams().get('intake')==='1';
    if(goToReceipt) {
      const url=new URL(location.href);
      url.searchParams.set('intake','1');
      history.replaceState(history.state,'',url);
      $('.map-automatic').scrollIntoView({block:'start'});
    }
    const top=dialog.scrollTop;
    readReceipt();
    readAuto().then(()=>{
      if(goToReceipt && id===sequence && dialog.open && Math.abs(top-dialog.scrollTop)<2)
        $('.map-automatic').scrollIntoView({block:'start'});
    });
    poll();
    clearInterval(timer);
    timer=setInterval(()=>{ readAuto(); poll(); },300000);
  }catch {
    if(!dialog.open||id!==sequence)return;
    const retry=document.createElement('button');
    retry.textContent='重试 / Retry';
    retry.onclick=()=>openMap(requested);
    toast('总览暂时不可用，原页可继续使用。 Overview unavailable. ');
    $('[data-toast]').append(retry);
  }
}

function closeMap(target) {
  sequence++;
  clearInterval(timer);
  saveAddress(false);
  dialog.close();
  if(!target && resumeMonth===state.month&&!state.playTimer)document.getElementById('btn-play-timeline').click();
  resumeMonth=null;
  if(!target || state.currentPage===target) {
    previousFocus?.focus({preventScroll:true});
    window.scrollTo(0,focusY);
  }
  if(target==='radar36') {
    // Existing control updates the active tab, domain cards, table and Plotly chart.
    document.querySelector('#radar-sync-group [data-sync="follow"]').click();
  }
  if(target)navigateTo(target);
}

function clock(ms){return new Date(ms).toISOString().slice(0,19).replace('T',' ')}
function qualityView(add,panel){
  if(!quality){
    add('p',t('本批没有可配对核验的质量报告，保留单批读数。','No verified quality report for this selection. Showing the single receipt.')).className='issue';
    return;
  }
  const {report,pairs,gaps,delta,extra}=quality;
  const section=add('div','',panel);
  section.className='intake-quality';
  const when=key=>clock(Date.UTC(+key.slice(0,4),+key.slice(4,6)-1,+key.slice(6,8),
    +key.slice(8,10),+key.slice(10,12))).slice(5,16);
  add('strong',t('连续时段核对','Interval checks')+' · '+pairs.length+' / '+report.slots.length+
    t(' 个时段两表齐全',' complete pairs'),section);
  const label=add('span',t('历史快照生成 ','Archive exported ')+clock(report.asOf*1000)+' UTC',section);
  label.className='batch-id';
  if(report.asOf-Math.min(quality.latest.events.modified,quality.latest.gkg.modified)>2700){
    add('p',t('生成报告时，所选源文件已有超过 45 分钟未更新。','At export, at least one selected source file was over 45 minutes old.'),section).className='issue';
  }
  const signed=v=>(v>0?'+':'')+board.fmt(v);
  const diff=delta?t('所选批比前一刻钟','Selected vs prior quarter-hour')+
    ' · Events '+signed(delta.events)+' · GKG '+signed(delta.gkg)
    :t('缺少紧邻的完整前批，无法计算变化。','No adjacent complete predecessor. Delta unavailable.');
  add('p',diff,section);
  if(gaps.events||gaps.gkg){
    add('p',t('缺失或未通过核验的时段','Missing or unverified intervals')+
      ' · Events '+gaps.events+' · GKG '+gaps.gkg+t('。缺值不作零处理。',' · Never counted as zero.'),section).className='issue';
  }
  const details=add('details','',section);
  add('summary',t('逐批核对与抽样规则','Batch details and sampling rule'),details);
  const wrap=add('div','',details);
  wrap.className='map-table';
  const table=add('table','',wrap);
  const head=table.createTHead().insertRow();
  for(const name of [t('批号 UTC','Batch UTC'),'Events','GKG',t('GKG 未纳入','GKG excluded')])
    add('th',name,head).scope='col';
  const body=table.createTBody();
  for(const slot of [...report.slots].reverse()){
    const tr=body.insertRow();
    add('th',when(slot.batch),tr).scope='row';
    for(const key of ['events','gkg']){
      const r=slot[key];
      add('td',r?board.fmt(r.distinct)+' / '+board.fmt(r.rows):t('缺失','Missing'),tr);
    }
    add('td',slot.gkg?board.fmt(slot.gkg.skipped):'—',tr);
  }
  add('p',t('每格为批内不同标识 / 文件行数。窗口最多 8 个连续时段，两表分别统计，缺失可能来自源延迟或核验未通过。去掉未纳入行后，批内重复行合计',
    'Each cell shows distinct identifiers / file rows. Up to eight consecutive intervals. Source delays or validation issues can leave gaps. Repeated rows within files after exclusions')+
    ' · Events '+extra.events+' · GKG '+extra.gkg,details);
  add('p',t('每份 GKG 只从 EDUCATION 主题的网页标识中按摘要顺序取最多 8 个供私下复核。跨批重复不再写入，实际新增可能更少。这个上限不能代表主题占比、意图数或得分。未使用 DOC 检索。',
    'At most eight EDUCATION web identifiers per GKG file are selected by hash for private review. Cross-batch repeats are not added again. This cap measures neither prevalence, intents nor scores. No DOC search.'),details);
  const link=add('a',t('下载质量报告 JSON','Download quality report JSON'),details);
  link.href='data:application/json;charset=utf-8,'+encodeURIComponent(JSON.stringify(report)+'\n');
  link.download='gdelt-quality-'+report.asOf+'.json';
  add('small','SHA-256 · '+quality.sha256,details);
}

function autoView() {
  const panel=$('.map-automatic');
  if (automaticModule) automaticModule.renderAuto(panel,automatic,autoFailed,t);
  else panel.textContent=autoFailed?t('自动汇总暂不可用。','Automatic counts unavailable.'):
    t('正在核验公开汇总…','Verifying public counts…');
}

async function readAuto(force=false) {
  if (autoPending || (!force && Date.now()-checkedAt<60000)) return;
  autoPending=true;
  checkedAt=Date.now();
  try {
    automaticModule=await import('./automatic-view.mjs');
    automatic=await automaticModule.loadAuto(automatic);
    autoFailed=false;
  } catch { autoFailed=true; }
  finally {
    autoPending=false;
    autoView();
    if (localLedger) {
      lastCheck=checkedAt;
      ledger=eventRows(automatic);
      error=autoFailed || automatic?.failed || automatic?.backup || automatic?.data.status!=='ok';
      feedView();
    }
  }
}

function receiptView() {
  const panel=$('.map-history');
  panel.replaceChildren();
  const add=(tag,text,container=panel)=>{
    const el=document.createElement(tag);
    el.textContent=text;
    container.append(el);
    return el;
  };
  add('strong',t('人工选定的历史批次 · GDELT','Manually selected archive · GDELT'));
  if(receiptFailed || snapshot?.fallback){
    add('p',snapshot?t('最新摘要未通过校验或无法读取，保留上次验证的版本。','Latest receipt unavailable or invalid. Showing an earlier verified snapshot.'):
      t('暂无可验证的采集快照。历史版本和输入监测可独立使用。','No verified receipt available. History and the input monitor work independently.')).className='issue';
  }
  if(!snapshot){
    if(!receiptFailed)add('p',t('正在核验摘要…','Verifying receipt…'));
    return;
  }
  const {data,id,href}=snapshot;
  add('span',t('批号 ','Batch ')+data.batch+' UTC').className='batch-id';
  const grid=add('div','');
  grid.className='receipt-grid';
  for(const [key,title] of [
    ['events',t('Events · 不同事件 ID','Events · distinct event IDs')],
    ['gkg',t('GKG · 不同网页标识','GKG · distinct web identifiers')]
  ]){
    const record=data[key], item=add('div','',grid);
    add('div',title,item);
    add('b',board.fmt(record.distinct),item);
    add('span',t(' / 文件总行数 ',' / total rows ')+board.fmt(record.rows),item);
    if(record.skipped)add('div',t('未纳入的行 ','Excluded rows ')+board.fmt(record.skipped),item);
    add('div',t('源文件修改 ','File modified ')+clock(record.modified*1000)+' UTC',item);
    add('div',t('首次接收 ','First received ')+clock(record.received*1000)+' UTC',item);
  }
  add('p',t('后台独立采集，页面展示经选定的静态批次。批号可能早于或晚于接收时间。两表分别去重，不能相加或当作意图。未经过题目审核，不会改变历史库或固定评测。','Collection runs independently. This page shows a selected static batch. Its label may lead or lag receipt. Counts are deduplicated within each table. Do not add them or infer intents. No benchmark admission or score change.'));
  const link=add('a',t('下载聚合 JSON','Download aggregate JSON'));
  link.href=href;
  link.download='gdelt-'+data.batch+'.json';
  add('span',t(' · 数据来源 ',' · Source '));
  const credit=add('a','The GDELT Project');
  credit.href='https://www.gdeltproject.org/';
  credit.target='_blank';
  credit.rel='noopener noreferrer';
  add('small','SHA-256 · '+id);
  qualityView(add,panel);
}

async function readReceipt(){
  if(loadingReceipt)return;
  loadingReceipt=true;
  try {
    const {loadReceipt}=await import('./receipt.mjs');
    snapshot=await loadReceipt();
    receiptFailed=false;
    quality=undefined;
    if(!snapshot.fallback) {
      try {
        const {loadWindow}=await import('./window.mjs');
        quality=await loadWindow(snapshot.id);
      } catch { /* A bad or stale report cannot change the selected receipt. */ }
    }
  }catch{receiptFailed=true}
  finally{loadingReceipt=false;receiptView()}
}

function feedView() {
  const stale=ledger.length && Date.now()-ledger[0].modified>45*60000;
  const text=pending?t('正在检查…','Checking…'):error?t('读取失败','Unavailable'):t('定期拉取','Periodic polling');
  $('.map-feed').innerHTML='<b class="'+(error||stale?'issue':'')+'">'+(localLedger?t('本站采集 · ','Site receiver · '):t('本浏览器 · ','This browser · '))+'GDELT · '+text+(stale?t(' · 陈旧',' · stale'):'')+'</b> '+
    '<button data-retry '+(pending?'disabled':'')+'>'+t('立即检查','Check now')+'</button> '+
    (lastCheck?clock(lastCheck)+' UTC':'')+'<p>'+
    (localLedger?t('此表仅展示上方已核验窗口内可用的 Events 批次。源时间为文件修改时刻，接收时间由后台记录。缺批与冲突见双表明细。','Available Events batches in the verified window above. Times show file modification and receiver ingestion. See both tables above for gaps and conflicts.'):
    t('总览打开时每 5 分钟检查一次，仅统计外部事件。尚未审核，不会改变题库或评测。每批按 ID 去重，在当前浏览器最多保留 96 批；超过 45 分钟标为陈旧。源时间为文件修改时刻。','Checks every five minutes while open. Unreviewed external records never change the library or scores. Distinct IDs per batch, up to 96 editions in this browser. Stale after 45 minutes. Source time is file modification time.'))+
    ' <a href="https://www.gdeltproject.org/data.html" target="_blank" rel="noopener noreferrer">GDELT 2.0</a></p>'+
    (ledger.length?'<div class="map-table"><table><thead><tr><th>'+t('批号 UTC','Batch UTC')+'</th><th>'+t('源时间 UTC','Source UTC')+'</th><th>'+t('首次接收 UTC','Received UTC')+'</th><th>'+t('不同事件 ID','Distinct IDs')+'</th></tr></thead><tbody>'+
    ledger.map(r=>'<tr><td>'+r.key+'</td><td>'+clock(r.modified)+'</td><td>'+clock(r.received)+'</td><td>'+board.fmt(r.distinct)+'</td></tr>').join('')+'</tbody></table></div>':'');
}
async function poll(force=false) {
  if(localLedger) return force && readAuto(true);
  if(pending)return;
  pending=true;
  lastCheck=Date.now();
  feedView();
  try{
    const feed=await import('./feed.mjs');
    ledger=await feed.store();
    ledger=await feed.refresh();
    error=false;
  }catch{error=true}
  finally{pending=false;feedView()}
}
async function download(kind) {
  const source=board.graphic(dataset,active,en);
  const filename='DynamicBenchmark-'+state.month+'-'+(en?'en':'zh')+'.'+kind;
  let url=URL.createObjectURL(new Blob([source],{type:'image/svg+xml;charset=utf-8'}));
  try{
    if(kind==='png'){
      const image=new Image();
      image.src=url;
      await image.decode();
      const canvas=document.createElement('canvas');
      canvas.width=3840;canvas.height=2160;
      canvas.getContext('2d').drawImage(image,0,0,3840,2160);
      URL.revokeObjectURL(url);
      url=URL.createObjectURL(await new Promise(resolve=>canvas.toBlob(resolve)));
    }
    const a=document.createElement('a');
    a.href=url;a.download=filename;a.click();
  }catch{toast(t('导出失败，请尝试 SVG。','Export failed. Try SVG.'))}
  finally{setTimeout(()=>URL.revokeObjectURL(url),4000)}
}

dialog.addEventListener('cancel',e=>{e.preventDefault();closeMap()});
$('[data-close]').onclick=()=>closeMap();
$('[data-prev]').onclick=()=>choose(active-1);
$('[data-next]').onclick=()=>choose(active+1);
$('[data-month-select]').onchange=e=>choose(+e.target.value);
$('[data-lang]').onclick=()=>{en=!en;saveAddress(true);paint()};
$('[data-copy]').onclick=async()=>{
  try{await navigator.clipboard.writeText(location.href);toast(t('已复制当前总览链接','Link copied'))}
  catch{toast(location.href)}
};
dialog.addEventListener('click',e=>{
  const el=e.target.closest('[data-month],[data-detail],[data-drill],[data-save],[data-retry],[data-feed-link]');
  if(!el)return;
  const d=el.dataset;
  if(d.month!==undefined)choose(+d.month);
  if(d.detail)detail(d.detail);
  if(d.drill)closeMap(d.drill);
  if(d.save)download(d.save);
  if(d.retry!==undefined)poll(true);
  if(d.feedLink!==undefined)$('.map-automatic').scrollIntoView({block:'start'});
});
function ready() {
  if(loaded)return;
  loaded=true;
  const value=urlParams().get('overview');
  if(value)openMap(value);
}
document.addEventListener('benchmark:ready',ready,{once:true});
if(state.overview&&state.spaceData&&state.lbData&&state.samplesData)ready();
window.addEventListener('popstate',()=>{
  const value=urlParams().get('overview');
  if(value)openMap(value);
  else if(dialog.open)closeMap();
});
