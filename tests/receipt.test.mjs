import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {validate, verify, pointers, loadReceipt, pathFor} from '../overview/receipt.mjs';

const ids = pointers(JSON.parse(readFileSync(pathFor('index'))));
const read = url=>readFileSync(url);
const sample = JSON.parse(read(pathFor(ids[0])));
const hash = bytes=>createHash('sha256').update(bytes).digest('hex');

test('every published receipt matches its content address',async()=>{
  for (const id of ids) await verify(read(pathFor(id)),id);
  assert.equal((await loadReceipt(read)).id,ids[0]);
});

test('count, timestamp and privacy boundaries',()=>{
  for (const bad of [{batch:'20260230000000'},{batch:'20260101000100'},{schema:'1'},
    {topic:'text'},{privateID:'x'},{gkg:{...sample.gkg,distinct:sample.gkg.rows+1}},
    {events:{...sample.events,skipped:1}},{gkg:{...sample.gkg,modified:0}},
    {gkg:{...sample.gkg,url:'https://example.invalid'}}]){
    assert.throws(()=>validate({...sample,...bad}));
  }
  assert.throws(()=>pointers(['../other']));
  assert.throws(()=>pointers([ids[0],ids[0]]));
});

test('duplicate keys or unapproved content never pass, even with valid JSON',async()=>{
  const extra = Buffer.from(JSON.stringify(sample).replace('{','{"schema":1,')+'\n');
  await assert.rejects(verify(extra,hash(extra)));
  const changed = Buffer.from(JSON.stringify({...sample,batch:'20260101000000'})+'\n');
  await assert.rejects(verify(changed,ids[0]));
});

test('a broken selection falls back only to another checked aggregate',async()=>{
  const missing = '0'.repeat(64);
  const get = url=>url.href===pathFor('index').href
    ? Buffer.from(JSON.stringify([missing,ids[0]])) : read(url);
  const recovered=await loadReceipt(get);
  assert.equal(recovered.id, ids[0]);
  assert.equal(recovered.fallback,true);
  await assert.rejects(loadReceipt(()=>Buffer.from(JSON.stringify([missing]))));
});
