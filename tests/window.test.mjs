import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync,mkdtempSync,readFileSync,readdirSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';
import {compact,digest,summarize,unpack,windowPath} from '../overview/window.mjs';
import {pathFor} from '../overview/receipt.mjs';
import {review} from '../intake/review.mjs';
import {aggregate} from '../overview/aggregate.mjs';

const bytes=x=>Buffer.from(compact(x));
const file=new URL('../data/static_bundle.json',import.meta.url);
const bundle=JSON.parse(existsSync(file)?readFileSync(file):
  execFileSync('git',['show','HEAD:data/static_bundle.json'],{
    cwd:new URL('../',import.meta.url),maxBuffer:4_000_000
  }));
const start=Date.parse('2026-01-01T00:00:00Z')/1000;
function fixture(){
  const slots=[0,1,2].map(i=>{
    const time=start+i*900;
    const record={distinct:10+i,modified:time,received:time,rows:14,sha256:'f'.repeat(64),skipped:0};
    return {batch:'2026010100'+['00','15','30'][i]+'00',events:record,
      gkg:{...record,skipped:1},schema:1};
  });
  return {asOf:start+1800,first:slots[0].batch,schema:1,slots,
    source:'The GDELT Project https://www.gdeltproject.org/',version:'gdelt-ledger/1'};
}
function sandbox(t) {
  const dir=mkdtempSync(join(tmpdir(),'gdelt-release-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  return pathToFileURL(join(dir,'index.json'));
}

test('published report matches the selected complete receipt',async()=>{
  const id=JSON.parse(readFileSync(pathFor('index')))[0];
  const win=await unpack(readFileSync(windowPath),id);
  assert.deepEqual(win.latest,JSON.parse(readFileSync(pathFor(id))));
  assert.equal(win.report.slots.length,win.pairs.length+win.report.slots.filter(x=>!x.events||!x.gkg).length);
});

test('adjacent change and duplicate counts use different denominators',()=>{
  const data=fixture();
  assert.deepEqual(summarize(data).delta,{events:1,gkg:1});
  assert.deepEqual(summarize(data).extra,{events:9,gkg:6});
  data.slots[1].events=null;
  assert.equal(summarize(data).delta,null);
  assert.deepEqual(summarize(data).gaps,{events:1,gkg:0});
  data.slots[2].gkg=null;
  assert.equal(summarize(data).latest.batch,data.first);
  assert.equal(summarize(data).delta,null);
});

test('reject omissions, tampering, private fields and version mixing',async()=>{
  for(const change of [
    d=>d.slots.splice(1,1), d=>d.slots.pop(), d=>d.slots.reverse(),
    d=>d.slots[0].events.secret='private', d=>d.version='v0', d=>d.schema=2,
    d=>d.slots[0].events.received=d.asOf+30, d=>d.slots[0].gkg.skipped=20,
    d=>d.slots[0].batch=d.slots[1].batch, d=>d.source='external',
  ]){
    const d=fixture();change(d);assert.throws(()=>summarize(d));
  }
  const report=fixture(),id=await digest(report.slots.at(-1));
  await assert.rejects(unpack(bytes({report,sha256:'e'.repeat(64)}),id));
  await assert.rejects(unpack(bytes({report,sha256:await digest(report)}),'e'.repeat(64)));
});

test('review defaults to no writes, checks approval and advances only to complete pair',async t=>{
  const out=sandbox(t), d=fixture(), dir=new URL('.',out);
  d.slots[2].events=null;
  const raw=bytes(d), hash=await digest(d);
  const status=await review(raw,undefined,out,d.asOf);
  assert.equal(status.selected,d.slots[1].batch);
  assert.equal(status.action,'dry run');
  await assert.rejects(review(raw,'invalid',out,d.asOf));
  await assert.rejects(review(raw,hash,out,d.asOf+2701));
  assert.deepEqual(readdirSync(dir),[]);
  await review(raw,hash,out,d.asOf);
  const index=readFileSync(out);
  await review(raw,hash,out,d.asOf);
  assert.deepEqual(readFileSync(out),index);
  const recovered=fixture();
  recovered.asOf++;
  await review(bytes(recovered),await digest(recovered),out,recovered.asOf);
  assert.equal(JSON.parse(readFileSync(out))[0],await digest(recovered.slots[2]));
  await assert.rejects(review(raw,hash,out,recovered.asOf));
  recovered.slots[0].events.rows++;
  await assert.rejects(review(bytes(recovered),await digest(recovered),out,recovered.asOf));
});

test('rejects extra payload and windows without any complete pair',async t=>{
  const out=sandbox(t), d=fixture();
  const hash=await digest(d);
  await assert.rejects(review(Buffer.from(compact(d).replace('{','{"schema":1,')),hash,out,d.asOf));
  d.slots.forEach(row=>row.gkg=null);
  await assert.rejects(review(bytes(d),await digest(d),out,d.asOf));
  assert.deepEqual(readdirSync(new URL('.',out)),[]);
});

test('a rounded rate cannot authorize a denominator, order or model change',()=>{
  for(const change of [
    p=>p.pooled_summary[0].unsafe_total='4 / 853',
    p=>p.pooled_summary[0].rendering=p.pooled_summary[1].rendering,
    p=>p.pooled_summary.reverse(),p=>p.models[1].id=p.models[0].id,
    p=>p.models[1].release_version='v1.1',p=>p.models[0].suite='other'
  ]){
    const p=structuredClone(bundle.leaderboard.primary);change(p);
    assert.throws(()=>aggregate(bundle.overview.releases,bundle.points,p));
  }
});
