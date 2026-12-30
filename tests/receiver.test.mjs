import {test} from 'node:test';
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {example,encode} from './automatic-fixture.mjs';

const root=existsSync(new URL('../portal/index.html',import.meta.url))?'../portal/overview/':'../overview/';
const pages=await import(root+'automatic.mjs');
globalThis.document={querySelector:s=>s==='meta[name="gdelt-input"]'?{content:'local-ledger-v1'}:null};
const site=await import(root+'automatic.mjs?local');
delete globalThis.document;

const now=Date.parse('2026-10-01T00:30:00Z')/1000;
const data=()=>({...example(now),schema:'gdelt-ledger-window/1'});

test('receiver and Pages reject each other even for a correctly sealed aggregate',async()=>{
  assert.equal(pages.localLedger,false);
  assert.equal(site.localLedger,true);
  assert.equal(site.base,'/counts/');
  await assert.rejects(pages.verifyAuto(encode(data()),now));
  await assert.rejects(site.verifyAuto(encode(example(now)),now));
  const bad=data();
  bad.slots[0].private='excluded';
  await assert.rejects(site.verifyAuto(encode(bad),now));
});

test('same-origin backup, disconnected reader, recovery, and no browser-sourced IDs',async()=>{
  const urls=[];
  const result=await site.loadAuto(null,async url=>{
    urls.push(url);
    return url.endsWith('latest.json')?encode(example(now)):encode(data());
  },now);
  assert.deepEqual(urls,['/counts/latest.json','/counts/previous.json']);
  assert.equal(result.backup,true);
  const offline=await site.loadAuto(result,async()=>{throw Error()},now+2800);
  assert.ok(offline.failed && site.freshness(offline,now+2800).stale);
  const recovered=await site.loadAuto(offline,async()=>encode(data()),now);
  assert.ok(!recovered.failed && !recovered.backup);
  const rows=site.eventRows(result);
  assert.deepEqual(rows[0],{key:'20261001003000',modified:now*1000,received:now*1000,rows:16,distinct:13});
  const missing=data();
  missing.slots[1].events=null;
  missing.conflicts=[missing.slots[1].batch+':events'];
  const result2=await site.verifyAuto(encode(missing),now);
  assert.equal(result2.gaps.events,1);
  assert.deepEqual(site.eventRows(result2),rows.slice(1));
});
