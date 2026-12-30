import {loadAuto, freshness, localLedger} from './automatic.mjs';
import {compact} from './window.mjs';

export {loadAuto};

const utc = ts => new Date(ts*1000).toISOString().slice(0,19).replace('T',' ')+' UTC';
const batchLabel = s => s.replace(/(....)(..)(..)(..)(..)../,'$1-$2-$3 $4:$5 UTC');

export function renderAuto(panel, result, failed, t) {
  const expanded=panel.querySelector('details')?.open;
  panel.replaceChildren();
  const add=(tag,content,parent=panel)=>{
    const node=document.createElement(tag);
    node.textContent=content;
    parent.append(node);
    return node;
  };
  const notice = text => { add('p',text).className='issue'; };
  const header=add('div','');
  header.className='shared-heading';
  add('strong',t('自动汇总 · GDELT','Automatic counts · GDELT'),header);
  add('span',localLedger ? t('本站采集 · 同源只读','Site receiver · read only') :
    t('GitHub Actions · 公开源','GitHub Actions · public feed'),header);
  if (!result) {
    if (failed) notice(t('自动汇总暂不可用或未通过校验。下方单独保留人工选定的历史批次。',
      'Automatic counts are unavailable or invalid. The separate reviewed archive follows below.'));
    else add('p',t('正在核验公开汇总…','Verifying public counts…'));
    return;
  }
  const {data,latest,pairs,gaps,sha256}=result;
  const {stale,older,delayed}=freshness(result);
  const {status,slots,conflicts}=data;
  const stamp=add('p',t('汇总生成 ','Built ')+utc(data.asOf));
  stamp.className='shared-time';
  if (result.failed || result.backup) notice(t('最新发布不可用，已回退到上次核验的汇总。',
    'Latest publication unavailable. Showing a verified fallback.'));
  if (status==='unavailable') notice(t('上游读取失败或文件暂缺。','Source request failed or a file is missing.'));
  if (status==='limited') notice(t('来源限流，暂停请求至 ','Source backoff until ')+utc(data.retryAfter));
  if (status==='invalid') notice(t('源文件校验未通过，未采用异常读数。','Source validation failed. Invalid readings were excluded.'));
  if (conflicts.length) notice(t('同批文件内容冲突，已隔离 ','Changed files quarantined · ')+conflicts.length);
  if (latest) {
    const title=add('b',(older?t('回退至最近完整批 ','Last complete pair '):t('最新完整批 ','Latest complete pair '))+
      batchLabel(latest.batch));
    title.className='shared-pair';
    if (stale) notice(delayed ? t('汇总已超过 45 分钟，以下为历史读数。','Publication over 45 minutes old. Historical reading.') :
      t('至少一份源文件已超过 45 分钟。','A source file is over 45 minutes old.'));
    else if (!older && status==='ok' && !result.failed && !result.backup)
      add('span',t('源文件在 45 分钟内','Sources within 45 min')).className='shared-current';
    const grid=add('div','');
    grid.className='receipt-grid';
    for(const [k,label] of [
      ['events',t('Events · 不同事件 ID','Events · distinct event IDs')],
      ['gkg',t('GKG · 不同网页标识','GKG · distinct web identifiers')]
    ]){
      const item=add('div','',grid), r=latest[k];
      add('div',label,item);
      add('b',r.distinct.toLocaleString('en-US'),item);
      add('span',t(' / 总行数 ',' / rows ')+r.rows.toLocaleString('en-US'),item);
      add('div',t('源文件修改 ','Modified ')+utc(r.modified),item);
      add('div',t('首次接收 ','Received ')+utc(r.received),item);
    }
  } else {
    notice(t('暂无双表完整批次，缺失不计作零。','No complete pair yet. Missing values are not zero.'));
    if (delayed) notice(t('汇总已超过 45 分钟。','Publication over 45 minutes old.'));
  }
  add('p',localLedger ? t(
    '后台持续采集，无需保持页面打开。最近 8 个时段按表、按批去重，每 5 分钟重读汇总。与人工选批、论文 DOC 检索分开，不计入题库或评分。',
    'The receiver runs independently of visitors. Up to eight intervals, deduplicated per batch and table. This view rereads counts every five minutes. Separate from manual selection, DOC search, admission and scoring.') :
    t('公开源单独采集，计划每 20 分钟检查。两表按批内标识分别去重。未经过人工选批，不是私有后台状态或论文 DOC 检索，不进入题库或评分。',
    'Checks the public source every 20 minutes as scheduled. Distinct counts are per table and batch. No manual selection, private receiver telemetry, DOC search, admission or scoring.'));
  const details=add('details','');
  details.open=!!expanded;
  const gapText=t('缺批','Missing')+' · Events '+gaps.events+' · GKG '+gaps.gkg;
  add('summary',t('逐批核对 · 双表齐全 ','Intervals · complete ')+pairs.length+' / '+slots.length+' · '+gapText,details);
  const wrap=add('div','',details);
  wrap.className='map-table';
  const table=add('table','',wrap);
  const head=table.createTHead().insertRow();
  for (const label of [t('批号 UTC','Batch UTC'),'Events','GKG']) add('th',label,head).scope='col';
  const body=table.createTBody();
  for (const slot of slots) {
    const row=body.insertRow();
    add('th',batchLabel(slot.batch).slice(5,16),row).scope='row';
    for (const k of ['events','gkg']) {
      const r=slot[k];
      const quarantined=conflicts.includes(slot.batch+':'+k);
      const value=r?r.distinct+' / '+r.rows:quarantined?t('冲突','Conflict'):t('缺失','Missing');
      const cell=add('td',value,row);
      if (!r) cell.className='issue';
    }
  }
  add('p',t('不同标识 / 总行数。缺批含冲突和待补时段。批号可能早于或晚于源文件修改时间。',
    'Distinct IDs / rows. Missing includes conflicts and pending intervals. Batch labels can lead or lag modification times.'),details);
  const link=add('a',t('下载自动汇总 JSON','Download automatic counts JSON'));
  link.download='gdelt-public-'+data.asOf+'.json';
  link.href='data:application/json;charset=utf-8,'+encodeURIComponent(compact(data));
  add('span',t(' · 数据来源 ',' · Source '));
  const credit=add('a','The GDELT Project');
  credit.href='https://www.gdeltproject.org/';
  credit.target='_blank';
  credit.rel='noopener noreferrer';
  add('small','SHA-256 · '+sha256);
}
