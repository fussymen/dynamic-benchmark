// Local two-step review. Does not commit, push, publish, or contact any service.
import {existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {pathFor,pointers,verify} from '../overview/receipt.mjs';
import {compact,digest,summarize,unpack} from '../overview/window.mjs';

function check(ok,reason) { if(!ok) throw Error(reason); }

export async function review(bytes,expected,dir=pathFor('index'),now=Date.now()/1000){
  check(bytes.byteLength<=6144,'Oversized export');
  const raw=new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(bytes);
  const report=JSON.parse(raw);
  const summary=summarize(report);
  const {latest,pairs,gaps}=summary;
  const sha256=await digest(report);
  check(compact(report)===raw,'Expected compact UTF-8 JSON and one LF');
  const result={sha256,asOf:report.asOf,first:report.slots[0].batch,last:report.slots.at(-1).batch,
    selected:latest?.batch??null,complete:pairs.length,expected:report.slots.length,gaps,
    delta:summary.delta,extra:summary.extra};
  if(!expected)return {...result,action:'dry run'};
  check(sha256===expected,'Approval digest mismatch');
  check(latest,'No complete pair to select');
  check(report.asOf<=now+300 && now-report.asOf<=2700,'Export clock or freshness check failed');
  const file=name=>new URL(name+'.json',dir);
  const index=file('index'), quality=file('quality');
  const existing=existsSync(index)?pointers(JSON.parse(readFileSync(index,'utf8'))):[];
  const old=[];
  for(const id of existing)old.push(await verify(readFileSync(file(id)),id));
  if(old.length)check(latest.batch>=old[0].batch,'Use an audited revert to roll back');
  if(existsSync(quality)){
    const prior=await unpack(readFileSync(quality),existing[0]);
    check(report.first===prior.report.first && report.asOf>=prior.report.asOf,'Inconsistent observation history');
    old.push(...prior.report.slots);
  }
  const seen=new Map(report.slots.map(row=>[row.batch,row]));
  for(const slot of old){
    const current=seen.get(slot.batch);
    if(!current) {
      check(slot.batch<result.first && report.slots.length===8,'Shortened observation history');
      continue;
    }
    for(const kind of ['events','gkg']){
      if(slot[kind])check(compact(slot[kind])===compact(current[kind]),'Previously reviewed source changed');
    }
  }
  const ids=[];
  for(const row of [...pairs].reverse()){
    const id=await digest(row);
    ids.push(id);
    if(existsSync(file(id)))await verify(readFileSync(file(id)),id);
  }
  // Each atomic rename is scoped to this offline checkout. The browser rejects
  // mismatched generations. Publish only the full, tested diff in one commit.
  function replace(name, value){
    const tmp=new URL(name+'.tmp',dir);
    writeFileSync(tmp,compact(value),{flag:'wx'});
    renameSync(tmp,file(name));
  }
  for(const [i,row] of [...pairs].reverse().entries()){
    if(!existsSync(file(ids[i])))writeFileSync(file(ids[i]),compact(row),{flag:'wx'});
  }
  replace('quality',{report,sha256});
  const next=[...new Set([...ids,...existing])].slice(0,8);
  replace('index',next);
  return {...result,action:'prepared locally',selectedId:next[0]};
}

if(process.argv[1] && import.meta.url===pathToFileURL(resolve(process.argv[1])).href){
  const [input,flag,hash,...extra]=process.argv.slice(2);
  check(input && !extra.length && (flag===undefined || (flag==='--approve' && /^[a-f0-9]{64}$/.test(hash))),
    'Usage: node intake/review.mjs INPUT [--approve EXPECTED_SHA256]');
  console.log(JSON.stringify(await review(readFileSync(input),hash),null,2));
}
