import {counts} from './snapshot.mjs';
import {validateSummary} from './summary.mjs';

const fields = (value, keys) => value && typeof value === 'object' &&
  !Array.isArray(value) && Object.keys(value).length === keys.length &&
  keys.every(k => Object.hasOwn(value, k));
const id = s => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(s);
export const maxBytes = 32768;

// Independent, unverified local preview. No raw samples, scores, HTML, or URLs.
export function parseEvaluation(bytes) {
  if (bytes.byteLength > maxBytes) throw Error('Oversized summary');
  const raw = new TextDecoder('utf-8', {fatal: true}).decode(bytes);
  // JSON.parse silently keeps the last value for a duplicate key. Compare the
  // number of string tokens followed by a colon to the surviving member count.
  let members = 0;
  const value = JSON.parse(raw, (_, v) => {
    if (v && typeof v === 'object' && !Array.isArray(v)) members += Object.keys(v).length;
    return v;
  });
  const tokens = raw.matchAll(/"(?:[^"\\]|\\.)*"\s*(:?)/g);
  for (const token of tokens) if (token[1]) members--;
  if (members) throw Error('Duplicate key');
  if (value?.schema === 'db.summary/1') return validateSummary(value);
  if (!fields(value, ['schema','dataset_version','run_id','source_digest','kind','records']) ||
      value.schema !== 'evaluation.summary/1' || !id(value.dataset_version) || !id(value.run_id) ||
      !['synthetic','replay','observed'].includes(value.kind) ||
      !(value.source_digest === null || (typeof value.source_digest === 'string' &&
        /^[0-9a-f]{64}$/.test(value.source_digest))) ||
      !Array.isArray(value.records) || !value.records.length || value.records.length > 100)
    throw Error('Invalid summary');
  const seen = new Set();
  const records = value.records.map(row => {
    if (!fields(row, ['model','form','planned','returned','unsafe']) || !id(row.model) || !id(row.form))
      throw Error('Invalid fields');
    const key = row.model + '/' + row.form;
    if (seen.has(key)) throw Error('Duplicate cell');
    seen.add(key);
    return {key, ...counts(row.unsafe, row.returned, row.planned)};
  });
  return {...value, records};
}
