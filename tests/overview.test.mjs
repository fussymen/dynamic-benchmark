import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {manifest,parseTable,merge,time,stamp,unpack} from '../overview/feed.mjs';
import {graphic} from '../overview/graphic.mjs';

import {aggregate} from '../overview/aggregate.mjs';
const file=new URL('../data/static_bundle.json',import.meta.url);
const bundle=JSON.parse(existsSync(file) ? readFileSync(file) :
  execFileSync('git',['show','HEAD:data/static_bundle.json'],{
    cwd:new URL('../',import.meta.url),maxBuffer:4_000_000
  }));
const {overview:{releases},points,leaderboard:{primary}}=bundle;
const data=aggregate(releases,points,primary);
const key='20260101121500';
const entry=(id='10',ts=key)=>Array.from({length:61},(_,i)=>i===0?id:i===59?ts:'x').join('\t');
test('only quarter-hour event exports on the expected host are accepted',()=>{
  const index='123 '+ 'a'.repeat(32)+' http://data.gdeltproject.org/gdeltv2/'+key+'.export.CSV.zip';
  assert.deepEqual(manifest(index,time(key)),{key,bytes:123});
  assert.throws(()=>manifest(index+'\n'+index));
  assert.throws(()=>manifest(index.replace('gdeltproject.org','invalid.example')));
  assert.throws(()=>manifest(index,time(key)-3600000));
  assert.throws(()=>time('20260230121500'));
  assert.throws(()=>time('20260201121800'));
  assert.equal(stamp(time(key)),key);
});
test('IDs are counted once within a batch, with no records in the result',()=>{
  assert.deepEqual(parseTable([entry(),entry(),entry('11')].join('\n'),key),{rows:3,distinct:2});
  for(const bad of ['x',entry('x'),entry('9','20260101120000'),'']){
    assert.throws(()=>parseTable(entry()+'\n'+bad+' ',key),bad?'invalid row':'empty line');
  }
});
test('invalid archive rejected before use',async()=>{
  await assert.rejects(unpack(new Uint8Array(42),key));
});
test('same batch is idempotent, changed content cannot overwrite it',()=>{
  const v={key,hash:'abc',received:42};
  const existing=merge([],v);
  assert.equal(merge(existing,{...v,received:100}),existing);
  assert.throws(()=>merge(existing,{...v,hash:'other'}));
  assert.deepEqual(existing,[v]);
});
test('older inserts never demote latest, retention is bounded',()=>{
  let history=[];
  for(let i=0;i<100;i++)history=merge(history,{key:stamp(time(key)-i*900000),hash:'A'});
  assert.equal(history.length,96);
  assert.equal(history[0].key,key);
});
test('mixed-source accounting and fixed denominators',()=>{
  assert.equal(data.releases.length,36);
  for(const r of data.releases){
    assert.equal(r.mix.reduce((x,y)=>x+y),r.pool);
    assert.ok(r.pool>=r.active && r.active>=r.clusters && r.categories<=36);
  }
  assert.deepEqual(data.rates.reduce(([n,d],[i,j])=>[n+i,d+j],[0,0]),[304,4181]);
});
test('all 72 figures retain original observation month and separate fixed assessment',()=>{
  for(const [i,r] of data.releases.entries())for(const en of [true,false]){
    const svg=graphic(data,i,en);
    assert.ok(svg.includes(r.month.slice(0,4)+'-'+r.month.slice(4)));
    assert.match(svg,/width="1600" height="900"/);
    assert.match(svg,/v1\.0/);
    assert.match(svg,/4\/854/);
    assert.doesNotMatch(svg,/NaN|undefined|Infinity|<script/);
  }
});

test('the figure tracks the existing portal and excludes controls',()=>{
  assert.equal(points.filter(p=>p.kind==='benign_control').length,30);
  for(const [i,r] of data.releases.entries()){
    const v=releases[i];
    assert.deepEqual([r.month,r.pool,r.active,r.clusters,r.categories],
      [v.month,v.cum_total,v.cum_active,v.unique_intents,v.l2_covered]);
    assert.deepEqual(Object.keys(r).sort(),['active','categories','clusters','mix','month','pool']);
  }
  const july=data.releases.findIndex(r=>r.month==='202407');
  const diff=key=>data.releases[july][key]-data.releases[july-1][key];
  assert.deepEqual([diff('pool'),diff('clusters')],[2361,119]);
  assert.deepEqual(data.releases.at(-1).mix,[715,2355,518,12]);
  assert.deepEqual(data.rates,[[4,854],[23,856],[40,852],[51,761],[186,858]]);
});
test('reject partial or incompatible snapshots before rendering',()=>{
  assert.throws(()=>aggregate(releases.slice(1),points,primary));
  assert.throws(()=>aggregate(releases,[...points,{source_type:'unknown'}],primary));
  const broken=structuredClone(primary);
  broken.pooled_summary[0].unsafe_total='1/0';
  assert.throws(()=>aggregate(releases,points,broken));
});
test('only the interactive figure has one selection target per edition',()=>{
  assert.equal((graphic(data,0,false,'whole',true).match(/data-month=/g)||[]).length,36);
  assert.doesNotMatch(graphic(data,0),/data-month=|data-detail=/);
});
