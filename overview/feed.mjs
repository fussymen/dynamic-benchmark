/* Public GDELT 2.0 metadata only. Never render text, locations, source URLs or event identifiers. */
const base = 'https://data.gdeltproject.org/gdeltv2/';
const interval = 15 * 60 * 1000;
export const cadence = 5 * 60 * 1000;
export const staleAfter = 45 * 60 * 1000;
const maxSize = 8 * 1024 * 1024;
const maxExpanded = 48 * 1024 * 1024;

function check(ok, message) {
  if (!ok) throw Error(message);
}
export function stamp(ms) {
  return new Date(ms).toISOString().replace(/\D/g, '').slice(0, 14);
}
export function time(key) {
  check(/^\d{12}00$/.test(key), 'timestamp');
  const ms = Date.parse(key.replace(/(....)(..)(..)(..)(..)(..)/, '$1-$2-$3T$4:$5:$6Z'));
  check(Number.isFinite(ms) && stamp(ms) === key && ms % interval === 0, 'invalid batch');
  return ms;
}
export function manifest(text, now = Date.now()) {
  const lines = text.trim().split(/\r?\n/);
  const matches = lines.map(l => l.match(/^(\d+) [0-9a-f]{32} https?:\/\/data\.gdeltproject\.org\/gdeltv2\/(\d{14})\.export\.CSV\.zip$/i)).filter(Boolean);
  check(matches.length === 1, 'manifest');
  const [, bytes, key] = matches[0];
  // The publisher can label a file with the next quarter-hour.
  check(+bytes > 0 && +bytes <= maxSize && time(key) <= now + interval, 'manifest range');
  return {key, bytes:+bytes};
}

export function parseTable(text, key) {
  const ids = new Set();
  let rows = 0;
  for (const line of text.replace(/\r?\n$/, '').split(/\r?\n/)) {
    const fields = line.split('\t');
    check(fields.length === 61 && /^\d{1,16}$/.test(fields[0]) && fields[59] === key, 'event fields');
    rows++;
    ids.add(fields[0]);
  }
  check(rows > 0, 'empty batch');
  return {rows, distinct:ids.size};
}

async function limited(stream, limit) {
  const reader = stream.getReader(), parts = [];
  let total = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > limit) {
      await reader.cancel();
      throw Error('size limit');
    }
    parts.push(value);
  }
  return new Uint8Array(await new Blob(parts).arrayBuffer());
}

const crcTable = Array.from({length:256}, (_,x) => {
  for (let i=0;i<8;i++) x = (x >>> 1) ^ (x & 1 ? 0xedb88320 : 0);
  return x;
});
function crc32(bytes) {
  let c = -1;
  for (const b of bytes) c = (c >>> 8) ^ crcTable[(c ^ b) & 255];
  return (~c) >>> 0;
}

export async function unpack(bytes, key) {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  check(bytes.length >= 30 && v.getUint32(0,true) === 0x04034b50 &&
    v.getUint16(6,true) === 0 && v.getUint16(8,true) === 8, 'ZIP format');
  const length=v.getUint32(18,true), expected=v.getUint32(22,true);
  const start=30 + v.getUint16(26,true) + v.getUint16(28,true);
  check(length > 0 && start + length <= bytes.length && expected > 0 && expected <= maxExpanded, 'ZIP size');
  const compressed = new Blob([bytes.slice(start, start + length)]);
  const result = await limited(compressed.stream().pipeThrough(new DecompressionStream('deflate-raw')), expected);
  check(result.length === expected && crc32(result) === v.getUint32(14,true), 'ZIP integrity');
  return parseTable(new TextDecoder().decode(result), key);
}

async function request(path) {
  const response = await fetch(base + path, {cache:'no-store', credentials:'omit', referrerPolicy:'no-referrer',
    redirect:'error', signal:AbortSignal.timeout(18000)});
  check(response.ok, 'HTTP ' + response.status);
  return response;
}
export async function latest() {
  const index = await request('lastupdate.txt');
  return manifest(new TextDecoder().decode(await limited(index.body, 4096)));
}
export async function batch({key, bytes}) {
  time(key);
  const res = await request(key + '.export.CSV.zip');
  const modified = Date.parse(res.headers.get('Last-Modified'));
  check(Number.isFinite(modified) && modified <= Date.now() + 60000, 'source timestamp');
  const zip = await limited(res.body, maxSize);
  const received = Date.now();
  check(bytes == null || zip.length === bytes, 'manifest size');
  const counts = await unpack(zip, key);
  const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',zip)), b=>b.toString(16).padStart(2,'0')).join('');
  return {key,modified,received,hash,...counts};
}

// Per-browser ledger, kept separate from both the release library and the evaluation table.
export function merge(history, next) {
  const known = history.find(x=>x.key===next.key);
  if (known) {
    check(known.hash === next.hash, 'revision conflict');
    return history;
  }
  return [...history,next].sort((a,b)=>b.key.localeCompare(a.key)).slice(0,96);
}
export function store(next) {
  return new Promise((resolve,reject)=>{
    const req=indexedDB.open('dynamic-benchmark-portal-v1',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('feed');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>{
      const db=req.result;
      const tx=db.transaction('feed',next?'readwrite':'readonly');
      const obj=tx.objectStore('feed');
      const read=obj.get('recent');
      let result;
      read.onsuccess=()=>{
        const current=read.result || [];
        try {
          result = next ? merge(current,next) : current;
          if (result!==current) obj.put(result,'recent');
        } catch(e) { tx.abort(); reject(e); }
      };
      tx.oncomplete=()=>{db.close();resolve(result)};
      tx.onabort=()=>{db.close();reject(tx.error || Error('storage'))};
    };
  });
}
export async function refresh() {
  const head=await latest();
  const history=await store();
  if(history.length && history[0].key>head.key) throw Error('source regressed');
  // A first visit or a gap retrieves at most the preceding edition as context.
  const prior=stamp(time(head.key)-interval);
  if(!history.some(x=>x.key===prior) && !history.some(x=>x.key===head.key)) {
    let previous;
    try { previous=await batch({key:prior}); } catch { /* latest remains usable */ }
    if(previous) await store(previous);
  }
  return store(await batch(head));
}
