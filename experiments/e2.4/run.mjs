import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,statSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {bundles,sha} from './build.mjs';
import {key,scope} from './workloads.mjs';

assert.equal(process.versions.node.split('.')[0],'24');
const base=resolve(process.argv[2]??'output');
const proof=JSON.parse(readFileSync(join(base,'e23.json')));
const hashes=await bundles(proof);
const median=values=>{
  const sorted=values.toSorted((a,b)=>a-b);
  return (sorted[(sorted.length-1)>>1]+sorted[sorted.length>>1])/2;
};
const save=(name,data)=>writeFileSync(join(base,name+'.json'),JSON.stringify(data,null,2)+'\n');
mkdirSync('scratch',{recursive:true});
const script=join(import.meta.dirname,'trial.mjs');
async function trial(name,layout){
  const dir=mkdtempSync(join('scratch','m'.repeat(30)));
  const file=join(dir,key,'context.db');
  const tmp=resolve(dir);
  const p=spawn(process.execPath,[script,dir,name,layout,hashes[layout]],{
    env:{TEMP:tmp,TMP:tmp,TMPDIR:tmp,SQLITE_TMPDIR:tmp},stdio:['ignore','pipe','pipe']
  });
  let out='',err='',polls=0;
  let peak={total:0};
  const observe=s=>{if(s.total>peak.total)peak=s};
  p.stdout.on('data',b=>out+=b);
  p.stderr.on('data',b=>err+=b);
  const timer=setInterval(()=>{
    polls++;
    const [db,wal,shm]=['','-wal','-shm'].map(s=>statSync(file+s,{throwIfNoEntry:false})?.size??0);
    observe({db,wal,shm,total:db+wal+shm});
  },2);
  let status;
  try{status=await new Promise((res,rej)=>{p.once('error',rej);p.once('close',res)})}
  finally{clearInterval(timer)}
  assert.equal(status,0,err);
  const result=JSON.parse(out);
  for(const s of Object.values(result.disk))observe(s);
  return {...result,polls,peak};
}
function metrics(row){
  return {
    closedBytes:row.disk.closed.db,indexedTotal:row.disk.indexed.total,
    indexedWal:row.disk.indexed.wal,indexedShm:row.disk.indexed.shm,observedPeakBytes:row.peak.total,
    refAllocated:row.storage.refAllocated,refPayload:row.storage.refPayload,
    indexMs:row.ms.index,firstMs:row.ms.first,warmSearchMs:median(row.warmSearch),
    warmFetchMs:median(row.warmFetch),pointUs:1000*median(row.storage.pointBatches)/row.refCount
  };
}
function summarize(rows,parity){
  const entries=rows.map(metrics);
  const delta=entries.filter((_,i)=>i%2===0).map((_,i)=>{
    const a=i*2+(rows[2*i].layout==='baseline'?0:1);
    return Object.fromEntries(Object.keys(entries[a]).map(k=>[k,entries[a^1][k]-entries[a][k]]));
  });
  const mid=items=>Object.fromEntries(Object.keys(items[0]).map(k=>[k,median(items.map(x=>x[k]))]));
  const group=layout=>mid(entries.filter((_,i)=>rows[i].layout===layout));
  const baseline=group('baseline'),mapped=group('mapped');
  return {pairs:delta.length,rawBytes:parity.files.reduce((sum,f)=>sum+f.bytes,0),
    sources:parity.sources,chunks:parity.chunks,codes:parity.codes,refs:parity.refs,
    queries:parity.queries.length,citations:parity.queries.reduce((n,q)=>n+q.hits.length,0),
    paritySHA:sha(JSON.stringify(parity)),logicalRepeatedFieldBytes:rows[0].storage.repeatedBytes,
    baseline,mapped,medianPairedDelta:mid(delta),pairedDeltas:delta};
}
const env={node:process.version,sqlite:process.versions.sqlite,platform:process.platform,arch:process.arch,
  hashes,scope,clock:1000,ttl:30000,pollRequestedMs:2,worktreeChars:109,
  scripts:Object.fromEntries(['run','build','trial','workloads'].map(s=>[s,sha(readFileSync(join(import.meta.dirname,s+'.mjs')))]))};
const trials=[],parity={},summary={};
for(const name of ['original','varied256']){
  const rows=[];
  for(let pair=1;pair<=4;pair++){
    for(const layout of pair%2?['baseline','mapped']:['mapped','baseline']){
      const {parity:result,...data}=await trial(name,layout);
      if(!parity[name])parity[name]=result;
      assert.deepEqual(result,parity[name],`${name} ${layout} parity`);
      const row={pair,...data,refCount:result.refs,paritySHA:sha(JSON.stringify(result))};
      rows.push(row);trials.push(row);
    }
    console.log('PAIR',name,pair,'parity ok',parity[name].refs,'refs');
  }
  summary[name]=summarize(rows,parity[name]);
}
save('e24-raw',{env,trials,parity});
save('e24',{env,summary});
console.log('COMPLETE',trials.length,'fresh stores');
