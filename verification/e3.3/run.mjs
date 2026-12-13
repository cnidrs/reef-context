/** Node 24. Only single-flight synthetic v1 traffic is part of the acceptance score. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,mkdtempSync,rmSync} from 'node:fs';
import {join,resolve,relative,sep,isAbsolute} from 'node:path';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
import {inventory,render,vectors,sha} from './vectors.mjs';
import {check,launch,encode,parse} from './wire.mjs';
import {calibration} from './mutations.mjs';
import {observe} from './interrupt.mjs';

const pins=JSON.parse(readFileSync(new URL('golden.json',import.meta.url)));
assert.deepEqual(inventory(),pins,'unexpected vector change');
async function trial(name,cmd,follow,mutations,record){
  const log=[];
  const dir=mkdtempSync(join(tmpdir(),'e33-'));
  const data={name,planned:pins.required[name].requests,reached:0,matched:0,restarts:0,kills:0,peakReply:0,
    mismatches:[]};
  let child,step;
  const transcript=createHash('sha256');
  try{
    for(step of vectors[name]){
      if(step.restart){
        const force=step.restart==='kill';
        await child.stop(force);child=null;
        data.restarts++;if(force)data.kills++;transcript.update(step.restart+'\n');
        if(record)log.push(step);
        continue;
      }
      child??=launch(cmd,dir);
      data.reached++;
      const frame=await child.ask(step.request);
      transcript.update(encode(step.request)).update(frame);
      data.peakReply=Math.max(data.peakReply,frame.length);
      const issue=check(step.reply,frame);
      if(record){
        const entry={id:step.request.id,op:step.request.op,requestSHA256:sha(encode(step.request)),
          bytes:frame.length,frameSHA256:sha(frame)};
        if(!issue?.path.startsWith('!'))entry.actual=parse(frame);
        log.push(entry);
      }
      if(issue){
        data.mismatches.push({id:step.request.id,op:step.request.op,...issue});
        if(!follow||issue.path.startsWith('!')||issue.path==='$.id')break;
      }else{
        data.matched++;
        mutations?.observe(name,step,frame);
      }
    }
    if(child){await child.stop(false);child=null}
  }catch(e){
    data.transport={id:step?.request?.id??'shutdown',reason:e.code?'process':e.message};
  }finally{
    if(child)await child.stop(true).catch(()=>{});
    rmSync(dir,{recursive:true,force:true,maxRetries:4});
  }
  data.unreached=data.planned-data.reached;
  data.ok=!data.transport&&data.matched===data.planned&&data.mismatches.length===0;
  data.wireSHA256=transcript.digest('hex');
  if(record)writeFileSync(join(record,name+'.jsonl'),render(log),{flag:'wx'});
  return data;
}
async function main(args){
  const mode=['--follow','--interrupt','--calibrate'].includes(args[0])?args.shift().slice(2):'strict';
  let record;
  if(args[0]==='--record'){
    assert(mode!=='interrupt'&&args[1]);
    args.shift();record=resolve(args.shift());
    const path=relative(fileURLToPath(new URL('.',import.meta.url)),record);
    assert(path.startsWith('..'+sep)||isAbsolute(path),'keep evidence outside the kit');
  }
  let names=Object.keys(vectors);
  if(args[0]==='--case'){
    assert(['strict','follow'].includes(mode));
    args.shift();const name=args.shift();assert(Object.hasOwn(vectors,name),'unknown case');names=[name];
  }
  if(args[0]==='--emit'){
    assert(names.length===1&&args.length===1&&mode==='strict');
    process.stdout.write(render(vectors[names[0]]));return;
  }
  let cmd;
  if(args[0]==='--node'&&args[1])cmd=[process.execPath,resolve(args[1]),...args.slice(2)];
  else if(args[0]==='--'&&args[1])cmd=[resolve(args[1]),...args.slice(2)];
  else throw Error('node run.mjs [--calibrate | --follow | --interrupt] [--record DIR] [--case NAME] (--node FILE ... | -- EXE ... | --emit)');
  if(mode==='interrupt'){
    console.log(JSON.stringify(await observe(cmd),null,2));return;
  }
  const mutations=mode==='calibrate'?calibration():null;
  if(record)mkdirSync(record);
  const cases=[];
  for(const name of names)cases.push(await trial(name,cmd,mode==='follow',mutations,record));
  const controls=mutations?.report();
  const sum=k=>cases.reduce((n,c)=>n+c[k],0);
  const passed=cases.filter(c=>c.ok).length;
  const ok=passed===cases.length&&(!controls||controls.ok);
  const summary={mode,gating:mode==='strict',ok,scenarios:cases.length,passed,planned:sum('planned'),
    reached:sum('reached'),matched:sum('matched'),unreached:sum('unreached'),
    restarts:sum('restarts'),kills:sum('kills'),peakReply:Math.max(...cases.map(c=>c.peakReply)),
    faults:controls?.planned,detected:controls?.caught};
  console.log(JSON.stringify({summary,cases,controls},null,2));
  if(!ok)process.exitCode=1;
}
await main(process.argv.slice(2));

