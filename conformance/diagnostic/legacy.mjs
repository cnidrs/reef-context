/**
 * Optional diagnostic. Calls only the public API of one external compiled artifact.
 * This probes projections of frozen inputs, never supplies v1 replies to the oracle.
 */
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {isDeepStrictEqual as equal} from 'node:util';

import {Run,pin} from './bundle.mjs';
const runner=fileURLToPath(new URL('../run.mjs',import.meta.url));
const observations=[];
function compare(test,field,expected,observed){
  observations.push({test,field,expected,observed,agreement:equal(expected,observed)});
}
const stream=q=>'cmd:'+q.slot+':std'+q.pipe;
const empty=Buffer.alloc(0);
function emit(test){
  const child=spawnSync(process.execPath,[runner,'--case',test,'--emit'],
    {encoding:'utf8',windowsHide:true,shell:false,maxBuffer:8*1024*1024,timeout:15000});
  assert.equal(child.status,0,'fixture expansion failed');
  return child.stdout.trimEnd().split('\n').map(line=>JSON.parse(line)).filter(s=>s.request);
}
async function probe(test,run){
  const steps=emit(test);
  const dir=mkdtempSync(join(tmpdir(),'reef-legacy-'));
  const open=[];
  const begin=steps[0].request;
  const q=id=>steps.find(s=>s.request.id==='q'+id);
  const clock={now:begin.at};
  async function connect(create=true){
    assert.equal(begin.scope.revision,'rev');
    const scope={...begin.scope,revision:1};
    const api=await Run.connect(dir,scope,()=>clock.now,create?begin.expires-clock.now:undefined);
    open.push(api);
    const token=api.grant(scope);
    return (method,...args)=>api[method](token,...args);
  }
  function writes(api){
    for(const {request:r} of steps){
      if(r.op==='put'){
        api('open',stream(r));
        api('append',stream(r),r.start,Buffer.from(r.bytes,'base64'));
      }
      if(r.op==='seal')api('seal',stream(r),r.length,r.sha256);
    }
  }
  try{
    await run({api:await connect(),connect,open,steps,q,writes,clock,
      check:(field,expected,observed)=>compare(test,field,expected,observed)});
  }finally{
    try{for(const api of open.reverse())api.close()}
    finally{rmSync(dir,{recursive:true,force:true,maxRetries:4})}
  }
}

await probe('02-planned',async({q,api,open,connect,writes,check})=>{
  // Project committed observations. No counterpart for the missing command declaration.
  for(const id of [2,5]){
    const {slot,value}=q(id).request;
    api('record',slot,value,empty,empty,q(1).request.plan[slot].required);
  }
  writes(api);open.pop().close();
  const reader=await connect(false);
  check('workload after handle reopen',q(8).reply.ok.workload,reader('receipt').workload);
  const info=reader('info',stream(q(6).request));
  check('open prefix length',q(8).reply.ok.sources[0].length,info.length);
  check('open prefix digest',q(8).reply.ok.sources[0].sha256,info.sha256);
});
await probe('03-failure',async({api,q,steps,check})=>{
  for(const {request:r} of steps)if(r.op==='outcome')api('record',r.slot,r.value,empty,empty,true);
  const expected=steps.at(-1).reply.ok,observed=api('receipt');
  check('committed exits',expected.values,observed.commands.map(c=>c.exit));
  check('failure verdict',expected.workload,observed.workload);
});
await probe('08-pages',async({api,steps,writes,check})=>{
  writes(api);
  const reads=steps.filter(s=>s.request.op==='read');
  let exact=0;
  for(const {request:r,reply:{ok}} of reads){
    const found=api('read',stream(r),r.start,r.end);
    if(found.sealed&&found.length===ok.length&&found.sha256===ok.sha256&&
       Buffer.from(found.data).toString('base64')===ok.bytes)exact++;
  }
  check('exact sealed pages and slices without restart',reads.length,exact);
});
for(const n of [65535,65536,65537])await probe('13-dense-'+n,async({api,steps,writes,check})=>{
  writes(api);
  let state;
  try{api('rebuild');state=api('receipt').index}
  catch(e){if(e.message!=='identifier capacity')throw e;state=e.message+' / '+api('receipt').index}
  check('rebuild on sealed pair','ready',state);
  if(state==='ready'){
    const code=steps.find(s=>s.request.mode==='code'&&s.reply.ok.generation===2);
    const answer=api('search',code.request.query);
    const positions=answer.hits.slice(0,2).map(h=>[h.start,h.end]);
    check('first two code positions',code.reply.ok.hits.map(h=>[h.start,h.end]),positions);
  }
  const {request:r,reply}=steps.find(s=>s.request.op==='read');
  const bytes=api('read',stream(r),r.start,r.end).data;
  check('raw tail after rebuild attempt',reply.ok.bytes,Buffer.from(bytes).toString('base64'));
});
for(const test of ['11-cuts','12-grammar'])await probe(test,async({api,steps,writes,check})=>{
  writes(api);api('rebuild');
  for(const {request:r,reply} of steps){
    if(r.op!=='search'||!['A1','BUOY_86-F1','BRIDGE_42','vaportrailhound'].includes(r.query))continue;
    const answer=api('search',r.query);
    const spans=hits=>hits.map(h=>[h.start,h.end]);
    check(r.query+' positions via legacy '+answer.mode,spans(reply.ok.hits),spans(answer.hits));
  }
});
await probe('17-withdrawal',async({api,open,connect,writes,check,q})=>{
  writes(api);api('rebuild');
  const peer=await connect(false);
  const query=q(5).request.ref;
  const ref={stream:stream(query),start:query.start,end:query.end,sha256:query.sha256};
  const key=peer('prepare',ref);open[0].revoke();
  let result;
  try{result='delivered '+peer('deliver',key).length+' bytes'}
  catch(e){if(e.message!=='unavailable')throw e;result='denied'}
  check('peer release after revoke',q(11).reply.error,result);
});
await probe('19-retire',async({open,connect,writes,api,check})=>{
  writes(api);open[0].retire();
  let allowed=true;
  try{await connect(false)}catch(e){if(e.message!=='unavailable')throw e;allowed=false}
  check('can reopen retired scope',false,allowed);
});
const differences=observations.filter(r=>!r.agreement).length;
console.log(JSON.stringify({kind:'legacy-projections-only',bundleSHA256:pin,
  unsupported:['plan and authoritative close','independent outcome on streamed command',
    'per-handle lease deadlines and renewal','explicit literal mode','per-source coverage reasons',
    'detached reference carrying all scope fields','v1 envelopes and errors'],
  projections:observations.length,differences,observations},null,2));

