/** External oracle. Reads pinned expectations only. Never imports the implementation. */
import {spawn} from 'node:child_process';
import {readFileSync,readdirSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual as equal} from 'node:util';
import assert from 'node:assert/strict';

const here=fileURLToPath(new URL('.',import.meta.url));
const load=f=>readFileSync(join(here,f),'utf8');
const sha=b=>createHash('sha256').update(b).digest('hex');
const profile=JSON.parse(load('profile.json'));
const blobs=new Map();
for(const [key,{chunks,sha256,size}] of Object.entries(JSON.parse(load('blobs.json')))){
  const bytes=Buffer.concat(chunks.map(c=>{
    if(typeof c==='string')return Buffer.from(c);
    return Buffer.from((c.text??c.hex).repeat(c.n??1),c.hex?'hex':'utf8');
  }));
  assert.equal(sha(bytes),sha256,key);assert.equal(bytes.length,size,key);
  blobs.set(key,bytes);
}
function expand(key,value){
  if(!value?.$bytes)return value;
  const [blob,start,end]=value.$bytes,b=blobs.get(blob);
  assert(b&&Number.isSafeInteger(start)&&Number.isSafeInteger(end)&&start>=0&&end>=start&&end<=b.length);
  return b.subarray(start,end).toString('base64');
}
const all=readdirSync(join(here,'cases')).filter(f=>f.endsWith('.jsonl')).sort().map(f=>f.slice(0,-6));
function steps(name){
  assert(all.includes(name),'unknown scenario');
  const ids=new Set();
  return load('cases/'+name+'.jsonl').trimEnd().split('\n').map(line=>{
    const step=JSON.parse(line,expand);
    if(step.restart){assert(['clean','kill'].includes(step.restart));return step}
    const {request,reply}=step;
    assert(request.id===reply.id&&!ids.has(request.id));ids.add(request.id);
    assert(Buffer.byteLength(JSON.stringify(request))+1<=profile.limits.request);
    assert(Buffer.byteLength(JSON.stringify(reply))+1<=profile.limits.reply);
    return step;
  });
}
function failure(kind,detail){return Object.assign(new Error(kind),{kind,detail})}
function parseFrame(buf){
  if(buf.includes(13)||buf.subarray(0,3).equals(Buffer.from([239,187,191])))throw failure('framing');
  let line;
  try{line=new TextDecoder('utf-8',{fatal:true}).decode(buf)}catch{throw failure('utf8')}
  let obj;
  try{obj=JSON.parse(line)}catch{throw failure('json')}
  // Scan a syntactically valid JSON document. Only member names precede a colon.
  const stack=[];
  for(const [token] of line.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)){
    if(token==='{')stack.push(new Set());
    if(token==='}')stack.pop();
    if(token.endsWith(':')){
      const key=JSON.parse(token.slice(0,-1));
      if(stack.at(-1).has(key))throw failure('duplicate');
      stack.at(-1).add(key);
    }
  }
  return obj;
}
const timeout=10000;
function processFor(cmd,cwd){
  const env={};
  for(const k of ['PATH','SystemRoot','WINDIR','PATHEXT','COMSPEC','LANG','LC_ALL'])
    if(process.env[k]!=null)env[k]=process.env[k];
  Object.assign(env,{TMPDIR:cwd,TMP:cwd,TEMP:cwd,HOME:cwd,USERPROFILE:cwd});
  const child=spawn(cmd[0],cmd.slice(1),{cwd,env,shell:false,windowsHide:true,stdio:['pipe','pipe','pipe']});
  let fault,pending,closed,bytes=Buffer.alloc(0),stderrBytes=0;
  function fail(err){
    fault??=err;
    if(pending){const p=pending;pending=null;clearTimeout(p.timer);p.reject(fault)}
  }
  child.on('error',()=>fail(failure('launch')));
  child.stdin.on('error',()=>fail(failure('stdin')));
  child.stdout.on('error',()=>fail(failure('stdout')));
  child.stderr.on('data',part=>{stderrBytes+=part.length});
  const done=new Promise(resolve=>child.once('close',(code,signal)=>{
    closed={code,signal};if(pending)fail(failure('early-eof'));resolve();
  }));
  child.stdout.on('data',piece=>{
    if(fault)return;
    if(!pending)return fail(failure('extra'));
    if(bytes.length+piece.length>profile.limits.reply)return fail(failure('oversize'));
    bytes=Buffer.concat([bytes,piece]);
    const end=bytes.indexOf(10);
    if(end<0)return;
    if(end!==bytes.length-1)return fail(failure('extra'));
    const p=pending;pending=null;clearTimeout(p.timer);
    const line=bytes;bytes=Buffer.alloc(0);
    p.resolve(line);
  });
  return {
    async exchange(request){
      if(fault)throw fault;
      if(closed)throw failure('early-eof');
      return new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>fail(failure('timeout')),timeout);
        pending={resolve,reject,timer};
        child.stdin.write(JSON.stringify(request)+'\n');
      });
    },
    async stop(kill=false){
      const premature=!!closed;
      if(!closed){
        if(kill)child.kill('SIGKILL');else child.stdin.end();
        const timer=setTimeout(()=>{fail(failure('shutdown'));child.kill('SIGKILL')},timeout);
        try{await done}finally{clearTimeout(timer)}
      }
      if(fault)throw fault;
      if(bytes.length)throw failure('framing');
      if(premature||(!kill&&(closed.code!==0||closed.signal)))throw failure('exit',{stderrBytes});
      if(kill&&closed.code===0)throw failure('expected-kill');
    }
  };
}
// Localize the first divergence without logging candidate data, paths or source bytes.
function diff(a,b,path='$'){
  if(equal(a,b))return null;
  if(a&&b&&typeof a==='object'&&typeof b==='object'&&Array.isArray(a)===Array.isArray(b)){
    for(const k of Object.keys(a)){
      if(!Object.hasOwn(b,k))return path+'.'+k;
      const d=diff(a[k],b[k],path+'.'+k);
      if(d)return d;
    }
  }
  return path;
}
async function trial(name,cmd){
  const scenario=steps(name);
  const dir=mkdtempSync(join(tmpdir(),'reef-'));
  const stats={name,requests:0,restarts:0,kills:0,discarded:0,peakReply:0,optional:'none'};
  let processIO,request;
  const transcript=createHash('sha256');
  try{
    for(const step of scenario){
      if(step.restart){
        const kill=step.restart==='kill';
        await processIO.stop(kill);processIO=null;
        stats.restarts++;if(kill)stats.kills++;transcript.update(step.restart+'\n');continue;
      }
      request=step.request;stats.requests++;
      processIO??=processFor(cmd,dir);
      const frame=await processIO.exchange(request);
      stats.peakReply=Math.max(stats.peakReply,frame.length);
      transcript.update(JSON.stringify(request)+'\n');transcript.update(frame);
      const actual=parseFrame(frame.subarray(0,-1));
      if(actual?.id!==request.id)throw failure('id');
      if(step.optional){
        const unsupported={v:1,id:request.id,ok:{status:'unsupported',generation:step.reply.ok.generation,
          limited:false,skipped:[],hits:[]}};
        if(equal(actual,unsupported)){stats.optional='unsupported';continue}
        stats.optional='implemented';
      }
      const mismatch=diff(step.reply,actual);
      if(mismatch)throw failure('mismatch',mismatch);
      // Wait for the durable barrier, verify the wire, then lose all client state.
      if(step.discard)stats.discarded++;
    }
    await processIO.stop();processIO=null;
    return {...stats,ok:true,wireSHA256:transcript.digest('hex')};
  }catch(e){
    if(!e.kind)throw e;
    return {...stats,ok:false,id:request?.id,op:request?.op,kind:e.kind,detail:e.detail};
  }finally{
    if(processIO)await processIO.stop(true).catch(()=>{});
    rmSync(dir,{recursive:true,force:true,maxRetries:4});
  }
}

const model=[process.execPath,join(here,'control.mjs')];
// Each fault must fail for the planned reason, at the planned request.
const mutants=[
  ['byte','07-replay','read','mismatch','$.ok.bytes'],
  ['failure','03-failure','receipt','mismatch','$.ok.values.1'],
  ['premature','02-planned','receipt','mismatch','$.ok.workload'],
  ['leak','15-isolation','search','mismatch','$.ok.hits'],
  ['coverage','10-coverage','search','mismatch','$.ok.status'],
  ['offset','11-cuts','search','mismatch','$.ok.hits.0.start'],
  ['peer','17-withdrawal','release','mismatch','$.error'],
  ['reuse','16-reference','release','mismatch','$.error'],
  ['oversize','14-budget','search','oversize'],
  ['utf8','01-wire','hello','utf8'],
  ['duplicate','01-wire','hello','duplicate'],
  ['id','01-wire','hello','id'],
  ['extra','01-wire','hello','extra']
];
async function main(){
  const args=process.argv.slice(2);
  let names=all;
  if(args[0]==='--case'){args.shift();names=[args.shift()];assert(all.includes(names[0]))}
  if(args[0]==='--emit'){
    assert(args.length===1&&names.length===1);
    for(const step of steps(names[0]))console.log(JSON.stringify(step));
    return;
  }
  const test=args[0]==='--self-test';
  let cmd;
  if(args[0]==='--node'&&args.length>=2)cmd=[process.execPath,resolve(args[1]),...args.slice(2)];
  else if(args[0]==='--'&&args.length>=2)cmd=[resolve(args[1]),...args.slice(2)];
  else if(!args.length||test&&args.length===1&&names===all)cmd=model;
  else throw Error('usage: node run.mjs [--case name] [--node file ... | -- executable ... | --emit] or node run.mjs --self-test');
  const cases=[];
  for(const name of names)cases.push(await trial(name,cmd));
  const controls=[];
  if(test){
    for(const [fault,name,op,kind,detail] of mutants){
      const observed=await trial(name,[...model,fault]);
      const detected=!observed.ok&&observed.op===op&&observed.kind===kind&&observed.detail===detail;
      controls.push({fault,detected,name,op:observed.op,id:observed.id,kind:observed.kind,detail:observed.detail});
    }
    const probe=await trial('26-optional-fold',[...model,'no-fold']);
    controls.push({fault:'optional-decline',detected:probe.ok&&probe.optional==='unsupported',accepted:probe.ok});
    const boundary=await trial('14-budget',[...model,'boundary']);
    controls.push({fault:'exact-budget',detected:boundary.ok&&boundary.peakReply===profile.limits.reply,accepted:boundary.ok});
  }
  const sum=k=>cases.reduce((t,c)=>t+c[k],0);
  const failures=cases.filter(c=>!c.ok).length;
  const ok=!failures&&controls.every(c=>c.detected);
  const summary={ok,scenarios:cases.length,failed:failures,requests:sum('requests'),restarts:sum('restarts'),
    kills:sum('kills'),discarded:sum('discarded'),peakReply:Math.max(...cases.map(c=>c.peakReply)),
    optionalUnsupported:cases.filter(c=>c.optional==='unsupported').length,
    detected:controls.filter(c=>c.detected&&!Object.hasOwn(c,'accepted')).length};
  console.log(JSON.stringify({summary,cases,controls},null,2));if(!ok)process.exitCode=1;
}
await main();

