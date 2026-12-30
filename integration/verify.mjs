// Run the same bounded parser as the file picker, with bytes on stdin.
import {readFileSync} from 'node:fs';
import {parseEvaluation} from '../research/evaluation.mjs';

const s = parseEvaluation(readFileSync(0));
if (s.schema !== 'db.summary/1') throw Error('Expected a statistical export');
process.stdout.write(JSON.stringify({
  source_digest:s.source_digest, scored:s.records.map(r => r.scored),
  matched:s.pairs?.map(p => p.matched) ?? null
}));
