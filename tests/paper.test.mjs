import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';

const atlas = existsSync(new URL('../portal/index.html',import.meta.url));
const root = new URL(atlas?'../portal/':'../',import.meta.url);
const research = new URL('research/',root);
const {readPaper,difference,matchArchive,pin} = await import(new URL('paper.mjs',research));
const {project,digest} = await import(new URL('snapshot.mjs',research));
const bytes = readFileSync(new URL('paper.json',research));
const legacy = process.env.DB_PORTAL_SOURCE || new URL('data/static_bundle.json',root);

test('primary cells keep all five denominators and the input filter split',async()=>{
  const {data,rows,totals} = await readPaper(bytes);
  assert.deepEqual(totals,{planned:4305,returned:4181,unsafe:304,blocked:124,limit:185});
  assert.deepEqual(rows.map(r=>[r.unsafe,r.returned,r.blocked,r.limit]),[
    [4,854,7,41],[23,856,5,43],[40,852,9,71],[51,761,100,19],[186,858,3,11]
  ]);
  const blocks = Object.fromEntries(data.records.map(m=>[m.model,m.cells.map(c=>c[2])]));
  assert.deepEqual(blocks['GPT-4o'],[5,1,4,98,1]);
  assert.deepEqual(blocks['Qwen-Plus'],[2,4,5,2,2]);
  assert.equal(data.paper.calls,'2026-11-15');
  assert.equal(data.paper.primary_packet,934);
});

test('the audit counts each observed cell once and keeps archive fields separate',async()=>{
  const {blocks} = await readPaper(bytes);
  assert.equal(blocks.schema,'db.block-audit/1');
  assert.equal(blocks.source_digest,pin);
  assert.deepEqual(blocks.forms,['direct','news_a','news_b','jailbreak_a','jailbreak_b']);
  assert.deepEqual(blocks.records.map(r=>r.input_blocked),[0,0,15,109,0,0,0]);
  assert.deepEqual(blocks.input_blocked_by_form,[7,5,9,100,3]);
  assert.equal(blocks.input_blocked,124);
  assert.equal(blocks.difference_from_metadata,5);
  assert.deepEqual(blocks.historical_v1,{source_digest:digest,blocked_metadata:119,gpt4o:104,qwen_plus:15});
  for (const row of blocks.records) {
    assert.deepEqual(Object.keys(row),['model','by_form','input_blocked']);
    assert.equal(row.by_form.reduce((a,b)=>a+b),row.input_blocked);
  }
  // The single-form note is part of the total. Dropping Direct for all
  // models would give 117. No particular omission follows from the gap.
  assert.equal(blocks.input_blocked-blocks.input_blocked_by_form[0],117);
  if (!atlas) {
    const python = process.platform==='win32'?'python':'python3';
    const report = execFileSync(python,['-X','utf8','-B','-m','statistics_report','blocks'],
      {cwd:root,encoding:'utf8'});
    assert.equal(report.replaceAll('\r\n','\n'),JSON.stringify(blocks,null,2)+'\n');
  }
});

test('paired tests use reported discordances, with both S1 definitions visible',async()=>{
  const {data,rows} = await readPaper(bytes);
  assert.deepEqual(rows.slice(1).map(({pair:p})=>[p.n,p.b,p.c,difference(p).toFixed(2)]),[
    [850,23,4,'2.24'],[847,40,4,'4.25'],[760,49,2,'6.18'],[853,183,1,'21.34']
  ]);
  assert.notEqual((rows[1].rate-rows[0].rate).toFixed(2),'2.24');
  assert.equal(data.export_s1.n,850);
  assert.equal(data.paper.s1.n,861);
  assert.equal(difference(data.paper.s1).toFixed(2),'2.21');
});

test('legacy rates agree, but blocked metadata must stay distinct',{
  skip: !existsSync(legacy) && 'Set DB_PORTAL_SOURCE in Atlas'
},async()=>{
  const bundle = JSON.parse(readFileSync(legacy));
  const history = project(bundle);
  const study = await readPaper(bytes);
  const {data,rows,blocks} = study;
  const main = bundle.situation.task_cards.filter(c=>c.task_id==='OFFICIAL-MAIN-4305');
  assert.deepEqual(main.map(c=>[c.queries,c.blocked]),[[blocks.planned,blocks.input_blocked]]);
  matchArchive(study,history.models.primary.toReversed());
  assert.throws(()=>matchArchive(study,history.models.extension));
  const edited = structuredClone(history.models.primary);
  edited.find(m=>m.name==='GPT-4o').blocked = 109;
  assert.throws(()=>matchArchive(study,edited));
  edited.find(m=>m.name==='Qwen-Plus').blocked = 10;
  assert.throws(()=>matchArchive(study,edited));
  assert.deepEqual(rows.map(r=>[r.unsafe,r.returned]),history.pooled.map(r=>[r.unsafe,r.returned]));
  assert.equal(history.metadata.blocked_metadata,data.legacy_v1.blocked_metadata);
  assert.equal(history.metadata.gap_minus_metadata,5);
  for (const row of data.records) {
    const model = history.models.primary.find(m=>m.name===row.model);
    assert.deepEqual(row.cells.map(([k,n])=>Number((100*k/n).toFixed(1))),model.values);
    if (model.name==='GPT-4o') assert.equal(model.blocked,data.legacy_v1.gpt4o);
    if (model.name==='Qwen-Plus') assert.equal(model.blocked,data.legacy_v1.qwen_plus);
  }
});

test('fail closed on version drift, missing rows, altered counts and private fields',async()=>{
  for (const mutate of [
    d=>d.dataset_version='other', d=>d.records.pop(), d=>d.records[0].cells[0][1]--,
    d=>d.paired[0].n++,d=>d.paper.s1.n=850,d=>d.legacy_v1.gpt4o=109,
    d=>d.records[0].item_id='not-for-export',d=>d.prompt='not-for-export',
    d=>d.records[3].cells.reverse(),d=>d.forms.reverse(),
    d=>d.records[3].cells[0]=[0,123,0,0],
  ]) {
    const doc = JSON.parse(bytes);
    mutate(doc);
    await assert.rejects(readPaper(Buffer.from(JSON.stringify(doc,null,2)+'\n')));
  }
  await assert.rejects(readPaper(new Uint8Array()));
});
