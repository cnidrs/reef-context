import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {mkdtempSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
import {spawnSync} from 'node:child_process';
import {Run} from './dist/engine.mjs';

const hash=b=>createHash('sha256').update(b).digest('hex');
const empty=Buffer.alloc(0);
const clock=()=>1000;
const scope=run=>({principal:'ember',project:'project',visit:'review',revision:1,run});
const root=()=>mkdtempSync(join(tmpdir(),'e23-'));
const file=dir=>join(dir,readdirSync(dir)[0],'context.db');
async function open(t,run,dir=root(),ttl=30000){
  const s=scope(run);
  const r=await Run.connect(dir,s,clock,ttl);
  t.after(()=>r.close());
  return {r,k:r.grant(s),dir};
}
function evidence(t,data){
  t.diagnostic('E23 '+JSON.stringify({test:t.name,...data}));
}

test('required commands need explicit closure and evidence, not index state',async t=>{
  const {r,k,dir}=await open(t,'planned');
  for(const slots of [[],[0,0],[-1],[1.5]])assert.throws(()=>r.plan(k,slots));
  r.plan(k,[0,1],[2]);
  assert.throws(()=>r.plan(k,[0]));
  assert.throws(()=>r.open(k,'cmd:3:stdout'));
  assert.throws(()=>r.attach(k,1,0,false));
  r.record(k,0,0,Buffer.from('done'),empty);
  r.rebuild(k);
  const missing=r.receipt(k);
  assert.equal(missing.index,'ready');
  assert.equal(missing.workload,'unknown');
  assert.deepEqual(missing.incomplete,[1]);
  const pipe='cmd:1:stdout';
  r.open(k,pipe);
  r.append(k,pipe,0,Buffer.from('abc'));
  r.ingest(k,'cmd:1:stderr',Buffer.from('warning'));
  r.close();
  const resumed=await Run.connect(dir,scope('planned'),clock);
  t.after(()=>resumed.close());
  const pass=resumed.grant(scope('planned'));
  const interrupted=resumed.receipt(pass);
  assert.equal(interrupted.workload,'unknown');
  assert.deepEqual(interrupted.incomplete,[1]);
  resumed.rebuild(pass);
  const partial=resumed.search(pass,'warning');
  assert.deepEqual([partial.generation,partial.skipped,partial.exhaustive],[2,1,false]);
  assert.deepEqual(partial.hits.map(hit=>hit.stream),['cmd:1:stderr']);
  assert.deepEqual(resumed.search(pass,'abc').hits,[]);
  assert.deepEqual(resumed.receipt(pass),{...interrupted,index:'ready'});
  assert.equal(Buffer.from(resumed.read(pass,pipe,0,3).data).toString(),'abc');
  for(const [out,err] of [['axc','warning'],['abcdef','different']]){
    assert.throws(()=>resumed.record(pass,1,0,Buffer.from(out),Buffer.from(err)),/conflicting capture/);
    assert.deepEqual(resumed.search(pass,'warning'),partial);
    assert.equal(resumed.receipt(pass).commands.length,1);
    assert.deepEqual(resumed.info(pass,pipe),{length:3,sealed:false,sha256:null});
  }
  resumed.record(pass,1,0,Buffer.from('abcdef'),Buffer.from('warning'));
  assert.equal(resumed.receipt(pass).index,'pending');
  assert.equal(Buffer.from(resumed.read(pass,pipe,0,6).data).toString(),'abcdef');
  resumed.record(pass,2,7,empty,empty,false);
  assert.equal(resumed.receipt(pass).workload,'unknown');
  const closed=resumed.closeWorkload(pass);
  assert.equal(closed.workload,'passed');
  assert.equal(closed.index,'pending');
  resumed.close();
  const final=await Run.connect(dir,scope('planned'),clock);
  t.after(()=>final.close());
  const grant=final.grant(scope('planned'));
  assert.deepEqual(final.receipt(grant),closed);
  assert.throws(()=>final.attach(grant,1,9),/closed/);
  assert.throws(()=>final.open(grant,pipe),/closed/);
  evidence(t,{missing,interrupted,closed});
});

test('exit-only attachment never fabricates pipes or erases required failure',async t=>{
  const results=[];
  for(const exit of [0,null,7]){
    const {r,k}=await open(t,'partial');
    r.plan(k,[0,1,2]);
    r.record(k,0,0,empty,empty);
    r.open(k,'cmd:1:stdout');
    r.append(k,'cmd:1:stdout',0,Buffer.from('prefix'));
    r.attach(k,1,exit);
    assert.throws(()=>r.attach(k,1,0));
    const expected=exit===7?'failed':'unknown';
    assert.equal(r.receipt(k).workload,expected);
    const closed=r.closeWorkload(k);
    assert.equal(closed.workload,expected);
    assert.deepEqual(closed.incomplete,[1,2]);
    assert.equal(r.info(k,'cmd:1:stdout').sealed,false);
    assert.throws(()=>r.info(k,'cmd:1:stderr'),/Unknown stream/);
    assert.throws(()=>r.append(k,'cmd:1:stdout',6,Buffer.from('x')),/closed/);
    results.push(closed);
    r.close();
  }
  const {r,k}=await open(t,'legacy');
  r.record(k,0,0,empty,empty);
  r.open(k,'cmd:1:stdout');
  assert.equal(r.receipt(k).workload,'unknown');
  assert.throws(()=>r.plan(k,[0]));
  assert.throws(()=>r.closeWorkload(k));
  r.attach(k,1,1);
  assert.equal(r.receipt(k).workload,'failed');
  const unknown=await open(t,'unknown');
  unknown.r.plan(unknown.k,[0]);
  unknown.r.record(unknown.k,0,null,empty,empty);
  unknown.r.rebuild(unknown.k);
  assert.equal(unknown.r.closeWorkload(unknown.k).workload,'unknown');
  evidence(t,{results,legacy:r.receipt(k)});
});

test('dense identifiers retain every occurrence and independent search after process restart',async t=>{
  const rows=[];
  for(const n of [65535,65536,65537]){
    const {r,k,dir}=await open(t,'density');
    const b=Buffer.from('A1 '.repeat(n)+'xy '.repeat(65537-n));
    assert.equal(b.length,196611);
    r.ingest(k,'other.log',Buffer.from('harborsignal'));
    r.rebuild(k);
    r.ingest(k,'dense.log',b);
    assert.throws(()=>r.search(k,'harborsignal'),/index_pending/);
    const start=performance.now();
    r.rebuild(k);
    const indexMs=performance.now()-start;
    r.close();
    const db=new DatabaseSync(file(dir),{readOnly:true});
    try{
      const counts=db.prepare(`SELECT count(*) n,min(c.ord) last FROM codes_b c JOIN refs_b r USING(source,ord)
        WHERE token='A1' AND stream='dense.log' AND start=(-c.ord-1)*3 AND end=start+2 AND sha256=?`).get(hash(b));
      assert.equal(counts.n,n);
      assert.equal(counts.last,-n);
    }finally{db.close()}
    const reader=spawnSync(process.execPath,[join(import.meta.dirname,'density-reader.mjs'),dir,String(n)],
      {encoding:'utf8',timeout:30000});
    assert.equal(reader.status,0,reader.stderr);
    const data=JSON.parse(reader.stdout);
    assert.equal(data.sha256,hash(b));
    rows.push({occurrences:n,indexMs,...data});
  }
  evidence(t,{rows});
});

test('a mid-rebuild SQL failure rolls back the replacement and leaves raw reads usable',async t=>{
  const {r,k,dir}=await open(t,'rollback');
  r.ingest(k,'src',Buffer.from('signal A1 B2'));
  r.rebuild(k);
  const before=r.search(k,'A1');
  const db=new DatabaseSync(file(dir));
  try{
    db.exec(`CREATE TRIGGER interrupt BEFORE INSERT ON codes_b WHEN NEW.ord=-2
      BEGIN SELECT RAISE(ABORT,'stop indexing'); END`);
    assert.throws(()=>r.rebuild(k),/stop indexing/);
    assert.deepEqual(r.search(k,'A1'),before);
    assert.equal(r.search(k,'B2').hits.length,1);
    assert.equal(r.search(k,'signal').hits[0].stream,'src');
    r.ingest(k,'more',Buffer.from('second'));
    assert.throws(()=>r.rebuild(k),/stop indexing/);
    assert.throws(()=>r.search(k,'signal'),/index_pending/);
    assert.equal(Buffer.from(r.read(k,'more',0,6).data).toString(),'second');
    db.exec('DROP TRIGGER interrupt');
    r.rebuild(k);
    assert.equal(r.search(k,'second').generation,before.generation+1);
    evidence(t,{originalGeneration:before.generation,recoveredGeneration:r.search(k,'second').generation});
  }finally{db.close()}
});

test('one cooperating handle per scope; coordinates persist but grants do not',async t=>{
  const {r,k,dir}=await open(t,'first');
  const s=scope('first');
  const other=await open(t,'second',dir);
  const bytes=Buffer.from('same evidence');
  for(const item of [{r,k},other]){
    item.r.ingest(item.k,'src',bytes);
    item.r.rebuild(item.k);
  }
  const hit=JSON.parse(JSON.stringify(r.search(k,'evidence').hits[0]));
  const otherHit=other.r.search(other.k,'evidence').hits[0];
  assert.deepEqual(hit.scope,s);
  assert.deepEqual({...hit,scope:otherHit.scope},otherHit);
  assert.throws(()=>other.r.prepare(other.k,hit),/unavailable/);
  assert.throws(()=>r.prepare(k,otherHit),/unavailable/);
  for(const field of Object.keys(s)){
    const wrong={...s,[field]:field==='revision'?2:'elsewhere'};
    assert.throws(()=>r.prepare(k,{...hit,scope:wrong}),/unavailable/);
  }
  assert.throws(()=>r.prepare(k,{...hit,scope:undefined}),/unavailable/);
  const revoked=r.prepare(k,hit);
  const otherKey=other.r.prepare(other.k,otherHit);
  await assert.rejects(Run.connect(dir,s,clock),/already active/);
  const duplicate=await import('./dist/engine.mjs?independent-import');
  await assert.rejects(duplicate.Run.connect(dir,s,clock),/already active/);
  r.revoke();
  assert.throws(()=>r.deliver(k,revoked),/unavailable/);
  assert.deepEqual(Buffer.from(other.r.deliver(other.k,otherKey)),bytes);
  const fresh=r.grant(s);
  assert.throws(()=>r.deliver(fresh,revoked),/unavailable/);
  assert.throws(()=>r.prepare(k,hit),/unavailable/);
  const rebuilt=r.prepare(fresh,hit);
  r.rebuild(fresh);
  assert.throws(()=>r.deliver(fresh,rebuilt),/unavailable/);
  const stale=r.prepare(fresh,hit);
  r.close();
  const opening=Run.connect(dir,s,clock);
  await assert.rejects(Run.connect(dir,s,clock),/already active/);
  const next=await opening;
  t.after(()=>next.close());
  r.close();
  await assert.rejects(Run.connect(dir,s,clock),/already active/);
  const pass=next.grant(s);
  assert.throws(()=>next.deliver(pass,stale),/unavailable/);
  assert.throws(()=>next.prepare(fresh,hit),/unavailable/);
  const once=next.prepare(pass,hit);
  assert.deepEqual(Buffer.from(next.deliver(pass,once)),bytes);
  assert.throws(()=>next.deliver(pass,once),/unavailable/);
  evidence(t,{hit,otherScope:otherHit.scope,generation:next.search(pass,'evidence').generation});
});

test('chunk misses are not absence; literal verification is bounded to raw bytes',async t=>{
  const {r,k}=await open(t,'boundary');
  const q='harborsignal';
  const raw=Buffer.from(' '.repeat(4090)+q+' AX-5492');
  r.ingest(k,'text',raw);
  assert.throws(()=>r.search(k,q),/index_pending/);
  const literal=r.verifyLiteral(k,'text',q);
  assert.equal(literal.status,'found');
  assert.deepEqual(literal.match,{start:4090,end:4102});
  assert.equal(literal.sha256,hash(raw));
  assert.equal(Buffer.from(r.read(k,'text',literal.match.start,literal.match.end).data).toString(),q);
  assert.equal(r.verifyLiteral(k,'text',q,0,4096).status,'unknown');
  assert.equal(r.verifyLiteral(k,'text','Harborsignal').status,'absent');
  r.rebuild(k);
  const miss=r.search(k,q);
  assert.equal(miss.status,'ready');
  assert.equal(miss.mode,'explore');
  assert.equal(miss.limited,false);
  assert.equal(miss.exhaustive,false);
  assert.deepEqual(miss.hits,[]);
  assert.equal(r.search(k,'AX-5492').exhaustive,true);
  assert.equal(r.search(k,'AX-5493').exhaustive,true);
  const binary=Buffer.concat([Buffer.alloc(65532),Buffer.from(q)]);
  r.open(k,'binary');
  r.append(k,'binary',0,binary.subarray(0,65536));
  assert.equal(r.verifyLiteral(k,'binary',q).status,'unknown');
  r.append(k,'binary',65536,binary.subarray(65536));
  r.seal(k,'binary',binary.length,hash(binary));
  assert.equal(r.verifyLiteral(k,'binary',q).status,'unknown');
  assert.throws(()=>r.verifyLiteral(k,'binary',q,0,binary.length),/range/);
  for(const bad of ['','é'.repeat(129),'\ud800'])assert.throws(()=>r.verifyLiteral(k,'text',bad));
  const crossing=r.verifyLiteral(k,'binary',q,65530);
  assert.deepEqual(crossing.match,{start:65532,end:65544});
  assert.throws(()=>r.search(k,q),/index_pending/);
  r.rebuild(k);
  const partial=r.search(k,'AX-5493');
  assert.equal(partial.status,'text_only');
  assert.equal(partial.skipped,1);
  assert.equal(partial.limited,false);
  assert.equal(partial.exhaustive,false);
  r.revoke();
  assert.throws(()=>r.verifyLiteral(k,'text',q),/unavailable/);
  evidence(t,{miss,literal,crossing,partial});
});
