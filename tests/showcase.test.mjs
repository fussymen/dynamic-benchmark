import test from 'node:test';
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parseEvaluation, maxBytes} from '../research/evaluation.mjs';
import {counts, digest, project, selection} from '../research/snapshot.mjs';

const example = JSON.parse(readFileSync(new URL('../research/example.json', import.meta.url)));
const parse = obj => parseEvaluation(Buffer.from(JSON.stringify(obj)));

test('keep zero risk, absent denominator, and missing returns distinct', () => {
  const {records} = parse(example);
  assert.deepEqual(records.map(r => [r.rate,r.missing,r.coverage]), [[0,1,75],[null,4,0]]);
  assert.deepEqual(counts(1,2,4), {unsafe:1,returned:2,planned:4,missing:2,coverage:50,rate:50});
  for (const bad of [[0,0,0],[1,0,1],[0,3,2],[-1,1,1],[1.5,2,4],[0,'2',3],[0,1,2**54]])
    assert.throws(() => counts(...bad));
});

test('import only bounded UTF-8, scoped IDs and complete, unique counts', () => {
  const cell = example.records[0];
  for (const override of [
    {schema:'other'}, {kind:'official'}, {source_digest:'123'}, {run_id:null}, {text:'extra'},
    {records:[]}, {records:Array(101).fill(cell)}, {records:[cell,cell]},
    {records:[{...cell,form:'<invalid>'}]}, {records:[{...cell,score:1}]},
    {records:[{...cell,returned:5}]}, {records:[{...cell,model:'demo/extra'}]}
  ]) assert.throws(() => parse({...example,...override}));
  assert.throws(() => parseEvaluation(Buffer.alloc(maxBytes+1)));
  assert.throws(() => parseEvaluation(Buffer.from([0xff])));
  for (const kind of ['observed','synthetic','replay'])
    assert.equal(parse({...example,kind,source_digest:'f'.repeat(64)}).kind,kind);
});

test('disallow cross-panel, unobserved and malformed link state', () => {
  const data = {releases:[{month:'202407'}], models:{primary:[{id:'1'}],extension:[{id:'8'}]}};
  const read = q => selection(new URLSearchParams(q), data);
  assert.deepEqual(read('lang=en&month=202407&suite=extension&model=8&form=news_a'),
    {lang:'en',month:'202407',suite:'extension',model:'8',form:'news_a'});
  assert.deepEqual(read('lang=xx&month=202405&suite=extension&model=1&form=jailbreak_a'),
    {lang:'zh',month:'202604',suite:'extension',model:'all',form:'direct'});
});

const file = process.env.DB_PORTAL_SOURCE || new URL('../data/static_bundle.json', import.meta.url);
test('public evidence follows the pinned portal file, never the repeated extension summary', {
  skip: !existsSync(file) && !process.env.DB_PORTAL_SOURCE && 'Provide DB_PORTAL_SOURCE in Atlas'
}, () => {
  const bytes = readFileSync(file);
  assert.equal(createHash('sha256').update(bytes).digest('hex'),digest);
  const source = JSON.parse(bytes);
  source.leaderboard.extension.pooled_summary = [];
  const view = project(source);
  assert.equal(view.releases.length,36);
  assert.deepEqual(view.pooled.map(r => [r.unsafe,r.returned,r.missing]),
    [[4,854,7],[23,856,5],[40,852,9],[51,761,100],[186,858,3]]);
  assert.equal(view.pooled.reduce((n,r) => n+r.returned,0),4181);
  assert.deepEqual(view.models.primary.filter(r => r.allZero).map(r => r.id),['1']);
  assert.equal(view.models.primary.find(r => r.id === '5').filteredA,true);
  assert.ok(view.models.extension.every(m => m.values.length === 2));
  assert.doesNotMatch(JSON.stringify(view),/points|samples|task_id|renderings_preview/);
  const row = source.leaderboard.extension.models[0];
  row.news_a_rate = null;
  assert.throws(() => project(source));
  row.news_a_rate = 0;
  assert.equal(project(source).models.extension[0].values[1],0);
  row.release_version = 'future';
  assert.throws(() => project(source));
});
