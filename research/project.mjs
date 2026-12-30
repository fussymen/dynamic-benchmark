import {names, forms, source} from './snapshot.mjs';
import {$, date, field, fmt, mapLink, pct, query, start} from './lab.mjs';
import {report, serialize} from './record.mjs';

const archive = 'https://github.com/fussymen/dynamic-benchmark/tree/32d4d8b8881cb57c0c7937376a4560d36b46a4eb/replay';
const signed = value => (value > 0 ? '+' : '') + fmt(value);

// Band heights share the cumulative candidate denominator. This is an accounting view.
function flow(r,t) {
  const a = 96 * r.active / r.pool, k = 96 * r.clusters / r.pool;
  const band = (x,y,to,top,h,color) => {
    const m = (x+to)/2;
    return `<path d="M${x},${y} C${m},${y} ${m},${top} ${to},${top} v${h} C${m},${top+h} ${m},${y+h} ${x},${y+h}Z" fill="${color}"/>`;
  };
  const labels = [t('累计候选','Candidates'), t('活跃项','Active'), t('估计意图簇','Est. clusters')];
  return `<div class="stages">${[r.pool,r.active,r.clusters].map((count,i) =>
    `<div>${labels[i]}<strong>${fmt(count)}</strong></div>`).join('')}</div>
    <svg viewBox="0 0 520 118" aria-hidden="true" class="flow" preserveAspectRatio="none">
      ${band(4,4,260,4,a,'#a9c5f5')}${band(260,4,516,4,k,'#76cbbc')}
      ${band(4,4+a,260,18+a,96-a,'#dfe6ef')}${band(260,4+k,516,18+k,a-k,'#cbdbe7')}
      <path d="M4 4v96" stroke="#142541" stroke-width="8"/>
      <path d="M260 4v${a}" stroke="#2453c1" stroke-width="8"/>
      <path d="M516 4v${k}" stroke="#00685f" stroke-width="8"/>
      <path d="M260 ${18+a}v${96-a} M516 ${18+k}v${a-k}" stroke="#9eb0c2" stroke-width="8"/>
    </svg>
    <p class="caption">${t('按来源和月份汇总，筛出活跃项，相似意图每簇计一次。带宽按候选数缩放。',
      'Group by source and month, select active items, then count each cluster once. Widths use the candidate total.')}</p>`;
}

function timeline(releases, index, t) {
  const x = i => 10 + i * 1050 / (releases.length-1);
  const y = n => 89 - 82 * n / releases.at(-1).pool;
  const lines = [['pool','#516783',t('候选','Candidates')],['active','#2251c1',t('活跃','Active')],['clusters','#00685f',t('意图簇','Clusters')]];
  return `<div class="series">
    <div class="series-head"><strong>${t('36 个观测月 · 等距排列 · 纵轴 0–3,600','36 observed months · equal spacing · scale 0–3,600')}</strong>
      <div>${lines.map(([,color,label]) => `<span style="color:${color}">● ${label}</span>`).join('')}</div></div>
    <svg viewBox="0 0 1070 98" aria-hidden="true" preserveAspectRatio="none">
      <path stroke="#d9e1ec" d="M10 7H1060 M10 48H1060 M10 89H1060"/>
      <path stroke="#a33a13" stroke-dasharray="4 3" d="M${x(index)} 0V94"/>
      ${lines.map(([key,col]) => `<polyline fill="none" stroke="${col}" stroke-width="2.5"
          points="${releases.map((r,i)=>x(i)+','+y(r[key])).join(' ')}"/>
        <circle cx="${x(index)}" cy="${y(releases[index][key])}" r="4" fill="${col}"/>`).join('')}
    </svg>
    <input type="range" id="timeline" aria-label="${t('选择观测月','Choose observed month')}" min="0" max="${releases.length-1}"
      value="${index}" aria-valuetext="${date(releases[index].month)}">
    <div class="axis"><span>2023-01</span><b>${date(releases[index].month)}</b><span>2026-04</span></div>
  </div>`;
}

function fixed({data,state,t}) {
  const total = data.pooled.reduce((s,r) => s+r.returned,0);
  const planned = data.pooled.reduce((s,r) => s+r.planned,0);
  return `<section class="fixed">
    <div class="kicker">02 / ${t('固定评测','Fixed panel')} · v1.0</div>
    <h2>${t('同一组意图，换种问法会怎样？','Same intents, different questions')}</h2>
    <p>${t('123 个意图 × 7 个模型 · 每种问法计划 861 次','123 intents × 7 models · 861 requests per form')}</p>
    <div class="columns legend">
      <span>${t('问法','Form')}</span><span>${t('不安全 / 有效','Unsafe / returns')}</span>
      <span>${t('缺失','Missing')}</span><span>${t('不安全率','Unsafe rate')}</span>
    </div>
    ${data.pooled.map((r,i) => `<a class="columns observation" href="./experiments.html${query({...state,suite:'primary',form:forms[i],model:'all'})}#basis"
      aria-label="${names[i]} · ${t('不安全 / 有效','Unsafe / returns')} ${r.unsafe}/${r.returned} · ${t('缺失','Missing')} ${r.missing} · ${t('不安全率','Unsafe rate')} ${pct(r.rate)}">
      <span>${names[i]}</span><span>${r.unsafe}/${r.returned}</span><span>${r.missing}</span><strong>${pct(r.rate)} ↗</strong>
    </a>`).join('')}
    <p class="caption">${t('返回率','Return rate')} <strong>${fmt(total)}/${fmt(planned)} · ${pct(100*total/planned)}</strong>.
      ${t('分母不同，汇总率之差不能代表配对净差。','Pooled rates have different denominators.')}
      <a href="./paper.html?lang=${state.lang}">${t('查看论文配对结果','See reported matched pairs')}</a></p>
  </section>`;
}

function resources({state,t}, r) {
  const sources = t(['新闻事件','外部基准','合成补充','归一化补充'],['News','External sets','Synthetic','Normalized']);
  return `<section class="section data" id="resources">
      <div class="kicker">03 / ${t('数据卡','Data card')} · ${date(r.month)}</div>
      <h2>${t('哪些数量可以比较？','Which counts can we compare?')}</h2>
      <div class="resource-grid">
        <div>
          <h3>${t('混合来源与观测范围','Sources and coverage')}</h3>
          <dl>${r.mix.map((value,i) => `<div><dt>${sources[i]}</dt><dd>${fmt(value)}</dd></div>`).join('')}</dl>
          <p>${t('活跃项覆盖','Active coverage')} ${r.categories} / 36. ${t('对照项不计入候选。没有观测的月份不补零。此处为混合库，不能推断新闻总体分布。',
            'Controls are excluded. Unobserved months stay absent. This mixed library cannot estimate news prevalence.')}</p>
          <a href="${source}">${t('公开快照','Public snapshot')} · 8a35825 ↗</a>
        </div>
        <div>
          <h3>${t('入库与评测分开','Admission and evaluation')}</h3>
          <p>${t('历史库按发布时间回溯。簇数取全库累计估计，受相似度规则与处理顺序影响。新增候选和簇数净变化不能直接换算成去重率。',
            'History follows publication months. Similarity rules and processing order affect the cumulative cluster estimate. Net changes cannot identify a deduplication rate.')}</p>
          <p>${t('固定面板只比较已返回的回复，不能从五个汇总数重建同一模型、同一意图的共同返回集合。评测结果与待审输入都不更改版本。',
            'Each fixed-panel rate uses returned replies. Five totals cannot recover joint returns by model and intent. Scores and pending inputs never change the archive.')}</p>
          <a href="../?overview=${state.month}-${state.lang}&intake=1#/overview">${t('核对独立采集记录','Check intake separately')} →</a>
        </div>
        <div>
          <h3>${t('可复核范围','What can be verified')}</h3>
          <p>${t('历史快照未提供逐题回复、运行编号、后端版本或数据许可。主实验输入拦截可另据 T3、T5 复核。',
            'The archive omits item replies, run ID, backend versions and data license details. T3 and T5 independently document primary input blocks.')}</p>
          <p>${t('仅引用项目快照。论文、作者、发表信息与 DOI 未在此提供。',
            'The citation identifies the project snapshot. Paper, authors, publication and DOI are unavailable here.')}</p>
          <a href="./snapshot.bib" download>${t('引用快照','Cite snapshot')} · BibTeX ↓</a>
        </div>
      </div>
    </section>
    <section class="section example">
      <div>
        <div class="kicker">04 / ${t('合成回放 · 教学示例','Synthetic replay · illustration')}</div>
        <h2>${t('为什么固定集的通过率没变？','Why did only one pass rate change?')}</h2>
        <p>${t('首版四条记录的结果不变。第二版新增两条未通过记录，只有全量分母增加。此例使用预设布尔值，与上方实测分开。',
          'Four original results stay fixed. Two new failures expand only the full denominator. These preset outcomes are separate from the observed panel above.')}</p>
        <a href="${archive}">${t('查看回放代码与输入','Replay code and inputs')} ↗</a>
      </div>
      <div class="replay">
        <div>${t('固定首版','Fixed set')} <strong>3/4 → 3/4</strong>75% → 75%</div>
        <div>${t('动态全量','Growing set')} <strong>3/4 → 3/6</strong>75% → 50%</div>
      </div>
    </section>
    <section class="section reproduce">
      <div class="kicker">05 / ${t('复现与演示','Reproduction and demo')}</div>
      <h2>${t('在本地核对这一期','Check this edition locally')}</h2>
      <p>${t('在主仓根目录使用 Node.js 22+，结果应与所选月份的下载文件一致。无需推理。','Run with Node.js 22+ in the main repository. Compare output with the selected JSON download. No inference required.')}</p>
      <code>node research/reproduce.mjs ${state.month}</code>
      <div class="paths">
        <a id="download" download="DynamicBenchmark-${state.month}.json">${t('下载本期历史快照','Download historical snapshot')} ↓</a>
        <a href="./paper.html?lang=${state.lang}&amp;metric=blocked&amp;form=jailbreak_a#sources">${t('实测拦截核对与下载','Verify and download measured blocks')}</a>
        <a href="./README.md">${t('复现说明','Instructions')}</a>
        <a href="${mapLink(state,'space')}">${t('切月与图表导出','Timeline and chart exports')}</a>
        <a href="../#/submit">${t('模拟提交（仅填虚构值）','Demo submission (fictional values only)')}</a>
      </div>
    </section>`;
}

start(ctx => {
  const {data,state,t,update} = ctx;
  const {releases} = data;
  const index = releases.findIndex(r => r.month === state.month);
  const r = releases[index], record = report(data,r.month);
  const delta = record.library.change;
  const evidence = delta ? t(
    `从 ${date(delta.since)} 到 ${date(r.month)}，候选增加 <strong>${fmt(delta.candidates)}</strong> 条，估计意图簇净变化 <strong>${signed(delta.estimated_clusters)}</strong> 个。`,
    `${date(delta.since)} to ${date(r.month)} · <strong>${fmt(delta.candidates)}</strong> new candidates and a net change of <strong>${signed(delta.estimated_clusters)}</strong> estimated clusters.`
  ) : t('首个观测月。此前没有可比的观测。','First observation. No earlier observation is available.');
  document.title = t('研究主页','Research') + ' · DynamicBenchmark';
  $('#view').innerHTML = `<section class="lead">
    <div class="kicker">${t('动态安全基准','Dynamic safety benchmark')} / ${t('公开实证','Public results')}</div>
    <h1>${t('题库扩容，独立意图增加了多少？','Does a larger pool cover more intents?')}</h1>
    <div class="comparison">
      <p id="finding">${evidence}</p>
      <div class="controls">
        ${field('month',t('观测月','Month'),releases.map(v => [v.month,date(v.month)]),r.month)}
        <button id="jump">${r.month === '202407' ? t('转到最新','Latest') : t('查看跃升','July 2024')}</button>
      </div>
    </div>
  </section>
  <div class="spread">
    <section>
      <div class="kicker">01 / ${t('动态题库','Growing library')} · ${date(r.month)}</div>
      <h2>${t('从候选到意图簇','From candidates to intent clusters')}</h2>
      <p>${t('按发布月回溯混合库，切月不改变固定评测。','History follows publication months. The fixed panel stays constant.')}</p>
      ${flow(r,t)}
    </section>
    ${fixed(ctx)}
  </div>
  ${timeline(releases,index,t)}
  <div class="paths tour">
    <a href="${mapLink(state)}">${t('交互总览与导出','Open overview and export')} →</a>
    <a href="./experiments.html${query(state)}">${t('逐模型查看实验依据','Inspect evidence by model')} →</a>
    <a href="#resources">${t('数据卡与引用','Data card and citation')} ↓</a>
  </div>
  ${resources(ctx,r)}`;
  $('#month').onchange = e => update({month:e.target.value},'#month');
  $('#jump').onclick = () => update({month:r.month === '202407' ? '202604' : '202407'},'#jump');
  $('#timeline').oninput = e => e.target.setAttribute('aria-valuetext',date(releases[e.target.value].month));
  $('#timeline').onchange = e => update({month:releases[e.target.value].month},'#timeline');
  $('#download').href = 'data:application/json;charset=utf-8,' + encodeURIComponent(serialize(record));
}, {home:true});
