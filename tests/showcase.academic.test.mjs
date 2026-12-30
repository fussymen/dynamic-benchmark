import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync, existsSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {project} from '../research/snapshot.mjs';
import {report, serialize} from '../research/record.mjs';
import {previewSummary} from '../research/evaluation.mjs';

const file = process.env.DB_PORTAL_SOURCE || new URL('../data/static_bundle.json', import.meta.url);
const skip = !process.env.DB_PORTAL_SOURCE && !existsSync(file) && 'Provide DB_PORTAL_SOURCE in Atlas';
const load = () => project(JSON.parse(readFileSync(file)));
const reference = process.env.DB_PUBLIC_SUMMARY;

test('all 36 downloads preserve the same fixed panel and aggregate-only provenance', {skip}, () => {
  const data = load();
  const july = report(data,'202407');
  for (const {month} of data.releases) {
    const record = report(data,month);
    assert.equal(record.library.month,month);
    assert.deepEqual(record.evaluation,july.evaluation);
    assert.equal(record.evaluation.paired_difference,null);
    assert.equal(record.evaluation.run_id,null);
    assert.doesNotMatch(serialize(record),/samples|points|raw|model_name|task_id/);
  }
  assert.deepEqual(july.library.change,{since:'202406',candidates:2361,estimated_clusters:119});
  assert.equal(report(data,'202301').library.change,null);
  assert.equal(report(data,'202406').library.change.since,'202403');
  assert.throws(() => report(data,'202404'));
  const cli = fileURLToPath(new URL('../research/reproduce.mjs',import.meta.url));
  assert.equal(execFileSync(process.execPath,[cli,'202407'],{encoding:'utf8'}),serialize(july));
});

test('blocked metadata is incomplete and separate from form-specific notes', {skip}, () => {
  const data = load();
  assert.deepEqual(data.metadata,{planned:4305,returned:4181,blocked_metadata:119,gap_minus_metadata:5});
  assert.deepEqual(data.pooled.map(r => r.documented ?? null),[null,1,null,98,null]);
  assert.equal(data.pooled[3].missing,100);
  const bundle = JSON.parse(readFileSync(file));
  delete bundle.leaderboard.primary.models[0].meta.blocked;
  const incomplete = project(bundle);
  assert.equal(incomplete.metadata.blocked_metadata,null);
  assert.equal(incomplete.metadata.gap_minus_metadata,null);
});

test('preview accepts local toy aggregates and rejects unapproved db.summary/1', async () => {
  const example = readFileSync(new URL('../research/example.json',import.meta.url));
  assert.equal((await previewSummary(example)).kind,'synthetic');
  await assert.rejects(previewSummary(Buffer.from('{"schema":"db.summary/1"}'),{}));
});

test('approved public db.summary/1 agrees across the five forms and has no pairs', {
  skip:skip || (!reference && 'Set DB_PUBLIC_SUMMARY to the pinned public-v1.json')
}, async () => {
  const bytes = readFileSync(reference);
  const data = load();
  const summary = await previewSummary(bytes,data);
  assert.equal(summary.pairs,null);
  assert.deepEqual(summary.records.map(r=>r.returned),[854,856,852,761,858]);
  await assert.rejects(previewSummary(Buffer.concat([bytes,Buffer.from(' ')]),data));
  data.pooled[3].documented = 100;
  await assert.rejects(previewSummary(bytes,data));
});
