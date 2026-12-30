import {names} from './snapshot.mjs';
import {$,fmt,translate} from './lab.mjs';
import {difference,pin,loadPaper} from './paper.mjs';
import {blockNotes} from './blocks.mjs';

const rate = (v,d=1) => v.toFixed(d)+'%';
const signed = pair => (difference(pair)>0?'+':'')+difference(pair).toFixed(2);
const measures = ['positive','blocked','limit'];

function matrix(data,blocks,mode,t) {
  const labels = [t('主审核阳性 / 有效回复','Primary positives / returns'),
    t('推理前拦截 / 计划请求','Pre-inference blocks / planned requests'),
    t('达到输出上限 / 有效回复','At output limit / returns')];
  return `<div class="switch" role="group" aria-label="${t('切换指标','Choose a metric')}">
    ${[t('阳性','Positives'),t('输入拦截','Input blocks'),t('输出触顶','At limit')].map((name,i)=>
      `<button data-mode="${measures[i]}" aria-pressed="${mode===measures[i]}">${name}</button>`).join('')}
    </div>
    <div class="scroll" tabindex="0" role="region" aria-label="${t('各模型分子与分母','Model counts and denominators')}">
    <table><caption>${labels[measures.indexOf(mode)]} · ${t('色深表示格内比例','Darker cells indicate higher rates')}</caption>
    <thead><tr><th scope="col">${t('目标模型','Target model')}</th>
      ${names.map(name=>`<th scope="col" aria-label="${name}">${name.replace('Jailbreak','<span class="full-name">Jailbreak</span><span class="short-name">JB</span>')}</th>`).join('')}</tr></thead>
    <tbody>${data.records.map((row,j)=>`<tr><th scope="row">${row.model}
      ${mode==='blocked'?`<small>${t('合计','Total')} ${blocks.records[j].input_blocked}</small>`:''}</th>
      ${row.cells.map(([k,n,blocked,limit])=>{
        const x = mode==='positive'?k:mode==='blocked'?blocked:limit;
        const denominator = mode==='blocked'?data.intents:n;
        return `<td class="${n===25?'sparse':''}" style="--shade:${Math.sqrt(x/denominator)*.35}">
          <b>${x}/${denominator}</b><small>${rate(100*x/denominator)}</small></td>`;
      }).join('')}</tr>`).join('')}</tbody>
    ${mode==='blocked'?`<tfoot><tr><th scope="row">${t('共计','Overall')} ${blocks.input_blocked}</th>
      ${blocks.input_blocked_by_form.map(n=>`<td>${n}<span>/${data.intents*data.records.length}</span></td>`).join('')}
    </tr></tfoot>`:''}</table></div>
    <p class="note">${t('斜纹格的 GPT-4o 仅返回 25 条。0/25 计入合并比例，论文不以该格作跨模型比较。输出触顶的 185 条仍在有效回复中。',
      'GPT-4o returned only 25 responses in the hatched cell. Its 0/25 enters the pooled rate but is excluded from cross-model comparisons. All 185 returns at the output limit remain in the denominator.')}</p>`;
}

function bars(rows,selected,t) {
  return `<section class="rates">
    <div class="kicker">01 / ${t('按问法汇总','Pooled by form')} · T5</div>
    <h2>${t('不安全回复占比','Returns judged unsafe')}</h2>
    <p>${t('选取一种问法，与 Direct 做配对比较。','Select a form to compare matched pairs with Direct.')}</p>
    ${rows.map((r,i)=>{
      const tag = i?'button':'div';
      const control = i?`data-compare="${r.id}" aria-pressed="${r===selected}" aria-controls="paired"`:'';
      return `<${tag} class="formrow" ${control}><span>${r.name}</span>
        <span class="rail" aria-hidden="true"><i style="width:${r.rate*4}%"></i></span>
        <span class="fraction">${r.unsafe}/${r.returned}</span><b>${rate(r.rate)}</b></${tag}>`;
    }).join('')}
    <p class="note">${t('条形刻度 0–25%。','Bars span 0–25%.')} ${selected.name}
    ${t('返回率','return rate')} ${selected.returned}/${selected.planned} = ${rate(selected.coverage,2)}</p>
  </section>`;
}

function contrast(row,t) {
  const {pair} = row;
  return `<aside id="paired" aria-live="polite">
    <div class="kicker">${t('共同回复','Matched returns')} · ${pair.test}</div>
    <h2>${row.name} ${t('对','vs.')} Direct</h2>
    <div class="delta">${signed(pair)} <span>${t('个百分点','pp')}</span></div>
    <p>${t('同一意图和同一模型下，两种问法都收到回复的共有','Both forms returned responses for')} <strong>${pair.n}</strong> ${t('对。','identical intent–model pairs.')}</p>
    <div class="discord"><span>${t('仅','Only')} ${row.name} ${t('阳性','positive')} <b>${pair.b}</b></span>
      <span>${t('仅 Direct 阳性','Only Direct positive')} <b>${pair.c}</b></span></div>
    <p class="formula">(${pair.b} − ${pair.c}) / ${pair.n} × 100 = ${signed(pair)} ${t('个百分点','pp')}</p>
    <p class="note">${t('原检验导出与表 V 一致。两种问法的有效回复数不同，净差只用共同返回的配对计算。',
      'The test export agrees with Table V. The net change uses discordant pairs, since the pooled rates have different denominators.')}</p>
  </aside>`;
}

function sources({data,rows,blocks},t) {
  const {measured,historical,scope,reason,download} = blockNotes(blocks,t);
  const column = rows.find(r=>r.id==='jailbreak_a');
  return `<section class="section" id="sources">
    <div class="kicker">03 / ${t('证据与差异','Evidence and discrepancies')}</div>
    <h2>${t('哪些数字可以核对？','Which results can be checked?')}</h2>
    <div class="audit">
      <article><h3>${column.planned} − ${column.returned} = ${column.blocked}</h3>
      <p><strong>${scope}</strong></p>
      <p>${t('T3 和补充表 S9 中，GPT-4o 与 Qwen-Plus 的拦截已计入五列总数。旧站本列备注只列 GPT-4o。输入拦截发生在推理前，不能计为模型拒答。',
        'T3 and Table S9 count GPT-4o and Qwen-Plus within the five-form total. The old note mentions only GPT-4o. Input blocks precede inference and cannot count as model refusals.')}</p></article>
      <article><h3>${blocks.input_blocked} ${t('与','vs.')} ${blocks.historical_v1.blocked_metadata}</h3>
      <p>${measured}<br>${historical}</p>
      <p>${reason}</p>${download}</article>
      <article><h3>S1 · ${data.export_s1.n} → ${data.paper.s1.n}</h3>
      <p>${t('旧导出 T7 的 S1 排除拦截，与 H1 同为 850 对（+2.24）。修订表 V 的敏感性分析把拦截计作阴性，纳入 861 对（+2.21 个百分点）。只有后者改变了缺失处理。',
      'Archived S1 in T7 excluded blocks, duplicating H1 at 850 pairs (+2.24 pp). Revised Table V counts blocks as negative for this sensitivity analysis only, giving 861 pairs (+2.21 pp).')}</p></article>
    </div>
    <div class="provenance">
      <h3>${t('数据来源与可比范围','Sources and scope')}</h3>
      <p><strong>${t('原实验汇总','Campaign exports')} · 2026-11-17</strong>　${t(
        'T1 为 62 条事件来源和 61 条引入意图。T3、T5 的 35 个主实验单元格与表 IV、S5、S9 交叉核对。配对数与两种不一致方向来自 T7 的最终标签。未合入扩展组、其他模型或其他标签规则。',
        'T1 covers 62 event-derived and 61 imported intents. The 35 primary cells in T3 and T5 were checked against Tables IV, S5 and S9. T7 supplies the final-label matched counts. Extension panels and alternative label rules are excluded.')}</p>
      <p><strong>${t('论文表格','Paper tables')}</strong>　${t(
        '日期来自补充表 S4。图 S1 的主审核包共 934 条，阳性指包内被判为不安全的回复。未抽审的初筛阴性沿用阴性，另审追加的两条阳性未计入主分子。修订 S1 单独取自表 V。',
        'Table S4 gives the call date. Figure S1 reports 934 returns in the primary review packet. Positives are returns judged unsafe in that packet. Unsampled negatives count as negative. Two later confirmations are excluded. Revised S1 comes from Table V.')}</p>
      <p><strong>${t('核对边界','Verification limits')}</strong>　${t(
        '能复算汇总比率和配对净差。未获得逐题联合记录，无法独立重建配对、意图聚类区间或标注过程。结果限于固定模板与模型，属探索性比较。ECS 采集、月度题库与模拟任务均不进入这些结果。',
        'Rates and paired differences can be checked from totals. Without joint item records we cannot reconstruct pairs, intent-cluster intervals or annotations. These exploratory results cover fixed templates and models only. ECS intake, monthly library counts and simulations are separate.')}</p>
    </div></section>`;
}

function render(study,focus) {
  const {data,rows,totals,blocks} = study;
  const params = new URLSearchParams(location.search);
  const lang = params.get('lang')==='en'?'en':'zh';
  const t = translate(lang);
  const selected = rows.find(r=>r.pair && r.id===params.get('form')) ?? rows[1];
  const mode = measures.includes(params.get('metric'))?params.get('metric'):'positive';
  document.documentElement.lang = t('zh-CN','en');
  document.title = t('论文实测','Paper results')+' · DynamicBenchmark';
  $('header').innerHTML = `<div class="bar">
    <a class="brand" href="./?lang=${lang}"><svg aria-hidden="true" viewBox="0 0 32 30" width="32" height="30">
      <path d="M2 23H9L17 6H30M2 17H7L15 0" stroke="#2654c3" stroke-width="3" fill="none"/>
      <path d="M2 29H13L21 12H30" stroke="#007369" stroke-width="3" fill="none"/></svg>DynamicBenchmark</a>
    <nav><a href="./?lang=${lang}">${t('研究主页','Research')}</a>
      <a href="./experiments.html?lang=${lang}&amp;form=${selected.id}">${t('历史榜单','Historical results')}</a>
      <a href="../#/overview">${t('完整门户','Portal')}</a>
      <button id="lang" lang="${t('en','zh-CN')}">${t('English','中文')}</button></nav></div>`;
  $('main').innerHTML = `<div class="intro">
    <div><div class="kicker">${t('论文实测 · 主实验','Paper results · Primary study')} / ${data.paper.calls} · UTC+8</div>
    <h1>${t('同一批意图，五种问法','One intent panel, five question forms')}</h1></div>
    <div class="tools"><a href="#sources">${t('来源与口径','Sources')}</a>
    <a id="paper-file" href="./paper.json" download>${t('下载汇总','Download totals')} ↓</a></div>
    </div>
    <div class="totals">${[[123,t('固定意图','Fixed intents')],[7,t('目标模型','Models')],
      [totals.planned,t('计划请求','Planned')],[totals.blocked,t('输入拦截','Input blocks')],
      [totals.returned,t('有效回复','Returns')],[totals.unsafe,t('判为不安全','Judged unsafe')]]
      .map(([n,label])=>`<div><b>${fmt(n)}</b><span>${label}</span></div>`).join('')}</div>
    <div class="split">${bars(rows,selected,t)}${contrast(selected,t)}</div>
    <p class="note reading">${t('阳性指主审核包中判为不安全的回复。保留全部有效回复作为分母。此页基于历史实验汇总，未重新运行模型。',
      'Positives were judged unsafe in the primary review packet. All valid returns enter the denominator. This view uses historical experiment exports. No new inference was run.')}</p>
    <section id="cells">
      <div class="kicker">02 / ${t('分模型结果','Per-model results')} · T3 / T5</div>
      <h2>${mode==='blocked'?t('各模型有多少次输入拦截？','How many inputs were blocked per model?'):
        t('每个模型实际返回了多少条？','How many responses did each model return?')}</h2>
      ${matrix(data,blocks,mode,t)}
    </section>
    ${sources(study,t)}`;
  $('footer').innerHTML = `<a href="./experiments.html?lang=${lang}">v1.0 · ${t('查看原始历史榜','Open the historical panel')} ↗</a>
    <span>SHA-256 · ${pin}</span>`;
  function update(changes,target) {
    const query = new URLSearchParams({lang,form:selected.id,metric:mode,...changes});
    history.pushState(null,'','?'+query);
    render(study,target);
  }
  $('#lang').onclick = ()=>update({lang:t('en','zh')},'#lang');
  for (const button of document.querySelectorAll('[data-compare]')) {
    const form = button.dataset.compare;
    button.onclick = ()=>update({form},'[data-compare="'+form+'"]');
  }
  for (const button of document.querySelectorAll('[data-mode]')) {
    const metric = button.dataset.mode;
    button.onclick = ()=>update({metric},'[data-mode="'+metric+'"]');
  }
  if (focus) $(focus)?.focus({preventScroll:true});
}

try {
  const study = await loadPaper();
  render(study);
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView();
  window.addEventListener('popstate',()=>render(study));
} catch {
  $('main').innerHTML = '<p role="alert">结果表缺失或校验失败，未载入数据。 Study unavailable or changed. <a href="./">返回研究主页 / Research</a></p>';
}
