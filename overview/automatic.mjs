// Only the paired server build marks these HTML entries. Never choose a source from the URL.
export const localLedger = globalThis.document?.querySelector?.('meta[name="gdelt-input"]')?.content==='local-ledger-v1';
const schema = localLedger ? 'gdelt-ledger-window/1' : 'gdelt-actions/1';
import {batchTime, validateSlot} from './receipt.mjs';
import {compact, digest} from './window.mjs';

export const base = localLedger ? '/counts/' : 'https://raw.githubusercontent.com/fussymen/dynamic-benchmark/public-intake-v1/';
const tables = ['events','gkg'];
const limit = 8192;
const check = ok => { if (!ok) throw Error('Invalid automatic aggregate'); };
const fields = (obj, list) => check(obj && typeof obj==='object' && !Array.isArray(obj) &&
  Object.keys(obj).join(' ')===list);
const complete = s => s.events && s.gkg;
const seconds = () => Math.floor(Date.now()/1000);

export async function verifyAuto(bytes, now=seconds()) {
  check(bytes.byteLength <= limit);
  const text = new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  const envelope = JSON.parse(text);
  fields(envelope,'data sha256');
  const {data, sha256} = envelope;
  check(text===compact(envelope) && await digest(data)===sha256);
  fields(data,'asOf conflicts fallback retryAfter schema slots source status');
  const {asOf,conflicts,fallback,retryAfter,slots,status} = data;
  check(data.schema===schema && data.source==='The GDELT Project https://www.gdeltproject.org/');
  check(Number.isSafeInteger(asOf) && asOf>=1424304000 && asOf<=now+300 && asOf<4102444800);
  check(['ok','invalid','limited','unavailable'].includes(status) && Number.isSafeInteger(retryAfter));
  check(status==='limited' ? retryAfter>asOf && retryAfter<4102444800 : retryAfter===0);
  check(Array.isArray(slots) && slots.length>=1 && slots.length<=8);
  const missing = new Set();
  const gaps = {events:0,gkg:0};
  const inspect = slot => {
    fields(slot,'batch events gkg schema');
    validateSlot(slot,true);
    for (const k of tables) {
      if (!slot[k]) {
        missing.add(slot.batch+':'+k);
        gaps[k]++;
        continue;
      }
      fields(slot[k],'distinct modified received rows sha256 skipped');
      check(slot[k].received<=asOf);
    }
    return batchTime(slot.batch);
  };
  const times=slots.map(inspect);
  for (let i=1;i<times.length;i++) check(times[i]-times[i-1]===900);
  check(times.at(-1)>=Math.floor(asOf/900)*900 && times.at(-1)<=asOf+900);
  check(Array.isArray(conflicts) && conflicts.every((tag,i)=>missing.has(tag) && (!i || tag>conflicts[i-1])));
  const pairs=slots.filter(complete);
  if (fallback!==null) check(!pairs.length && complete(fallback) && inspect(fallback)<times[0]);
  const latest=pairs.at(-1) || fallback;
  return {data,sha256,pairs,latest,gaps};
}

export function freshness(result, now=seconds()) {
  const {data,latest} = result;
  const sourceTime=latest && Math.min(latest.events.modified, latest.gkg.modified);
  return {
    stale: !latest || now-Math.min(sourceTime,data.asOf)>2700,
    older: !!latest && latest.batch!==data.slots.at(-1).batch,
    delayed: now-data.asOf>2700
  };
}

async function read(url) {
  const res=await fetch(url,{credentials:'omit',redirect:'error',cache:'no-store',
    referrerPolicy:'no-referrer',signal:AbortSignal.timeout(8500)});
  check(res.ok && Number(res.headers.get('Content-Length'))<=limit);
  const reader=res.body.getReader();
  const bytes=new Uint8Array(limit);
  let size=0;
  try {
    while (true) {
      const {value,done}=await reader.read();
      if (done) return bytes.subarray(0,size);
      check(size+value.length<=limit);
      bytes.set(value,size);
      size+=value.length;
    }
  } finally {await reader.cancel();}
}

export async function loadAuto(existing, get=read, now=seconds()) {
  for (const file of ['latest.json','previous.json']) {
    try {
      const result=await verifyAuto(await get(base+file),now);
      // A cache lag or a damaged first response must never roll the view backwards.
      if (existing) {
        check(result.data.asOf>=existing.data.asOf);
        check(result.data.asOf!==existing.data.asOf || result.sha256===existing.sha256);
      }
      return {...result, backup:file!=='latest.json',failed:false};
    } catch { /* only a validated older publication or a prior verified view can be used */ }
  }
  if (existing) return {...existing,failed:true};
  throw Error('No verified public GDELT aggregate');
}

// Only verified, public batches can populate the secondary Events table on the server edition.
export function eventRows(result) {
  if (!result) return [];
  const slots=result.data.slots.filter(s=>s.events).reverse();
  return slots.map(({batch,events})=>({
    key:batch, modified:events.modified*1000, received:events.received*1000,
    rows:events.rows, distinct:events.distinct
  }));
}
