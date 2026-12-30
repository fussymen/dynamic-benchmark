import {createHash} from 'node:crypto';

// Test-only metadata. No archive fields, samples or private ledger are read.
export function example(now) {
  const boundary=now-now%900;
  const slots=[boundary-900,boundary].map((ts,i)=>{
    const batch=new Date(ts*1000).toISOString().replace(/\D/g,'').slice(0,14);
    const events={distinct:12+i,modified:ts,received:ts,rows:16,sha256:'1'.repeat(64),skipped:0};
    return {batch,events,gkg:{...events,distinct:9,sha256:'2'.repeat(64),skipped:2},schema:1};
  });
  return {asOf:now,conflicts:[],fallback:null,retryAfter:0,schema:'gdelt-actions/1',slots,
    source:'The GDELT Project https://www.gdeltproject.org/',status:'ok'};
}

export function encode(data) {
  const sha256=createHash('sha256').update(JSON.stringify(data)+'\n').digest('hex');
  return Buffer.from(JSON.stringify({data,sha256})+'\n');
}
