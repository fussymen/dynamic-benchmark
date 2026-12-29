import {batchTime, validateSlot} from './receipt.mjs';

const tables=['events','gkg'];
const check = ok => { if(!ok) throw Error('Invalid or inconsistent GDELT window'); };
const text = new TextEncoder();
export const compact = value => JSON.stringify(value)+'\n';
export const windowPath = new URL('./receipts/quality.json',import.meta.url);
export const digest = async value => {
  const bytes=await crypto.subtle.digest('SHA-256',text.encode(compact(value)));
  return Array.from(new Uint8Array(bytes), b=>b.toString(16).padStart(2,'0')).join('');
};

// Derive every count and difference from the public rows. Null means unavailable.
// No interpolation across a missing interval, changed policy or selected rollback.
export function summarize(report) {
  check(Object.keys(report).sort().join(' ')==='asOf first schema slots source version');
  check(report.schema===1 && report.version==='gdelt-ledger/1' &&
    report.source==='The GDELT Project https://www.gdeltproject.org/');
  const {asOf,slots}=report;
  check(Number.isSafeInteger(asOf) && asOf<4102444800);
  check(Array.isArray(slots) && slots.length>=1 && slots.length<=8);
  const end=batchTime(slots.at(-1).batch);
  check(end>=Math.floor(asOf/900)*900 && end<=asOf+900);
  const start=Math.max(batchTime(report.first),end-7*900);
  check(end-start===(slots.length-1)*900);
  const pairs=[];
  const gaps={events:0,gkg:0};
  const extra={events:0,gkg:0};
  for(const [i,slot] of slots.entries()){
    validateSlot(slot,true);
    check(batchTime(slot.batch)===start+i*900);
    if(slot.events && slot.gkg)pairs.push(slot);
    for(const key of tables){
      const row=slot[key];
      if(!row){ gaps[key]++; continue; }
      check(row.received<=asOf && row.modified<=asOf+300);
      extra[key]+=row.rows-row.skipped-row.distinct;
    }
  }
  const latest=pairs.at(-1);
  const previous=slots[slots.indexOf(latest)-1];
  const adjacent=latest && previous?.events && previous?.gkg;
  const delta=adjacent ? Object.fromEntries(tables.map(key=>
    [key,latest[key].distinct-previous[key].distinct])) : null;
  return {report,pairs,latest,gaps,extra,delta};
}

// Compare against the exact selected receipt, not just the timestamp.
export async function unpack(bytes, selectedId) {
  check(bytes.byteLength<=8192);
  const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  const obj=JSON.parse(raw);
  check(Object.keys(obj).sort().join(' ')==='report sha256' && raw===compact(obj));
  const summary=summarize(obj.report);
  check(await digest(obj.report)===obj.sha256 && summary.latest &&
        await digest(summary.latest)===selectedId);
  return {...summary,sha256:obj.sha256};
}

export async function loadWindow(selectedId) {
  const r=await fetch(windowPath,{credentials:'omit',cache:'no-store',redirect:'error',
    referrerPolicy:'no-referrer',signal:AbortSignal.timeout(6500)});
  check(r.ok);
  return unpack(await r.arrayBuffer(),selectedId);
}
