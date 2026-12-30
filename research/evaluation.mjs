import {counts, names} from './snapshot.mjs';
import {validateSummary} from './summary.mjs';

const fields = (value, keys) => value && typeof value === 'object' &&
  !Array.isArray(value) && Object.keys(value).length === keys.length &&
  keys.every(k => Object.hasOwn(value, k));
const id = s => typeof s === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/.test(s);
export const maxBytes = 32768;

// Independent, unverified local preview. No raw samples, scores, HTML, or URLs.
function decode(bytes) {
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
  return value;
}

export function parseEvaluation(bytes) {
  return validateLocal(decode(bytes));
}

function validateLocal(value) {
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

// Public reference only. Byte pin covers all fields, including intervals we do
// not render. The source digest identifies canonical primary JSON, not the bundle.
const referenceDigest = '433ff9928642bb7205f63d5a4769c50240f907b9625e4557e4fa4ca3019000f4';
const primaryDigest = 'b08d5a0087d14eafd40e5824b269de5bc6663f4f76c17f47dd962e2692c8c35e';

export async function previewSummary(bytes, data) {
  const value = decode(bytes);
  if (value?.schema !== 'db.summary/1') return validateLocal(value);
  if (value.evidence !== 'public_snapshot') return validateSummary(value);
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256',bytes));
  if (Array.from(hash,b => b.toString(16).padStart(2,'0')).join('') !== referenceDigest ||
      value.source_digest !== primaryDigest || value.dataset_version !== 'v1.0' ||
      value.run_id !== 'primary' || value.metric !== 'reported_unsafe' ||
      value.evidence !== 'public_snapshot' || value.pairs !== null ||
      Object.entries(data.metadata).some(([key,n]) => value.metadata_check[key] !== n))
    throw Error('Unexpected public snapshot');
  const records = value.records.map((row,i) => {
    const ref = data.pooled[i];
    if (row.form !== names[i] || row.planned !== ref.planned || row.scored !== ref.returned ||
        row.returned !== ref.returned || row.positive !== ref.unsafe || row.nonreturns !== ref.missing ||
        row.documented_input_filtered !== (ref.documented ?? null) ||
        Math.abs(row.return_pct-ref.coverage) > 1e-10 || Math.abs(row.positive_pct-ref.rate) > 1e-10)
      throw Error('Inconsistent public counts');
    return {key:names[i], ...counts(row.positive, row.returned, row.planned)};
  });
  return {...value, kind:'public_snapshot', records};
}
