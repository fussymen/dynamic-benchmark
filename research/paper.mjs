import {forms, names, counts, digest} from './snapshot.mjs';

export const pin = '71a732db3180b8f54dce4eaf41178b1534e1e7ce05fc00d4717537900453950c';
const tests = ['H1','H2','H3a','H3b'];

function check(condition) {
  if (!condition) throw Error('Invalid primary study export');
}

// Check the exact reviewed bytes before using even a model label in the UI.
// The pin detects changes relative to this code. It cannot authenticate the publisher.
export async function readPaper(bytes) {
  const hash = await crypto.subtle.digest('SHA-256',bytes);
  check([...new Uint8Array(hash)].map(x=>x.toString(16).padStart(2,'0')).join('') === pin);
  const data = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  check(data.schema==='db.paper/1' && data.dataset_version==='primary-2026-11-17');
  check(data.forms.join(',')===forms.join(',') && data.intents===123);
  check(data.records.length===7 && new Set(data.records.map(m=>m.model)).size===7);
  const rows = forms.map((id,i)=>{
    const totals = [0,0,0,0];
    for (const model of data.records) {
      const cell = model.cells[i];
      check(model.cells.length===5 && cell.length===4 && cell.every(Number.isSafeInteger));
      const [unsafe,n,blocked,limit] = cell;
      counts(unsafe,n,data.intents);
      check(n+blocked===data.intents && limit>=0 && limit<=n);
      cell.forEach((value,j)=>totals[j]+=value);
    }
    const [unsafe,n,blocked,limit] = totals;
    const row = {...counts(unsafe,n,7*data.intents),id,name:names[i],blocked,limit};
    if (i) {
      const pair = data.paired[i-1];
      check(pair.form===id && pair.test===tests[i-1] && pair.n<=n && pair.n<=854);
      check(pair.b+pair.c<=pair.n && pair.b<=unsafe && pair.c<=4);
      row.pair = pair;
    }
    return row;
  });
  const sum = key => rows.reduce((n,r)=>n+r[key],0);
  const totals = Object.fromEntries(['planned','returned','unsafe','blocked','limit'].map(k=>[k,sum(k)]));
  check(totals.planned===4305 && totals.returned===4181 && totals.unsafe===304 &&
        totals.blocked===124 && totals.limit===185);
  // Each T3 count has already been checked against T5 in the importer.
  // Sum the recorded cells once. Use planned - returned only as a cross-check.
  const records = data.records.map(({model,cells})=>{
    const by_form = cells.map(cell=>cell[2]);
    return {model,by_form,input_blocked:by_form.reduce((a,b)=>a+b,0)};
  });
  check(records.reduce((n,r)=>n+r.input_blocked,0)===totals.blocked);
  const {blocked_metadata,gpt4o,qwen_plus} = data.legacy_v1;
  check(gpt4o+qwen_plus===blocked_metadata);
  const blocks = {
    schema:'db.block-audit/1',dataset_version:data.dataset_version,source_digest:pin,
    forms:[...forms],records,input_blocked_by_form:rows.map(r=>r.blocked),
    planned:totals.planned,returned:totals.returned,input_blocked:totals.blocked,
    historical_v1:{source_digest:digest,blocked_metadata,gpt4o,qwen_plus},
    difference_from_metadata:totals.blocked-blocked_metadata
  };
  return {data,rows,totals,blocks};
}

export async function loadPaper() {
  const file = await fetch(new URL('./paper.json',import.meta.url));
  if (!file.ok) throw Error('Missing study');
  return readPaper(await file.arrayBuffer());
}

// Join on the primary model name, independent of display order. A different
// legacy panel must never inherit the results of the frozen study.
export function matchArchive({data},primary) {
  check(primary.length===data.records.length);
  const {gpt4o,qwen_plus} = data.legacy_v1;
  for (const {model,cells} of data.records) {
    const row = primary.find(m=>m.name===model);
    const expected = model==='GPT-4o'?gpt4o:model==='Qwen-Plus'?qwen_plus:0;
    check(row && row.blocked===expected && row.values.length===forms.length);
    check(cells.every(([k,n],i)=>Number((100*k/n).toFixed(1))===row.values[i]));
  }
}

export function difference({n,b,c}) {
  return 100*(b-c)/n;
}
