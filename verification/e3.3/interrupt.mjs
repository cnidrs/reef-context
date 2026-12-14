/** Diagnostic only. Pipe write completion is not an engine barrier. */
import {isDeepStrictEqual as same} from 'node:util';
import {mkdtempSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {interruptions} from './vectors.mjs';
import {launch,check,parse} from './wire.mjs';

async function one(cmd,label,delay){
  const {base,operation,branches}=interruptions[label];
  const dir=mkdtempSync(join(tmpdir(),'e33-'));
  const result={label,delayMs:delay,ack:'not-attempted',phase:'setup'};
  let child;
  try{
    child=launch(cmd,dir);
    for(const step of base){
      result.id=step.request.id;
      const d=check(step.reply,await child.ask(step.request));
      if(d)return {...result,observation:'setup-mismatch',issue:d};
    }
    result.id=operation.request.id;result.phase='delivery';
    const reply=await child.interrupt(operation.request,delay);child=null;
    let compatible=['before','after'];
    if(reply.includes(10)){
      const actual=parse(reply);
      if(same(actual,operation.reply)){result.ack='success';compatible=['after']}
      else if(actual?.id===operation.request.id&&actual?.v===1&&typeof actual.error==='string'){
        result.ack='rejection';compatible=['before'];
      }else return {...result,observation:'unexpected-ack'};
    }else result.ack=reply.length?'partial-line':'unseen';
    result.phase='reopen';child=launch(cmd,dir);
    for(let i=0;i<branches.before.length;i++){
      const q=branches.before[i].request;
      if(!same(q,branches.after[i].request))throw Error('invalid-branches');
      result.id=q.id;
      const frame=await child.ask(q);
      const mistakes=compatible.map(k=>({branch:k,issue:check(branches[k][i].reply,frame)}));
      compatible=mistakes.filter(m=>!m.issue).map(m=>m.branch);
      if(!compatible.length)return {...result,observation:'outside-branches',mistakes};
      result.phase='recovery';
    }
    await child.stop(false);child=null;
    delete result.id;
    return {...result,observation:compatible.join('-or-')};
  }catch(e){
    return {...result,observation:'inconclusive',reason:e.code?'process':e.message};
  }finally{
    if(child)await child.stop(true).catch(()=>{});
    rmSync(dir,{recursive:true,force:true,maxRetries:4});
  }
}
export async function observe(cmd){
  const observations=[];
  for(const label of Object.keys(interruptions))for(const delay of [0,5])
    observations.push(await one(cmd,label,delay));
  return {mode:'interrupt',gating:false,observations};
}

