import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';

const atlas = existsSync(new URL('../portal/index.html',import.meta.url));
const root = new URL(atlas?'../portal/':'../',import.meta.url);
const research = new URL('research/',root);
const {readPaper,difference} = await import(new URL('paper.mjs',research));
const {project} = await import(new URL('snapshot.mjs',research));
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
  const history = project(JSON.parse(readFileSync(legacy)));
  const {data,rows} = await readPaper(bytes);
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
  ]) {
    const doc = JSON.parse(bytes);
    mutate(doc);
    await assert.rejects(readPaper(Buffer.from(JSON.stringify(doc,null,2)+'\n')));
  }
  await assert.rejects(readPaper(new Uint8Array()));
});
