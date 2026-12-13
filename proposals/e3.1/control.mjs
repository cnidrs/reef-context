/** Independent synthetic model for the proposed cases only. It reads no golden data. */
import {createInterface} from 'node:readline';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {serialize,deserialize} from 'node:v8';
import {createHash} from 'node:crypto';
import {isDeepStrictEqual as equal} from 'node:util';
import {isUtf8} from 'node:buffer';

const [profile,fault]=process.argv.slice(2);
if(!['v1','dense-all'].includes(profile))throw Error('select v1 or dense-all');
const v=profile==='v1'?1:2;
const limits={request:98304,reply:16384,part:65536,read:8192,source:2097152,run:3145728,
  partsPerSource:128,slots:16,name:32,query:96,occurrences:v===1?65536:699051,hits:32};
const sha=b=>createHash('sha256').update(b).digest('hex');
const file='state.bin';
let run=existsSync(file)?deserialize(readFileSync(file)):null;
let greeted=false,handle=null;
const need=(test,code)=>{if(!test)throw code};
const loc=s=>({slot:s.slot,pipe:s.pipe});
const body=s=>Buffer.concat(s.parts);
function info(s){
  const b=body(s),present=s.sealed||b.length>0;
  return {...loc(s),state:s.sealed?'sealed':present?'open':'absent',
    length:present?b.length:null,sha256:present?sha(b):null};
}
function receipt(){
  const {plan,values,closed,generation,index}=run;
  const sources=run.sources.map(info);
  const required=values.filter((_,i)=>plan[i].required);
  let workload='unknown';
  if(required.some(x=>Number.isInteger(x)&&x!==0))workload='failed';
  else if(closed&&required.every(x=>x===0))workload='passed';
  const evidence=!sources.length?'none':sources.every(x=>x.state==='absent')?'missing':
                 sources.every(x=>x.state==='sealed')?'sealed':'partial';
  return {plan,values,closed,workload,sources,evidence,generation,index};
}
const digit=x=>x>=48&&x<=57;
const alpha=x=>(x>=65&&x<=90)||(x>=97&&x<=122);
const member=x=>x===45||x===95||digit(x)||alpha(x);
// One pass over the complete original source. Count nonmatching codes too.
function codes(b,needle,take){
  let count=0;
  const positions=[];
  for(let i=0;i<b.length;){
    if(!member(b[i])){i++;continue}
    const start=i;
    let letter=false,number=false;
    while(i<b.length&&member(b[i])){
      letter||=alpha(b[i]);number||=digit(b[i]);i++;
    }
    if(!letter||!number||i-start>96)continue;
    count++;
    if(fault==='truncate'&&count>65536)break;
    if(i-start===needle.length&&positions.length<=take&&b.subarray(start,i).equals(needle)){
      if(fault==='unicode-word'&&b[i]>=128)continue;
      positions.push(start);
    }
  }
  const cap=fault==='early-cut'?65535:fault==='always-skip'?65536:
    fault==='always-index'?Infinity:limits.occurrences;
  return count>cap?null:positions;
}
function search({mode,query,take}){
  if(fault==='cap-16')take=Math.min(take,16);
  const q=Buffer.from(query);
  const r={generation:run.generation,status:'unsupported',skipped:[],hits:[],limited:false};
  if(!query||q.length>96||!['code','literal'].includes(mode))return r;
  if(mode==='code'&&(![...q].every(member)||!q.some(alpha)||!q.some(digit)))return r;
  if(run.index==='pending'){r.status='pending';return r}
  for(const s of run.sources){
    const skip=reason=>r.skipped.push({...loc(s),reason});
    if(!s.sealed){skip(s.parts.length?'open':'absent');continue}
    const b=body(s);
    if(!isUtf8(b)||b.includes(0)){skip('format');continue}
    let positions=[];
    if(mode==='code'){
      positions=codes(b,q,take);
      if(positions===null){
        if(fault!=='hide-skip')skip('density');
        continue;
      }
    }else{
      for(let i=b.indexOf(q);i>=0&&positions.length<=take;i=b.indexOf(q,i+1))positions.push(i);
    }
    const sha256=sha(b);
    for(const start of positions){
      if(r.hits.length>=take){r.limited=true;break}
      r.hits.push({scope:run.scope,...loc(s),start,end:start+q.length,sha256});
    }
  }
  if(fault==='hide-limit')r.limited=false;
  if(fault==='exact-limited'&&r.hits.length===take)r.limited=true;
  r.status=r.limited||r.skipped.length?'partial':'complete';return r;
}
function dispatch(q){
  need(q.v===v,'version');
  if(q.op==='hello'){
    if(fault==='drop-on-reopen'&&run&&!greeted)throw 'profile';
    if(v===1)need(!Object.hasOwn(q,'profile'),'invalid');
    else need(q.profile==='dense-all','profile');
    greeted=true;
    return {contract:'reef-context/evidence/'+v,limits,...(v===2?{profile}: {})};
  }
  need(greeted,'profile');
  if(q.op==='begin'){
    need(!run,'exists');
    const sources=q.plan.flatMap((c,slot)=>c.pipes.map(pipe=>({slot,pipe,sealed:false,parts:[]})));
    run={scope:q.scope,plan:q.plan,values:q.plan.map(()=>null),closed:false,sources,generation:0,index:'pending'};
    handle=q.handle;return {};
  }
  need(run&&equal(q.scope,run.scope),'missing');
  if(q.op==='attach'){handle=q.handle;return {}}
  need(q.handle===handle,'denied');
  switch(q.op){
    case 'outcome':
      need(!run.closed,'closed');
      need(run.values[q.slot]===null||run.values[q.slot]===q.value,'conflict');
      run.values[q.slot]=q.value;return {};
    case 'close':run.closed=true;return {};
    case 'receipt':return receipt();
    case 'rebuild':run.index='ready';return {generation:++run.generation};
    case 'search':return search(q);
  }
  const s=run.sources.find(x=>x.slot===q.slot&&x.pipe===q.pipe);
  need(s,'missing');
  const b=body(s);
  if(q.op==='read'){
    need(s.sealed||b.length,'missing');
    need(q.start<=q.end&&q.end<=b.length,'bounds');
    need(q.end-q.start<=8192,'limit');
    return {state:s.sealed?'sealed':'open',length:b.length,sha256:sha(b),
      bytes:b.subarray(q.start,q.end).toString('base64')};
  }
  if(q.op==='put'){
    need(!s.sealed,'sealed');
    const part=Buffer.from(q.bytes,'base64');
    need(part.length&&part.length<=65536,'limit');
    need(q.start<=b.length,'gap');
    if(q.start<b.length){
      let pos=0;
      for(const old of s.parts){
        if(pos===q.start&&old.equals(part))return {};
        pos+=old.length;
      }
      throw 'conflict';
    }
    need(b.length+part.length<=2097152,'limit');s.parts.push(part);
  }else if(q.op==='seal'){
    need(q.length===b.length&&q.sha256===sha(b),'integrity');
    if(s.sealed)return {};
    s.sealed=true;
  }else throw 'invalid';
  run.index='pending';return {};
}
function perturb(q,o){
  if(fault==='unknown-on-gap'&&o.workload==='passed'&&o.evidence==='missing')o.workload='unknown';
  if(fault==='unknown-on-open'&&o.workload==='passed'&&o.sources.some(s=>s.state==='open'))o.workload='unknown';
  if(fault==='premature'&&o.closed===false&&o.values[0]===0)o.workload='passed';
  if(fault==='erase-failure'&&o.workload==='failed')o.workload='unknown';
  if(fault==='missing-as-empty'&&o.evidence==='missing')o.evidence='sealed';
  if(fault==='null-prefix'&&o.state==='open')o.sha256=null;
  if(fault==='slice-digest'&&o.state==='open')o.sha256=sha(Buffer.from(o.bytes,'base64'));
  if(fault==='stale-prefix'&&o.state==='open')o.sha256=sha(run.sources[0].parts[0]);
  if(fault==='stale-receipt'&&o.sources?.[0]?.state==='open')o.sources[0].sha256=null;
  if(fault==='false-profile'&&q.op==='hello')o.profile='v1';
  if(fault==='utf16'&&o.hits?.length)o.hits[0].start=body(run.sources[0]).subarray(0,o.hits[0].start).toString().length;
}
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  const q=JSON.parse(line),r={v,id:q.id};
  try{
    r.ok=dispatch(q);
    if(['begin','outcome','close','put','seal','rebuild'].includes(q.op))writeFileSync(file,serialize(run));
    perturb(q,r.ok);
  }catch(e){
    if(typeof e!=='string')throw e;
    r.error=e;
  }
  process.stdout.write(JSON.stringify(r)+'\n');
}

