import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {parseEvaluation,previewSummary} from '../research/evaluation.mjs';
import {project} from '../research/snapshot.mjs';

const load = path => readFileSync(new URL('../'+path,import.meta.url));
const data = project(JSON.parse(load('data/static_bundle.json')));
const parse = s => previewSummary(Buffer.from(JSON.stringify(s)),data);
const fixed = load('statistics_report/examples/public-v1.json');
const example = load('statistics_report/examples/synthetic.json');

test('read the frozen source and preserve unavailable public pairs and gap attribution', async () => {
  const r = JSON.parse(fixed);
  const verified = await previewSummary(fixed,data);
  assert.equal(verified.kind,'public_snapshot');
  assert.deepEqual(verified.records.map(row=>row.missing),[7,5,9,100,3]);
  assert.equal(r.pairs,null);
  assert.deepEqual(r.records.map(v=>v.nonreturns),[7,5,9,100,3]);
  assert.deepEqual(r.records.map(v=>v.documented_input_filtered),[null,1,null,98,null]);
  assert.equal(r.metadata_check.gap_minus_metadata,5);
  for (const edit of [s=>s.pairs=[],s=>s.dataset_version='v1.1',s=>s.records.reverse(),
    s=>s.records[3].documented_input_filtered=100,s=>s.metadata_check.blocked_metadata=124,
    s=>s.metadata_check.reason='private',s=>s.source_digest='0'.repeat(64)]) {
    const s = JSON.parse(fixed);
    edit(s);
    await assert.rejects(parse(s));
  }
});

test('parse the statistical export without converting a judgment into a return', async () => {
  const s = await previewSummary(example,data);
  assert.equal(s.pairs[0].matched,116);
  assert.equal(s.pairs[0].jointly_returned,117);
  for (const edit of [v=>v.records[1].form='F1',v=>v.records.pop(),v=>v.pairs.pop(),
    v=>v.records[0].positive_pct=88,v=>v.pairs[0].matched_intents=9,
    v=>v.pairs[0].matched=121,v=>v.pairs[0].ranking.name='private',
    v=>v.pairs[0].raw=[],v=>v.records[0].alias='private',v=>v.items=[],
    v=>v.metric='reported_unsafe',v=>v.run_id='demo',v=>v.evidence='public_snapshot']) {
    const v = JSON.parse(example);
    edit(v);
    await assert.rejects(parse(v));
  }
});

test('reject duplicate keys including escaped aliases in both file formats', () => {
  for (const b of [fixed,example,load('research/example.json')]) {
    const bad = b.toString().replace('{','{"sch\\u0065ma":"hidden",');
    assert.throws(()=>parseEvaluation(Buffer.from(bad)),/Duplicate/);
  }
});
