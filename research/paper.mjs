import {forms, names, counts} from './snapshot.mjs';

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
  return {data,rows,totals};
}

export function difference({n,b,c}) {
  return 100*(b-c)/n;
}
