import assert from 'node:assert/strict';
import {mkdirSync,readFileSync,readdirSync,writeFileSync,appendFileSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {names,expand,digest,render} from '../../proposals/e3.1/fixtures.mjs';
import {root,sha,setup,worker} from './process.mjs';
import {History,snapshot,compare} from './state.mjs';

const out=setup();
const load=f=>readFileSync(join(root,f),'utf8');
const golden=JSON.parse(load('proposals/e3.1/golden.json'));
const blobs=new Map();
for(const [key,{chunks,size,sha256}] of Object.entries(JSON.parse(load('conformance/blobs.json')))){
  const bytes=Buffer.concat(chunks.map(c=>typeof c==='string'?Buffer.from(c):
    Buffer.from((c.text??c.hex).repeat(c.n??1),c.hex?'hex':'utf8')));
  assert.equal(bytes.length,size);
  assert.equal(sha(bytes),sha256);
  blobs.set(key,bytes);
}
function decode(_,v){
  if(!v?.$bytes)return v;
  const [blob,start,end]=v.$bytes;
  return blobs.get(blob).subarray(start,end).toString('base64');
}
const controls={};
function challenge(want,got,where){
  const rows=Object.values(got.wire.rows).filter(Boolean);
  const runs=Object.values(got.native);
  function test(name,index,edit,why=/adapter metadata/){
    if(controls[name]||index<0)return;
    const changed=structuredClone(got);
    edit(changed,index);
    assert.throws(()=>compare(want,changed),why,name);
    controls[name]=where;
  }
  test('global time',0,m=>m.wire.tick++);
  test('stale generation',runs.findIndex(r=>r.info.generation>0),
    (m,i)=>Object.values(m.native)[i].info.generation--,/committed native facts/);
  const corrupt=(name,when,fn)=>test(name,rows.findIndex(when),
    (m,i)=>fn(Object.values(m.wire.rows).filter(Boolean)[i]));
  corrupt('part count',r=>Object.keys(r.parts).length,r=>r.parts[Object.keys(r.parts)[0]]++);
  corrupt('cancellation',r=>r.cancelled.length,r=>r.cancelled.pop());
  corrupt('pipe order',r=>r.plan.some(s=>s.pipes.length>1),r=>r.plan.find(s=>s.pipes.length>1).pipes.reverse());
  test('scope swap',rows.length>=2?0:-1,m=>{
    const [a,b]=Object.values(m.wire.rows).filter(Boolean);
    [a.scope,b.scope]=[b.scope,a.scope];
  });
  test('part digest',runs.findIndex(r=>r.chunks.length),
    (m,i)=>Object.values(m.native)[i].chunks[0].sha='0'.repeat(64),/committed native facts/);
}
const results=[];
async function scenario(suite,name,steps){
  const dir=join(out,suite+'-'+name);
  mkdirSync(dir);
  const model=new History(),last=new Map(),digest=createHash('sha256');
  const stats={suite,name,requests:0,rejections:0,restarts:0,kills:0,dbReads:0,discarded:0};
  let child;
  try{
    for(const step of steps){
      if(step.restart){
        await child.stop(step.restart==='kill');
        child=null;
        stats.restarts++;
        if(step.restart==='kill')stats.kills++;
        continue;
      }
      child??=worker(dir);
      const q=step.request;
      const reply=await child.send(q);
      const expected=step.optional&&reply.ok?.status==='unsupported'?
        {id:q.id,v:1,ok:{status:'unsupported',generation:step.reply.ok.generation,limited:false,skipped:[],hits:[]}}:step.reply;
      assert.deepEqual(reply,expected);
      model.accept(q,expected);
      const want=model.expected(),got=snapshot(dir,last);
      compare(want,got);
      const where=[suite,name,q.id];
      challenge(want,got,where);
      stats.requests++;
      if(reply.error)stats.rejections++;
      if(step.discard)stats.discarded++;
      stats.dbReads+=Object.keys(got.native).length;
      const row={suite,name,id:q.id,op:q.op,reply:sha(JSON.stringify(reply)),state:sha(JSON.stringify(got))};
      const line=JSON.stringify(row)+'\n';
      appendFileSync(join(out,'barriers.jsonl'),line);
      digest.update(line);
    }
  }catch(e){
    console.error(suite,name,'at request',stats.requests+1);
    throw e;
  }finally{if(child)await child.stop()}
  results.push({...stats,digest:digest.digest('hex')});
}
for(const f of readdirSync(join(root,'conformance/cases')).filter(f=>f.endsWith('.jsonl')).sort()){
  const steps=load('conformance/cases/'+f).trimEnd().split('\n').map(l=>JSON.parse(l,decode));
  await scenario('frozen',f.slice(0,-6),steps);
}
for(const name of names){
  const steps=expand('v1',name);
  assert.equal(digest(render(steps)),golden[name].v1);
  await scenario('supplement',name,steps);
}
const totals={};
for(const [suite,n] of [['frozen',761],['supplement',285]]){
  const rows=results.filter(r=>r.suite===suite);
  totals[suite]={scenarios:rows.length};
  for(const key of ['requests','rejections','restarts','kills','dbReads','discarded'])
    totals[suite][key]=rows.reduce((v,r)=>v+r[key],0);
  assert.equal(totals[suite].requests,n);
}
assert.equal(Object.keys(controls).length,7,JSON.stringify(controls));
writeFileSync(join(out,'state.json'),JSON.stringify({totals,controls,results},null,2)+'\n');
console.log({totals,controls});
