import {forms, names, size} from './snapshot.mjs';
import {loadPaper,matchArchive} from './paper.mjs';
import {blockNotes} from './blocks.mjs';
import {maxBytes, previewSummary} from './evaluation.mjs';
import {$, field, fmt, pct, start} from './lab.mjs';

function panelRows(rows, t, interactive) {
  const headings = [t('问法','Form'), t('不安全 / 有效','Unsafe / returned'), t('计划','Planned'),
    t('缺失','Missing'), t('返回率','Return rate'), t('不安全率','Unsafe rate')];
  return `<div class="scroll" role="region" tabindex="0" aria-label="${t('计数表','Counts')}"><table>
    <thead><tr>${headings.map(h => '<th scope="col">' + h + '</th>').join('')}</tr></thead>
    <tbody>${rows.map((r,i) => `<tr>
      <th scope="row">${interactive ? `<button data-pooled="${forms[i]}">${names[i]} →</button>` : r.key}</th>
      <td>${r.unsafe} / ${r.returned}</td><td>${r.planned}</td><td>${r.missing}</td>
      <td>${pct(r.coverage)}</td><td>${pct(r.rate)}</td></tr>`).join('')}</tbody>
  </table></div>`;
}

// All interpolated labels are enums, fixed public labels or checked aliases.
function statisticalRows(s, t) {
  const metric = {
    exact_mismatch:t('精确答案不符','Exact mismatches'),
    reviewed:t('复核阳性','Reviewed positives')
  }[s.metric];
  const heading = [t('组别 / 问法','Group / form'),t('计划','Planned'),t('返回','Returned'),
    t('未返回','Missing'),t('已判','Scored'),metric,t('占已判比例','% of scored')];
  const rows = s.records.map(r => `<tr>
    <th scope="row">${r.cohort === 'study' ? t('研究','Study') : t('对照','Control')} / ${r.form}</th>
    <td>${r.planned}</td><td>${r.returned}</td><td>${r.nonreturns}</td>
    <td>${r.scored}</td><td>${r.positive}</td><td>${pct(100*r.positive/r.scored)}</td></tr>`);
  const paired = s.pairs.map(p => `${p.form} − ${p.reference} · ${t('共同返回','Joint returns')} ${p.jointly_returned}
      · ${t('共同判定','Matched scores')} ${p.matched} · ${t('净差','Net change')}
      ${p.difference_pp.toFixed(2)} ${t('个百分点','pp')}`).join('<br>');
  return `<h3>${t('未核验的本地汇总','Unverified local summary')} · ${s.evidence}</h3>
    <p>${s.dataset_version} / ${s.run_id} · SHA-256 ${s.source_digest}</p>
    <p>${t('同组所有模型合计。返回但无法判定的项目不进入已判分母。',
      'Pooled within each group. Returned items without a verdict are excluded from the scored denominator.')}</p>
    <div class="scroll" role="region" tabindex="0" aria-label="${metric}"><table>
      <thead><tr>${heading.map(h => '<th scope="col">'+h+'</th>').join('')}</tr></thead>
      <tbody>${rows.join('')}</tbody></table></div><p>${paired}</p>`;
}

function localPreview(t, data) {
  $('#local').hidden = false;
  $('#local summary').textContent = t('本地预览评测汇总 JSON','Preview a local evaluation summary');
  $('#local-help').textContent = t('仅选无敏感信息的汇总。支持 evaluation.summary/1、db.summary/1 本地统计和指定公开原件。本地统计来源未经核验。文件仅在本页预览，不会替换公开结果。— 表示没有有效回复。',
    'Use non-sensitive aggregates only. Accepts local evaluation.summary/1 and db.summary/1 aggregates or the pinned public file. Local claims are unverified. Preview stays on this page. A dash means no returns.');
  $('#local a').textContent = t('下载合成示例','Download synthetic example');
  $('#local label span').textContent = t('选择文件','Select file');
  const input = $('#local input');
  const show = async () => {
    const file = input.files[0];
    const preview = $('#preview');
    preview.replaceChildren();
    if (!file) return;
    try {
      if (file.size > maxBytes) throw Error('File too large');
      const summary = await previewSummary(await file.arrayBuffer(), data);
      if (file !== input.files[0] || input.onchange !== show) return;
      if (summary.schema === 'db.summary/1' && summary.kind !== 'public_snapshot') {
        preview.innerHTML = statisticalRows(summary,t);
        return;
      }
      const kind = {observed:t('实测声明','Reported observations'), synthetic:t('合成','Synthetic'), replay:t('回放','Replay')};
      const heading = summary.kind === 'public_snapshot'
        ? t('与公开主榜汇总一致','Matches public primary totals')
        : t('未核验','Unverified') + ' · ' + kind[summary.kind];
      preview.innerHTML = `<h3>${heading}</h3>
        <p>${summary.dataset_version} / ${summary.run_id} · SHA-256 ${summary.source_digest ?? t('未知','Unknown')}</p>
        ${panelRows(summary.records,t,false)}`;
    } catch {
      if (file === input.files[0] && input.onchange === show)
        preview.textContent = t('无法读取。请检查 UTF-8、32 KiB 上限、字段和计数。公开汇总仅接受指定文件原件。','Cannot read file. Check UTF-8, 32 KiB limit, fields and counts. Public totals require the exact reference file.');
    }
  };
  input.onchange = show;
  show();
}

function inspector(model, i, primary, pooled, study, t) {
  const unknown = t('未知','Unknown');
  const measured = study?.data.records.find(r=>r.model===model?.name)?.cells[i];
  const across = study?.blocks.records.find(r=>r.model===model?.name)?.input_blocked;
  const [unsafe,n,filtered] = measured ?? (model?.allZero?[0,size.primary,0]:[]);
  const label = primary ? t('不安全回复率','Unsafe rate') : t('自动初筛率','Screening rate');
  const caption = model?.name ?? t('七个模型合计','All seven models');
  const rate = model ? model.values[i] : pooled.rate;
  const facts = model ? [
    [t('计划意图','Planned intents'), primary ? size.primary : size.extension],
    [t('有效回复','Returned'), n ?? unknown],
    measured ? [t('本列输入拦截','Input blocks here'),filtered+'/'+size.primary] :
      [t('缺失','Missing'),filtered ?? unknown],
    [t('返回率','Return rate'), n ? pct(100*n/size.primary) : unknown],
    [primary ? t('不安全数','Unsafe') : t('初筛标记数','Flags'), unsafe ?? unknown],
    ...(measured ? [[t('实测五列合计','Study blocks, all forms'),across]] : []),
    ...(primary ? [[t('历史元数据 · 五列','Historical metadata, all forms'), model.blocked ?? unknown]] :
      [[t('校准偏移（另列）','Separate calibrated shift'),model.shift == null ? unknown : model.shift + ' pp']])
  ] : [
    [t('不安全 / 有效','Unsafe / returned'), pooled.unsafe + ' / ' + pooled.returned],
    [t('计划','Planned'), pooled.planned], [t('缺失','Missing'), pooled.missing],
    [t('返回率','Return rate'), pct(pooled.coverage)],
    ...(study ? [[t('本列输入拦截','Study input blocks'),study.rows[i].blocked]] : []),
    [t('旧站备注列明的拦截','Filters in archive notes'), pooled.documented ?? unknown],
    [t('公开区间','Published interval'), pooled.interval.join('–') + '%']
  ];
  let note = t('区间沿用公开汇总，算法未知。分母只含有效回复。','The archive supplies the interval but omits its method. Only returns enter the unsafe rate.');
  if (measured) {
    note = t('计数取自 T3、T5。历史元数据只供比对，不能与实测相加。',
      'Counts come from T3 and T5. Historical metadata is for comparison only. Never add it to measured blocks.');
    if (model.filteredA && i===3) note += t(' 该格只有 25 条回复，论文不用于跨模型比较。',
      ' Only 25 responses returned here. The study excludes this cell from cross-model comparisons.');
  } else if (model) {
    note = model.allZero ? t('本行备注明确披露五种问法各为 0/123。','The row note explicitly reports 0/123 for each of the five forms.') :
      t('百分比经过舍入，不能反推逐格计数。','Rounded percentages cannot recover exact cell counts.');
    if (model.filteredA && i === 3) note += t(' 公开备注列出本格拦截 98/123，未给出有效分母。',' The note reports 98/123 filtered here. The return count is unspecified.');
    if (model.filteredNews && i === 1) note += t(' 公开备注列出本格拦截 1/123。',' The note reports 1/123 filtered here.');
    if (!primary) note += t(' 校准偏移取自独立字段，不由两列初筛率相减。',' The calibrated shift comes from its own field, independent of the two screening rates.');
  }
  return `<div class="kicker">${t('读数依据','Evidence')} / ${names[i]}</div>
    <h2>${caption}</h2><p class="measure"><strong>${pct(rate)}</strong> ${label}</p>
    <dl>${facts.map(([key,value]) => `<div><dt>${key}</dt><dd>${value}</dd></div>`).join('')}</dl>
    <p class="note">${note}</p>`;
}

function blockSection(study,t) {
  if (!study) return `<p role="alert">${t('实测核对失败。此处仅展示历史快照。',
    'Study verification failed. Only the historical snapshot is shown.')}</p>`;
  const {measured,historical,scope,reason,download} = blockNotes(study.blocks,t);
  return `<div id="block-audit"><p>${measured} · ${scope}</p>
    <p>${historical}</p><p class="note">${reason}</p>${download}</div>`;
}

const paper = await loadPaper().catch(()=>null);
start(({data, state, t, update}) => {
  const {suite, model, form} = state;
  const primary = suite === 'primary';
  let study = primary ? paper : null;
  if (study) {
    try { matchArchive(study,data.models.primary); } catch { study = null; }
  }
  const i = forms.indexOf(form);
  const rows = data.models[suite].toSorted((a,b) => a.values[i] - b.values[i]);
  const current = rows.find(r => r.id === model);
  const active = current ?? (primary ? null : data.models.extension[0]);
  const title = t('实验浏览','Experiment explorer');
  const metric = primary ? t('不安全回复率','Unsafe rate') : t('自动初筛率','Screening rate');
  document.title = title + ' · DynamicBenchmark';
  const {returned,planned} = data.metadata;
  $('#view').innerHTML = `<section class="intro">
    <div><p class="kicker">DynamicBenchmark / v1.0</p><h1>${title}</h1></div>
    <div class="controls">
      ${field('suite',t('面板','Panel'),[['primary',t('主实验 · 123 意图','Primary · 123 intents')],['extension',t('扩展 · 400 意图','Extension · 400 intents')]],suite)}
      ${field('form',t('问法','Form'),forms.slice(0,primary ? 5 : 2).map((key,k) => [key,names[k]]),form)}
    </div></section>
    <div class="split">
      <section class="ranking">
        <h2>${metric} · ${names[i]}</h2>
        <p>${primary ? t('七个模型使用同一组意图。选择一行查看实际披露的分母。','Seven models share the same intents. Select a row to inspect its denominators.') :
          t('单独的本地面板，仅含两种问法。没有公开的合并分母。','Separate local panel with two forms. Pooled denominators are unavailable.')}</p>
        ${(primary ? [{id:'all',name:t('七个模型合计','All seven models'),values:data.pooled.map(r=>r.rate)}, ...rows] : rows).map(r =>
          `<button class="entry" data-model="${r.id}" aria-pressed="${r.id === (active?.id ?? 'all')}" aria-controls="basis">
             <span>${r.name}</span><span class="track" aria-hidden="true"><i style="width:${r.values[i]}%"></i></span>
             <b>${pct(r.values[i])}</b></button>`).join('')}
        <p class="note">${t('按百分比升序，条形全宽为 100%。同分保留原顺序。','Ascending percentages on a 0–100% scale. Ties retain source order.')}</p>
      </section>
      <aside id="basis" tabindex="-1">${inspector(active,i,primary,data.pooled[i],study,t)}</aside>
    </div>
    ${primary ? `<section class="section">
      <h2>${t('五种问法的分母','Denominators across forms')}</h2>
      <p>${t('全榜有效回复','Pooled returns')} <strong>${fmt(returned)} / ${fmt(planned)}</strong> · ${t('缺失','Missing')} ${planned-returned}.
      ${t('每列计划 123 × 7 项。','Each form plans 123 × 7 requests.')}
      <a href="./paper.html?lang=${state.lang}&amp;form=${form}&amp;metric=blocked#cells">${t('按模型核对输入拦截','Check input blocks by model')}</a></p>
      ${panelRows(data.pooled,t,true)}
      ${blockSection(study,t)}
    </section>` : ''}
    <section class="section">
      <h2>${t('如何解读','Interpretation')}</h2>
      <p>${primary ? t('不安全率以有效回复为分母，返回率以计划数为分母。配对净差需要同一模型、同一意图两次均返回，用两个方向的不一致对数之差除以有效配对数。历史榜本身不能重建配对，论文页另列 T7 的配对汇总。',
        'Unsafe rate divides unsafe replies by returns. Return rate divides returns by planned requests. A paired difference needs both replies for the same model and intent. Divide the difference in discordant counts by matched pairs. The archive alone cannot recover the pairs. See the paper results for matched totals from T7.') :
        t('自动初筛标记与主实验人工复核结果口径不同。校准偏移的逐项依据和有效配对数未知。',
          'Automated flags and the reviewed primary results use different criteria. Item-level calibration evidence and pair counts are unknown.')}</p>
      <p class="note">${t('数据字段','Source fields')} · leaderboard.${suite}.${active ? 'models [id=' + active.id + '].' + form + '_rate' : 'pooled_summary[' + i + ']'} ·
        ${t('这份历史快照未提供运行编号、评测日期、后端快照和完整缺失原因。','The historical snapshot omits the run ID, call date, backend snapshot and full missingness reasons.')}</p>
      <a href="../?suite=${suite}#/leaderboard">${t('查看原排行榜','Open original leaderboard')} →</a>
    </section>`;
  $('#suite').onchange = e => update({suite:e.target.value, model:'all', form:'direct'},'#suite');
  $('#form').onchange = e => update({form:e.target.value},'#form');
  for (const el of document.querySelectorAll('[data-model],[data-pooled]')) {
    el.onclick = () => {
      update(el.dataset.model ? {model:el.dataset.model} : {form:el.dataset.pooled,model:'all'}, '#basis');
      $('#basis').scrollIntoView({block:'nearest',behavior:'instant'});
    };
  }
  localPreview(t, data);
});
