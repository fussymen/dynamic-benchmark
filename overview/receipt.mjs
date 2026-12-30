// The receiver can only supply counts, timestamps and file digests. No URLs or free text.
function check(ok) { if (!ok) throw Error('Invalid public receipt'); }
const digest = s => typeof s === 'string' && /^[0-9a-f]{64}$/.test(s);
function shape(v, names) {
  check(v && typeof v === 'object' && !Array.isArray(v));
  check(Object.keys(v).sort().join(' ') === names);
}

export function batchTime(batch) {
  check(typeof batch === 'string' && /^\d{14}$/.test(batch));
  const ts = Date.parse(batch.replace(/(....)(..)(..)(..)(..)(..)/, '$1-$2-$3T$4:$5:$6Z'))/1000;
  check(ts >= 1424304000 && !(ts % 900) &&
    new Date(ts*1000).toISOString().replace(/\D/g,'').slice(0,14) === batch);
  return ts;
}

export function validateSlot(doc, allowGaps=false) {
  shape(doc, 'batch events gkg schema');
  check(doc.schema === 1);
  const ts = batchTime(doc.batch);
  for (const kind of ['events','gkg']) {
    const row = doc[kind];
    if (allowGaps && row === null) continue;
    shape(row, 'distinct modified received rows sha256 skipped');
    const {rows, distinct, modified, received, sha256, skipped} = row;
    check([rows,distinct,modified,received,skipped].every(Number.isSafeInteger));
    check(rows <= 120000 && distinct >= 1 && skipped >= 0 && distinct+skipped <= rows);
    check(kind !== 'events' || skipped === 0);
    check(digest(sha256) && modified >= ts-86400 && modified <= received+300 &&
      received >= ts-900 && received < 4102444800);
  }
  return doc;
}

export const validate = doc => validateSlot(doc);

export function pointers(ids) {
  check(Array.isArray(ids) && ids.length >= 1 && ids.length <= 8 && ids.every(digest));
  check(new Set(ids).size === ids.length);
  return ids;
}

export async function verify(bytes, id) {
  check(bytes.byteLength <= 1024 && digest(id));
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  check(Array.from(hash, b => b.toString(16).padStart(2,'0')).join('') === id);
  const text = new TextDecoder('utf-8',{fatal:true}).decode(bytes);
  const doc = validate(JSON.parse(text));
  // Enforce one compact JSON object, no duplicate keys or trailing payload.
  check(JSON.stringify(doc)+'\n' === text);
  return doc;
}

export const pathFor = id => new URL('./receipts/'+id+'.json', import.meta.url);

async function read(url) {
  const r = await fetch(url, {credentials:'omit', cache:'no-store', redirect:'error',
    referrerPolicy:'no-referrer', signal:AbortSignal.timeout(6500)});
  check(r.ok);
  const bytes = await r.arrayBuffer();
  check(bytes.byteLength <= 1024);
  return bytes;
}

export async function loadReceipt(get=read) {
  const ids = pointers(JSON.parse(new TextDecoder().decode(await get(pathFor('index')))));
  for (const id of ids) {
    try {
      const data = await verify(await get(pathFor(id)), id);
      return {data, id, href:pathFor(id).href, fallback:id!==ids[0]};
    } catch { /* Try only a previously selected receipt, never an arbitrary fallback. */ }
  }
  throw Error('No verified snapshot');
}
