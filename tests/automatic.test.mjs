import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {example,encode} from './automatic-fixture.mjs';

const atlas=existsSync(new URL('../portal/index.html',import.meta.url));
const path=atlas?'../portal/overview/':'../overview/';
const {base,verifyAuto,loadAuto,freshness}=await import(path+'automatic.mjs');
const now=Date.parse('2026-10-01T00:30:00Z')/1000;
const get=async()=>encode(example(now));

test('automatic totals have their own provenance and freshness uses the older file',async()=>{
  const r=await loadAuto(null,get,now);
  assert.equal(base,'https://raw.githubusercontent.com/fussymen/dynamic-benchmark/public-intake-v1/');
  assert.equal(r.latest.events.distinct,13);
  assert.deepEqual(r.gaps,{events:0,gkg:0});
  assert.deepEqual(freshness(r,now+2700),{stale:false,older:false,delayed:false});
  assert.equal(freshness(r,now+2701).stale,true);
  const slow=example(now);
  slow.slots[1].gkg.modified=now-2800;
  const result=await verifyAuto(encode(slow),now);
  assert.deepEqual(freshness(result,now),{stale:true,older:false,delayed:false});
});

test('contested and incomplete slots never become zeros or replace the last good pair',async()=>{
  const d=example(now);
  d.slots[1].events=null;
  d.conflicts=[d.slots[1].batch+':events'];
  const gap=await verifyAuto(encode(d),now);
  assert.deepEqual(gap.gaps,{events:1,gkg:0});
  assert.equal(gap.latest.batch,d.slots[0].batch);
  assert.equal(freshness(gap,now).older,true);
  const outage=example(now);
  outage.status='unavailable';
  outage.fallback=example(now-8100).slots[1];
  for(const s of outage.slots)s.events=s.gkg=null;
  const saved=await verifyAuto(encode(outage),now);
  assert.equal(saved.latest.batch,outage.fallback.batch);
  assert.equal(freshness(saved,now).stale,true);
  outage.fallback=null;
  assert.equal((await verifyAuto(encode(outage),now)).latest,null);
});

test('schema and digest reject drift, duplicates, partial data, free text and future clocks',async()=>{
  const valid=await get();
  for(const edit of [
    d=>d.score=1, d=>d.slots[1].gkg.url='private', d=>d.slots[0].events.fingerprint='not public',
    d=>d.source='other',d=>d.status='reviewed',d=>d.asOf=now+301,d=>d.retryAfter=1,
    d=>d.slots[1].events.rows=0,d=>d.slots[0].gkg.received=now+1,d=>d.slots[1].events.skipped=1,
    d=>d.slots[1].gkg.distinct=40,d=>d.slots[1]=d.slots[0],d=>d.conflicts=['free text'],
    d=>d.fallback=d.slots[0],d=>d.slots.push(...d.slots,...d.slots,...d.slots,...d.slots)
  ]) {
    const data=example(now);edit(data);
    await assert.rejects(verifyAuto(encode(data),now));
  }
  await assert.rejects(verifyAuto(Buffer.from(valid.toString().replace('"distinct":12','"distinct":11')),now));
  await assert.rejects(verifyAuto(Buffer.from(valid.toString().replace('"rows":16','"rows":16,"rows":16')),now));
  await assert.rejects(verifyAuto(Buffer.alloc(8193),now));
});

test('independent visitors see the shared snapshot and neither errors nor a lagging cache demote it',async()=>{
  const a=await loadAuto(undefined,get,now);
  const b=await loadAuto(undefined,get,now);
  assert.deepEqual(a,b);
  const earlier=encode(example(now-900));
  const requested=[];
  const recovered=await loadAuto(undefined,async url=>{
    requested.push(url);
    return url.endsWith('latest.json')?Buffer.from('broken'):earlier;
  },now);
  assert.deepEqual(requested,[base+'latest.json',base+'previous.json']);
  assert.equal(recovered.backup,true);
  const cached=await loadAuto(a,async()=>earlier,now);
  assert.equal(cached.sha256,a.sha256);
  assert.equal(cached.failed,true);
  const later=await loadAuto(a,async()=>encode(example(now+900)),now+900);
  assert.notEqual(later.latest.batch,a.latest.batch);
  const down=async()=>{throw Error('offline')};
  await assert.rejects(loadAuto(undefined,down,now));
  assert.equal((await loadAuto(later,down,now+900)).failed,true);
});
