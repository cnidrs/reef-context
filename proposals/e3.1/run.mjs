/** Offline, single-flight stdio tests. No application imports. */
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {isDeepStrictEqual as same} from 'node:util';
import assert from 'node:assert/strict';
import {spec,profiles,names,expand,digest,render} from './fixtures.mjs';

const control=[process.execPath,fileURLToPath(new URL('control.mjs',import.meta.url))];
const pins=JSON.parse(readFileSync(new URL('golden.json',import.meta.url)));
const timeout=10000;
const limit=spec.profiles.v1.expected.limits.reply;
function fixture(profile,name){
  const steps=expand(profile,name);
  assert.equal(digest(render(steps)),pins[name][profile],'changed golden transcript');
  return steps;
}
function parse(bytes){
  if(bytes.includes(13)||bytes.subarray(0,3).equals(Buffer.from('efbbbf','hex')))throw Error('framing');
  let line,value;
  try{line=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}catch{throw Error('utf8')}
  try{value=JSON.parse(line)}catch{throw Error('json')}
  const maps=[];
  // Check decoded keys too, so "v" and "\u0076" cannot coexist in one object.
  for(const [s] of line.matchAll(/"(?:[^"\\]|\\.)*"\s*:?|[{}]/g)){
    if(s==='{')maps.push(new Set());
    if(s==='}')maps.pop();
    if(s.endsWith(':')){
      const key=JSON.parse(s.slice(0,-1));
      if(maps.at(-1).has(key))throw Error('duplicate');
      maps.at(-1).add(key);
    }
  }
  return value;
}
function mismatch(want,got,path='$'){
  if(same(want,got))return '';
  if(want&&got&&typeof want==='object'&&typeof got==='object'&&Array.isArray(want)===Array.isArray(got)){
    for(const k of Object.keys(want)){
      const sub=mismatch(want[k],got[k],path+'.'+k);
      if(sub)return sub;
    }
  }
  return path;
}
function launch(cmd,cwd){
  const env={HOME:cwd,USERPROFILE:cwd,TEMP:cwd,TMP:cwd,TMPDIR:cwd};
  for(const k of ['PATH','SystemRoot','WINDIR','PATHEXT','LANG','LC_ALL'])if(process.env[k])env[k]=process.env[k];
  const p=spawn(cmd[0],cmd.slice(1),{cwd,env,stdio:['pipe','pipe','pipe'],windowsHide:true,shell:false});
  p.stderr.resume();
  let active,ended,fault,line=Buffer.alloc(0);
  function fail(reason){
    fault??=Error(reason);
    if(active){clearTimeout(active.timer);active.reject(fault);active=null}
  }
  p.on('error',()=>fail('launch'));
  p.stdin.on('error',()=>fail('stdin'));
  p.stdout.on('error',()=>fail('stdout'));
  const done=new Promise(resolve=>p.once('close',(code,signal)=>{
    ended={code,signal};if(active)fail('early-eof');resolve();
  }));
  p.stdout.on('data',part=>{
    if(fault)return;
    if(!active)return fail('extra');
    if(line.length+part.length>limit)return fail('oversize');
    line=Buffer.concat([line,part]);
    const at=line.indexOf(10);
    if(at===-1)return;
    if(at!==line.length-1)return fail('extra');
    clearTimeout(active.timer);active.resolve(line);active=null;line=Buffer.alloc(0);
  });
  return {
    ask(q){
      if(fault)throw fault;
      if(ended)throw Error('early-exit');
      return new Promise((resolve,reject)=>{
        active={resolve,reject,timer:setTimeout(()=>fail('timeout'),timeout)};
        p.stdin.write(JSON.stringify(q)+'\n');
      });
    },
    async stop(kill){
      const premature=!!ended;
      if(!ended){
        if(kill)p.kill('SIGKILL');else p.stdin.end();
        const timer=setTimeout(()=>{fail('shutdown');p.kill('SIGKILL')},timeout);
        try{await done}finally{clearTimeout(timer)}
      }
      if(fault)throw fault;
      if(premature||(!kill&&ended.code!==0)||(kill&&ended.code===0))throw Error('exit');
    }
  };
}
async function trial(profile,name,cmd,allowRefusal){
  const steps=fixture(profile,name);
  const dir=mkdtempSync(join(tmpdir(),'e31-'));
  let child,request;
  const row={profile,name,requests:0,restarts:0,kills:0,peak:0};
  try{
    for(const step of steps){
      if(step.restart){
        const kill=step.restart==='kill';
        await child.stop(kill);child=null;
        row.restarts++;if(kill)row.kills++;continue;
      }
      request=step.request;row.requests++;
      child??=launch(cmd,dir);
      const bytes=await child.ask(request);
      row.peak=Math.max(row.peak,bytes.length);
      const got=parse(bytes.subarray(0,-1));
      if(got?.id!==request.id)throw Error('id');
      if(profile==='dense-all'&&allowRefusal&&request.id==='h0'&&
        (same(got,{v:1,id:'h0',error:'version'})||same(got,{v:2,id:'h0',error:'profile'}))){
        await child.stop(false);child=null;return {...row,result:'unsupported'};
      }
      const diff=mismatch(step.reply,got);
      if(diff)throw Error(diff);
    }
    await child.stop(false);child=null;
    return {...row,result:'pass'};
  }catch(e){
    return {...row,result:'fail',id:request.id,op:request.op,issue:e.code?'process':e.message};
  }finally{
    if(child)await child.stop(true).catch(()=>{});
    rmSync(dir,{recursive:true,force:true,maxRetries:4});
  }
}
async function suite(profile,selected,cmd){
  const cases=[];
  for(const name of selected){
    const check=await trial(profile,name,cmd,cases.length===0);
    cases.push(check);
    if(check.result==='unsupported')break;
  }
  const sum=k=>cases.reduce((n,c)=>n+c[k],0);
  const failed=cases.filter(c=>c.result==='fail').length;
  const result=failed?'fail':cases[0].result;
  const summary={profile,result,scenarios:cases.length,failed,requests:sum('requests'),
    restarts:sum('restarts'),kills:sum('kills'),peakReply:Math.max(...cases.map(c=>c.peak))};
  return {summary,cases};
}
async function main(args){
  if(args.length===1&&args[0]==='--self-test'){
    const positive=[],negative=[];
    for(const profile of profiles)positive.push(await suite(profile,names,[...control,profile]));
    for(const [fault,profile,name,id,issue] of JSON.parse(readFileSync(new URL('faults.json',import.meta.url)))){
      const c=await trial(profile,name,[...control,profile,fault],false);
      negative.push({fault,profile,name,id:c.id,issue:c.issue,caught:c.result==='fail'&&c.id===id&&c.issue===issue});
    }
    const refused=await trial('dense-all',names[0],[...control,'v1'],true);
    const ok=positive.every(r=>r.summary.result==='pass')&&negative.every(n=>n.caught)&&refused.result==='unsupported';
    const report={ok,profiles:positive.map(x=>x.summary),caught:negative.filter(n=>n.caught).length,
      declined:refused.result,negative,cases:positive.flatMap(x=>x.cases)};
    console.log(JSON.stringify(report,null,2));if(!ok)process.exitCode=1;return;
  }
  const profile=args.shift();
  assert(profiles.includes(profile),'choose v1 or dense-all');
  let selected=names;
  if(args[0]==='--case'){args.shift();selected=[args.shift()];assert(names.includes(selected[0]))}
  if(args[0]==='--emit'){
    assert(selected.length===1&&args.length===1);
    process.stdout.write(render(fixture(profile,selected[0])));return;
  }
  let cmd;
  if(!args.length)cmd=[...control,profile];
  else if(args[0]==='--node'&&args[1])cmd=[process.execPath,resolve(args[1]),...args.slice(2)];
  else if(args[0]==='--'&&args[1])cmd=[resolve(args[1]),...args.slice(2)];
  else throw Error('expected [--case NAME] [--emit | --node FILE ... | -- EXECUTABLE ...]');
  const report=await suite(profile,selected,cmd);
  console.log(JSON.stringify(report,null,2));
  process.exitCode={pass:0,fail:1,unsupported:2}[report.summary.result];
}
await main(process.argv.slice(2));

