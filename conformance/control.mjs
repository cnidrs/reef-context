/** Synthetic control only. No dependency on the fixtures or oracle. */
import {createHash} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,renameSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {isDeepStrictEqual as equal} from 'node:util';

const profile=JSON.parse(readFileSync(new URL('profile.json',import.meta.url)));
const L=profile.limits;
const store='synthetic-state.json';
const db=existsSync(store)?JSON.parse(readFileSync(store)):{at:0,runs:[]};
const handles=new Map(), tickets=new Map();
const fault=process.argv[2];
const sha=b=>createHash('sha256').update(b).digest('hex');
const name=s=>typeof s==='string' && /^[A-Za-z0-9_-]{1,32}$/.test(s);
const uint=x=>Number.isSafeInteger(x)&&x>=0;
const exact=(o,fields)=>o!=null&&typeof o==='object'&&!Array.isArray(o)&&equal(Object.keys(o).sort(),[...fields].sort());
const scopeOK=s=>exact(s,profile.scope)&&Object.values(s).every(name);
const digestOK=s=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const check=(yes,error='invalid')=>{if(!yes)throw error};
const persist=()=>{
  writeFileSync(store+'.next',JSON.stringify(db));
  renameSync(store+'.next',store);
};
const position=s=>({slot:s.slot,pipe:s.pipe});
const file=s=>'s'+s.key+'.bin';
const raw=s=>readFileSync(file(s));
const asText=b=>{try{return new TextDecoder('utf-8',{fatal:true,ignoreBOM:true}).decode(b)}catch{return null}};
const validCode=q=>/^[a-zA-Z0-9_-]{2,96}$/.test(q)&&/[a-zA-Z]/.test(q)&&/[0-9]/.test(q);
const fold=b=>b.map(x=>x>=65&&x<=90?x+32:x);
function planSources(plan){
  check(Array.isArray(plan)&&plan.length);
  check(plan.length<=L.slots,'limit');
  const list=[],seen=new Set();
  for(const [slot,c] of plan.entries()){
    check(exact(c,['name','required','pipes'])&&name(c.name)&&!seen.has(c.name));
    check(typeof c.required==='boolean'&&Array.isArray(c.pipes)&&
          c.pipes.every(p=>p==='out'||p==='err')&&new Set(c.pipes).size===c.pipes.length);
    seen.add(c.name);
    for(const pipe of c.pipes) list.push({slot,pipe,key:db.runs.length+'-'+slot+'-'+pipe,
      state:'absent',length:null,sha256:null,parts:[]});
  }
  check(plan.some(c=>c.required));
  return list;
}
function receipt(r){
  const required=r.values.filter((_,i)=>r.plan[i].required);
  const failed=required.some(x=>typeof x==='number'&&x!==0);
  const passed=r.closed&&required.every(x=>x===0);
  const sources=r.sources.map(({key,parts,...s})=>s);
  const evidence=!sources.length?'none':sources.every(s=>s.state==='absent')?'missing':
    sources.every(s=>s.state==='sealed')?'sealed':'partial';
  return {plan:r.plan,values:r.values,closed:r.closed,workload:failed?'failed':passed?'passed':'unknown',
    sources,evidence,generation:r.generation,index:r.index};
}
function source(r,q){
  check(uint(q.slot)&&['out','err'].includes(q.pipe));
  const s=r.sources.find(s=>s.slot===q.slot&&s.pipe===q.pipe);
  check(s,'missing');return s;
}
function capture(r,q){
  const s=source(r,q);
  if(q.op==='put'){
    check(uint(q.start)&&typeof q.bytes==='string'&&q.bytes.length);
    const b=Buffer.from(q.bytes,'base64');
    check(b.toString('base64')===q.bytes);
    check(s.state!=='sealed','sealed');
    check(b.length<=L.part,'limit');
    const old=s.state==='absent'?Buffer.alloc(0):raw(s);
    check(q.start<=old.length,'gap');
    if(q.start<old.length){
      check(s.parts.some(([pos,size])=>pos===q.start&&size===b.length)&&
        old.subarray(q.start,q.start+b.length).equals(b),'conflict');return {};
    }
    const total=r.sources.reduce((sum,s)=>sum+(s.length??0),0);
    check(s.parts.length<L.partsPerSource&&old.length+b.length<=L.source&&total+b.length<=L.run,'limit');
    const bytes=Buffer.concat([old,b]);
    writeFileSync(file(s),bytes);
    s.parts.push([q.start,b.length]);s.state='open';s.length=bytes.length;s.sha256=sha(bytes);
  }else{
    check(uint(q.length)&&digestOK(q.sha256));
    if(s.state==='sealed'){
      check(q.length===s.length&&q.sha256===s.sha256,'sealed');return {};
    }
    const bytes=s.state==='absent'?Buffer.alloc(0):raw(s);
    check(q.length===bytes.length&&q.sha256===sha(bytes),'integrity');
    if(s.state==='absent')writeFileSync(file(s),bytes);
    s.state='sealed';s.length=q.length;s.sha256=q.sha256;
  }
  r.index='pending';return {};
}
function bounded(r,q,reference=false){
  if(reference){
    check(exact(q,['scope','slot','pipe','start','end','sha256'])&&scopeOK(q.scope)&&digestOK(q.sha256));
    check(equal(q.scope,r.scope),'reference');
  }
  const s=source(r,q);
  check(uint(q.start)&&uint(q.end));
  check(s.state!=='absent','missing');
  if(reference) check(s.state==='sealed'&&s.sha256===q.sha256,'reference');
  check(q.start<=q.end&&q.end<=s.length&&(!reference||q.end>q.start),'bounds');
  check(q.end-q.start<=L.read,'limit');
  return s;
}
function read(r,q,reference=false){
  const s=bounded(r,q,reference);
  return {state:s.state,length:s.length,sha256:s.sha256,bytes:raw(s).subarray(q.start,q.end).toString('base64')};
}
// This control derives the logical index online. Count a whole source before returning
// any code matches so an overflow never leaks a misleading early prefix of hits.
function search(r,{mode,query,take}){
  check(typeof mode==='string'&&typeof query==='string'&&uint(take)&&take>0);
  check(take<=L.hits,'limit');
  const result={status:'unsupported',generation:r.generation,limited:false,skipped:[],hits:[]};
  if(!['literal','code','fold'].includes(mode)||mode==='fold'&&fault==='no-fold'||
     !query||Buffer.byteLength(query)>L.query||mode==='code'&&!validCode(query))return result;
  if(r.index==='pending'){result.status='pending';return result}
  const needle=Buffer.from(query);
  for(const s of r.sources){
    const skip=reason=>result.skipped.push({...position(s),reason});
    if(s.state!=='sealed'){skip(s.state);continue}
    const b=raw(s);
    if(b.includes(0)||asText(b)===null){skip('format');continue}
    const add=start=>{
      if(result.hits.length===take){result.limited=true;return false}
      result.hits.push({scope:r.scope,...position(s),start,end:start+needle.length,sha256:s.sha256});
      return true;
    };
    if(mode==='code'){
      let count=0;
      const offsets=[];
      for(const m of b.toString('latin1').matchAll(/[A-Za-z0-9_-]+/g)){
        if(!validCode(m[0]))continue;
        if(++count>L.occurrences)break;
        if(m[0]===query&&offsets.length<=take)offsets.push(m.index);
      }
      if(count>L.occurrences){skip('density');continue}
      for(const pos of offsets)if(!add(pos))break;
    }else{
      const hay=mode==='fold'?fold(b):b, pattern=mode==='fold'?fold(needle):needle;
      for(let pos=hay.indexOf(pattern);pos>=0;pos=hay.indexOf(pattern,pos+1))if(!add(pos))break;
    }
  }
  result.status=result.limited||result.skipped.length?'partial':'complete';
  return result;
}
function cancel(predicate){
  for(const [id,t] of tickets)if(predicate(t.handle))tickets.delete(id);
}
function execute(q){
  check(q.v===1,'version');
  check(Object.hasOwn(profile.requiredOps,q.op)&&name(q.id)&&uint(q.at));
  const fields=['v','id','at','op',...profile.requiredOps[q.op]];
  if(q.op!=='hello')fields.push('scope','handle');
  check(exact(q,fields));check(q.at>=db.at,'clock');db.at=q.at;
  if(q.op==='hello')return {contract:profile.contract,limits:L};
  check(scopeOK(q.scope)&&name(q.handle));
  let r=db.runs.find(r=>equal(r.scope,q.scope));
  const h=handles.get(q.handle);
  if(r&&q.at>=r.expires)r.retired=true;
  check(!r?.retired,'retired');
  if(q.op==='begin'||q.op==='attach'){
    check(!h,'exists');
    if(q.op==='begin'){
      check(!r,'exists');check(uint(q.expires)&&uint(q.until)&&q.at<q.until&&q.until<=q.expires);
      const sources=planSources(q.plan);
      r={scope:q.scope,plan:q.plan,sources,values:q.plan.map(()=>null),closed:false,expires:q.expires,
        generation:0,index:'pending',retired:false};
      db.runs.push(r);
    }else{
      check(r,'missing');check(uint(q.until)&&q.at<q.until&&q.until<=r.expires);
    }
    handles.set(q.handle,{r,until:q.until});return {};
  }
  check(h&&h.r===r&&q.at<h.until,'denied');
  switch(q.op){
    case 'renew':
      check(uint(q.until)&&q.until>h.until&&q.until<=r.expires);
      cancel(other=>other===h);h.until=q.until;return {};
    case 'revoke':
      cancel(other=>other.r===r);
      for(const other of handles.values())if(other.r===r)other.until=0;
      return {};
    case 'retire': r.retired=true;cancel(other=>other.r===r);return {};
    case 'outcome':
      check(!r.closed,'closed');check(uint(q.slot));check(q.slot<r.values.length,'missing');
      check(uint(q.value)&&q.value<=255||['unknown','cancelled'].includes(q.value));
      check(r.values[q.slot]===null||r.values[q.slot]===q.value,'conflict');
      r.values[q.slot]=q.value;return {};
    case 'close':r.closed=true;return {};
    case 'receipt':return receipt(r);
    case 'put':case 'seal':return capture(r,q);
    case 'read':return read(r,q);
    case 'rebuild':cancel(other=>other.r===r);r.index='ready';return {generation:++r.generation};
    case 'search':return search(r,q);
    case 'preview':bounded(r,q.ref,true);tickets.set(q.id,{handle:h,ref:q.ref});return {ticket:q.id};
    case 'release':{
      check(name(q.ticket));const t=tickets.get(q.ticket);
      check(t?.handle===h,'preview');const result=read(r,t.ref,true);
      tickets.delete(q.ticket);return result;
    }
  }
}

// Deliberately corrupt one observable rule at a time, outside the state machine.
function corrupt(q,r){
  const o=r.ok;
  if(fault==='id')r.id='wrong';
  if(fault==='byte'&&q.op==='read'&&o?.bytes){
    const b=Buffer.from(o.bytes,'base64');b[b.length-1]^=1;o.bytes=b.toString('base64');
  }
  if(fault==='failure'&&o?.workload==='failed'){o.workload='passed';o.values[1]=0}
  if(fault==='premature'&&o?.workload==='unknown'&&o.values[0]===0)o.workload='passed';
  if(fault==='leak'&&q.query==='quasar'&&q.scope.run==='r2'){
    const prior=db.runs[0];
    o.hits.push({scope:prior.scope,slot:0,pipe:'out',start:0,end:6,sha256:prior.sources[0].sha256});
  }
  if(fault==='coverage'&&o?.skipped?.length){o.skipped=[];o.status='complete'}
  if(fault==='offset'&&o?.hits?.length)o.hits[0].start++;
  if(fault==='peer'&&q.handle==='b'&&q.op==='release'&&r.error==='denied'){
    delete r.error;r.ok={};
  }
  if(fault==='reuse'&&q.op==='release'&&r.error==='preview'){delete r.error;r.ok={}}
  if(['oversize','boundary'].includes(fault)&&q.op==='search'){
    const line=JSON.stringify(r);
    return line+' '.repeat(L.reply-Buffer.byteLength(line)-(fault==='boundary'?1:0));
  }
  if(fault==='duplicate')return '{"v":1,'+JSON.stringify(r).slice(1);
  if(fault==='extra')return JSON.stringify(r)+'\n'+JSON.stringify(r);
  if(fault==='utf8')return Buffer.from([0xff]);
  return JSON.stringify(r);
}
for await(const line of createInterface({input:process.stdin,crlfDelay:Infinity})){
  const q=JSON.parse(line);
  const reply={v:1,id:q.id};
  try{reply.ok=execute(q)}catch(e){
    if(!profile.errors.includes(e))throw e;
    reply.error=e;
  }
  persist();
  process.stdout.write(corrupt(q,reply));process.stdout.write('\n');
}

