// Coordinator cross-check of raw worker traces, independent of the builder modules.
// The sealed Python checker separately scores the cuts.jsonl projections.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {sha} from './process.mjs';
import {History} from './state.mjs';

const edges={
  'init-dir':'mkdir','begin-state':'create-after','first-open':'open-after','empty-open':'open-after',
  'cancel-row':'attach-after',appended:'append-after','rebuild-before':'rebuild-before',
  'rebuild-after':'rebuild-after',flushed:'flushed',renamed:'renamed','release-before':'ticket-before',
  'release-after':'ticket-after','retire-before':'retire-before','retire-after':'retire-after',
  'sweep-A':'retire-after','sweep-B':'retire-after','sweep-pre':'rebuild-before',
  'sweep-post':'rebuild-after','hello-A':'retire-after','reject-A':'retire-after'
};
function id(label){return sha(JSON.stringify(['fixture','reef',label,'visit.r1',1]))}
function project(view){
  return Object.fromEntries(Object.entries(view.runs).map(([label,r])=>{
    assert.equal(r.state.id,id(label),'database identity');
    assert.equal(r.journal,'wal');
    assert.deepEqual(r.quick,[{quick_check:'ok'}]);
    if(r.parts===null)assert(!r.tables.includes('capture_parts'));
    return [label,{generation:r.state.generation,index:r.state.state,retired:r.state.retired===1,
      parts:r.parts?.length??0,commands:r.commands.length}];
  }));
}
function checkMetadata(view,wire,marker){
  for(const file of [view.wire,view.marker]){
    if(file.kind==='absent')continue;
    const body=JSON.stringify(file.body);
    const data=file.kind==='pending'?'pending':JSON.stringify({body,sha256:sha(body)});
    assert.equal(file.digest,sha(data),'metadata digest');
    assert.equal(file.bytes,Buffer.byteLength(data));
    if(file.kind==='snapshot')assert.equal(file.checksum,sha(body));
  }
  assert.equal(view.marker.kind,marker);
  assert.deepEqual(view.wire.body,wire,'wire facts');
}
function initial(before,expected){
  checkMetadata(before,expected.wire,'absent');
  assert.deepEqual(Object.keys(before.runs).map(id).sort(),Object.keys(expected.native).sort());
  for(const r of Object.values(before.runs)){
    const {last_tick,...info}=r.state;
    const chunks=r.parts.map(({id,pos,hex})=>({id,pos,length:hex.length/2,sha:sha(Buffer.from(hex,'hex'))}));
    assert(last_tick<=expected.wire.tick);
    assert.deepEqual({info,work:r.plan,commands:r.commands,captures:r.streams,chunks},
      expected.native[info.id],'acknowledged setup');
  }
}
function audit(row,raw){
  const name=row.case;
  const {before,held,worker,after,restarts}=raw;
  assert.equal(raw.errors.length+worker.errors.length+worker.tail.length,0);
  assert.deepEqual(worker.kills,[{live:true,reason:'barrier',sent:true}]);
  assert(worker.signal==='SIGKILL'||worker.exit===1);
  assert(held.pid>0 && held.pid===worker.pid,'worker identity');
  const events=held.events,edge=events.at(-1);
  assert.equal(edge.kind,edges[name],'edge identity');
  const sent=worker.transcript;
  const model=new History();
  const setup=sent.slice(0,-1);
  assert.deepEqual(worker.stdout.trim().split('\n').filter(Boolean).map(l=>JSON.parse(l)),setup.map(s=>s.reply));
  for(const {q,reply} of setup){
    assert(reply.ok&&reply.id===q.id);
    model.accept(q,reply);
  }
  if(name==='init-dir'){
    assert.equal(sent.length,0);
    assert.equal(before.root,false);
    assert.equal(after.root,true);
    assert.deepEqual(after.names,[]);
  }else{
    const {q,reply}=sent.at(-1);
    assert.deepEqual(held.request,q,'request identity');
    assert(!reply && q.op===row.op);
    initial(before,model.expected());
    assert.deepEqual(events[0],{kind:'pending',flush:true,bytes:7});
    for(const ev of events.filter(e=>e.sql)){
      assert.equal(ev.transaction,ev.kind.endsWith('-before'),'commit phase');
      assert.equal(ev.nativeId,ev.row.id,'commit identity');
    }
    if(edge.sql){
      const label=name==='sweep-B'?'B':['sweep-pre','sweep-post'].includes(name)?'C':'A';
      assert.equal(edge.nativeId,id(label),'committing run');
    }
    if(name.startsWith('release-')){
      assert.equal(edge.ticket,q.ticket);
      assert.equal(edge.present,name==='release-before','ticket presence');
      if(!edge.present)assert.equal(edge.deleted,true);
      const preview=setup.find(x=>x.q.id===q.ticket);
      assert.deepEqual(edge.ref,preview.q.ref);
    }
    if(['flushed','renamed'].includes(name)){
      // Expected contents at the known local commit edge only. No reply is inferred.
      const projected=structuredClone(before.wire.body);
      Object.values(projected.rows)[0].generation++;
      assert.deepEqual((name==='flushed'?after.marker:after.wire).body,projected);
    }
    checkMetadata(after,name==='renamed'?held.registry:before.wire.body,row.marker);
  }
  assert.deepEqual(after,raw.at,'held vs exited');
  assert.deepEqual(project(before),row.before,'before projection');
  assert.deepEqual(project(after),row.after,'after projection');
  assert.equal(after.wire.body?.tick??null,row.wireTick);
  assert.equal(after.marker.kind,row.marker);
  assert.equal(restarts.length,2);
  for(const [i,r] of restarts.entries()){
    assert(r.pid>0 && !r.signal && !r.error);
    assert.equal(r.input+r.stdout,'');
    assert.deepEqual(r.view,after,'restart state');
    assert.deepEqual({exit:r.exit,stdoutBytes:r.stdoutBytes},row.restarts[i]);
    if(name==='renamed')assert.equal(r.exit,0);
    else{
      assert.equal(r.exit,1);
      assert.match(r.stderr,name==='init-dir'?/ENOENT.*wire\.json/s:/inconsistent adapter or engine state/,'refusal reason');
    }
  }
  return setup.length;
}

function verify(rows,getTrace){
  assert.deepEqual(rows.map(r=>r.case).sort(),Object.keys(edges).sort());
  let setup=0,cold=0;
  const trials=new Map(),controls=[];
  for(const row of rows){
    const raw=getTrace(row.case);
    assert.equal(row.historicalOutcome,'unknown');
    assert.deepEqual(row.failures,[]);
    try{setup+=audit(row,raw)}
    catch(e){console.error('raw evidence',row.case);throw e}
    cold+=raw.restarts.length;
    trials.set(row.case,{row,raw});
  }
  function falsify(name,change,reason){
    const {row,raw}=structuredClone(trials.get(name));
    change(raw);
    assert.throws(()=>audit(row,raw),new RegExp(reason),reason);
    controls.push(reason);
  }
  falsify('begin-state',r=>r.held.pid++,'worker identity');
  falsify('rebuild-before',r=>r.held.events.at(-1).transaction=false,'commit phase');
  falsify('sweep-B',r=>{
    const s=r.held.events.at(-1);
    s.row.id=s.nativeId=id('A');
  },'committing run');
  falsify('release-after',r=>r.held.events.at(-1).present=true,'ticket presence');
  falsify('appended',r=>r.after.wire.digest='0'.repeat(64),'metadata digest');
  falsify('cancel-row',r=>r.restarts[0].stderr='unrelated exit','refusal reason');
  falsify('renamed',r=>r.restarts[1].view.wire.body.tick++,'restart state');
  return {rows:rows.length,acknowledgedSetupReplies:setup,coldStarts:cold,controls};
}

assert.equal(process.argv.length,3,'supply the builder result directory');
const read=name=>readFileSync(join(process.argv[2],name),'utf8');
const load=name=>JSON.parse(read(name));
const manifest=read('manifest.sha256').trimEnd().split('\n');
const hashes=new Map();
for(const line of manifest){
  const [digest,file]=line.split('  ');
  assert(/^[a-zA-Z0-9._/-]+$/.test(file)&&!file.includes('..')&&!file.startsWith('/'));
  assert(!hashes.has(file));
  hashes.set(file,digest);
  assert.equal(sha(read(file)),digest,file);
}
const data=read('cuts.jsonl');
assert.equal(hashes.get('cuts.jsonl'),sha(data));
const rows=data.trimEnd().split('\n').map(line=>JSON.parse(line));
const trace=name=>{
  const file='observations/'+name+'.json';
  assert(hashes.has(file));
  return load(file);
};
assert.equal(read('failures.jsonl'),'');
const result=verify(rows,trace);
const controls=name=>load('controls/'+name+'.json');
const unknown=controls('unknown'),cancel=trace('cancel-row');
assert.equal(cancel.held.request.value,'cancelled');
assert.equal(unknown.raw.held.request.value,'unknown');
assert.deepEqual(cancel.after,unknown.raw.after);
assert.deepEqual(trace('release-before').after,trace('release-after').after);
for(const name of ['hello-A','reject-A'])assert.deepEqual(trace('sweep-A').after,trace(name).after);
const fault=controls('north-south');
assert.deepEqual(fault.before.runs,fault.after.runs);
assert.equal(fault.after.marker.kind,'pending');
assert.deepEqual(fault.attempts.map(t=>JSON.parse(t.input).scope.run).sort(),['north','south']);
for(const t of fault.attempts){
  assert.equal(t.exit,1);
  assert.equal(t.stdoutBytes,0);
  assert.match(t.stderr,/inconsistent adapter or engine state/);
}
const matches=[];
for(const file of hashes.keys()){
  if(!file.startsWith('controls/baseline-'))continue;
  const {plain,watched}=load(file);
  assert.deepEqual(plain.after,watched.after);
  assert.equal(plain.worker.stdout,watched.worker.stdout);
  matches.push(file);
}
assert(matches.length>0);
const manifestSha256=sha(read('manifest.sha256'));
console.log(JSON.stringify({manifestSha256,verified:manifest.length,matchedSchedules:matches.length,
  ...result},null,2));
