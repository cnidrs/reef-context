// Derive expectations from the public fixtures. No engine or adapter imports.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {readFileSync,existsSync,readdirSync} from 'node:fs';
import {root,sha} from './process.mjs';

const profile=JSON.parse(readFileSync(join(root,'conformance/profile.json')));
const sameKeys=(o,keys)=>o && Object.keys(o).length===keys.length && keys.every(k=>Object.hasOwn(o,k));
const valid=s=>typeof s==='string' && /^[\w-]{1,32}$/.test(s);
function acceptedClock(q){
  const ops=profile.requiredOps;
  if(q.v!==1 || !Object.hasOwn(ops,q.op) || !valid(q.id) || !Number.isSafeInteger(q.at) || q.at<0)return false;
  const keys=['v','op','id','at',...ops[q.op]];
  if(q.op==='hello')return sameKeys(q,keys);
  return sameKeys(q,[...keys,'scope','handle']) && valid(q.handle) && sameKeys(q.scope,profile.scope) &&
    Object.values(q.scope).every(valid);
}
const key=s=>JSON.stringify(profile.scope.map(k=>s[k]));
const nativeId=s=>sha(JSON.stringify([s.principal,s.project,s.run,s.visit+'.'+s.revision,1]));
const streams=r=>Object.entries(r.streams).sort(([a],[b])=>a<b?-1:a>b?1:0);
const bytes=s=>Buffer.concat(s.parts.map(p=>p.data));
function skipped(s){
  if(!s.sealed)return true;
  const b=bytes(s);
  return b.includes(0)||!Buffer.from(b.toString('utf8')).equals(b);
}
function retire(r){
  r.retired=true;
  r.streams={};
  r.outcomes.clear();
}
export class History {
  tick=0;
  runs=new Map();
  accept(q,reply){
    if(!acceptedClock(q) || q.at<this.tick){
      assert(reply.error);
      return;
    }
    this.tick=q.at;
    for(const r of this.runs.values())if(!r.retired && q.at>=r.expires)retire(r);
    if(reply.error || q.op==='hello')return;
    const id=key(q.scope);
    if(q.op==='begin'){
      assert(!this.runs.has(id));
      this.runs.set(id,{scope:q.scope,plan:q.plan,expires:q.expires,outcomes:new Map(),streams:{},
        retired:false,generation:0,state:'pending',skipped:0,closed:false});
      return;
    }
    const r=this.runs.get(id);
    assert(r&&!r.retired);
    switch(q.op){
      case 'retire':retire(r);break;
      case 'outcome':r.outcomes.set(q.slot,q.value);break;
      case 'close':r.closed=true;break;
      case 'rebuild':
        r.generation++;
        r.state='ready';
        r.skipped=Object.values(r.streams).filter(skipped).length;
        break;
      case 'put':
      case 'seal': {
        const ordinal=r.plan[q.slot].pipes.indexOf(q.pipe);
        assert(ordinal>=0);
        const name=['pipe',String(q.slot).padStart(2,'0'),ordinal,q.pipe].join(':');
        const s=r.streams[name]??={parts:[],length:0,sealed:false};
        if(q.op==='seal'){
          assert.equal(q.sha256,sha(bytes(s)));
          assert.equal(q.length,s.length);
          if(!s.sealed)r.state='pending';
          s.sealed=true;
        }else{
          const data=Buffer.from(q.bytes,'base64');
          if(q.start===s.length){
            s.parts.push({pos:q.start,data});
            s.length+=data.length;
            r.state='pending';
          }else assert(s.parts.some(p=>p.pos===q.start&&p.data.equals(data)));
        }
      }
    }
  }
  expected(){
    const rows={},native={};
    for(const [k,r] of this.runs){
      const {scope,plan,expires,generation,state,skipped,closed}=r;
      const id=nativeId(scope),parts={},captures=[],chunks=[],cancelled=[],commands=[];
      for(const [slot,v] of r.outcomes){
        if(v==='cancelled')cancelled.push(slot);
        commands.push({slot,required:+plan[slot].required,exit:typeof v==='number'?v:null});
      }
      for(const [id,s] of streams(r)){
        if(s.parts.length)parts[id]=s.parts.length;
        captures.push({id,size:s.length,sha256:s.sealed?sha(bytes(s)):null});
        for(const p of s.parts)chunks.push({id,pos:p.pos,length:p.data.length,sha:sha(p.data)});
      }
      const work={required:[],optional:[],closed};
      plan.forEach((p,i)=>(p.required?work.required:work.optional).push(i));
      rows[k]=r.retired?null:{scope,plan,expires,cancelled,parts,generation};
      native[id]={info:{id,retired:+r.retired,expires,generation,state,skipped},work:r.retired?null:work,
        commands:commands.sort((a,b)=>a.slot-b.slot),captures,chunks};
    }
    return {wire:{tick:this.tick,rows},native};
  }
}

function inspect(path,tick,last){
  const db=new DatabaseSync(path,{readOnly:true});
  try{
    db.exec('PRAGMA query_only=ON; BEGIN');
    const all=sql=>db.prepare(sql).all().map(row=>({...row}));
    const info=all('SELECT * FROM state_b');
    assert.equal(info.length,1);
    const {last_tick:watermark,...run}=info[0];
    // Native time may lag global time when no native operation was needed.
    assert(Number.isSafeInteger(watermark)&&watermark>=(last.get(run.id)??0)&&watermark<=tick);
    last.set(run.id,watermark);
    const work=all("SELECT value FROM meta WHERE key='reef.workload'");
    assert(work.length<=1);
    return {info:run,work:work.length?JSON.parse(work[0].value):null,
      commands:all('SELECT * FROM commands_b ORDER BY slot'),
      captures:all('SELECT id,size,sha256 FROM capture_streams ORDER BY id'),
      chunks:all('SELECT id,pos,data FROM capture_parts ORDER BY id,pos')
        .map(({id,pos,data})=>({id,pos,length:data.length,sha:sha(data)}))};
  }finally{db.close()}
}
export function snapshot(dir,last){
  const base=join(dir,'reef-v1');
  assert(!existsSync(join(base,'wire.next')),'unresolved marker');
  const {body,sha256}=JSON.parse(readFileSync(join(base,'wire.json')));
  assert.equal(sha(body),sha256);
  const wire=JSON.parse(body),native={};
  for(const id of readdirSync(base).sort()){
    if(id==='wire.json')continue;
    assert.match(id,/^[a-f0-9]{64}$/);
    native[id]=inspect(join(base,id,'context.db'),wire.tick,last);
  }
  return {wire,native};
}
export function compare(expected,actual){
  assert.deepEqual(actual.wire,expected.wire,'adapter metadata');
  assert.deepEqual(actual.native,expected.native,'committed native facts');
}
