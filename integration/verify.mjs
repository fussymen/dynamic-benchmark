// Run the same bounded parser as the file picker, with bytes on stdin.
import {readFileSync} from 'node:fs';
import {previewSummary} from '../research/evaluation.mjs';
import {project} from '../research/snapshot.mjs';

const data = project(JSON.parse(readFileSync(new URL('../data/static_bundle.json',import.meta.url))));
const s = await previewSummary(readFileSync(0),data);
if (s.schema !== 'db.summary/1') throw Error('Expected a statistical export');
process.stdout.write(JSON.stringify({
  source_digest:s.source_digest, scored:s.records.map(r => s.kind === 'public_snapshot' ? r.returned : r.scored),
  matched:s.pairs?.map(p => p.matched) ?? null
}));
