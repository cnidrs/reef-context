import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { Run } from '../../typescript/dist-e36d/engine.mjs';

const hash = data => createHash('sha256').update(data).digest('hex');

async function fixture(t, run) {
  mkdirSync('scratch', {recursive:true});
  const dir = mkdtempSync(join(resolve('scratch'), 'native-'));
  const scope = {principal:'local', project:'river', visit:'survey', revision:1, run};
  let r;
  async function connect(ttl) {
    r?.close();
    r = await Run.connect(dir, scope, () => 10, ttl);
    return {r, k:r.grant(scope)};
  }
  const first = await connect(100);
  const db = new DatabaseSync(join(dir, readdirSync(dir)[0], 'context.db'));
  t.after(() => {
    r.close();
    db.close();
    rmSync(dir, {recursive:true, force:true});
  });
  return {...first, db, connect};
}

function snapshot(db) {
  const rows = table => db.prepare(`SELECT * FROM ${table} ORDER BY 1,2`).all();
  return Object.fromEntries(['state_b','sources','chunks','codes_b','refs_b',
    'commands_b','capture_streams','capture_parts','meta'].map(name => [name,rows(name)]));
}

test('all open, then mixed: skip each open or binary stream once; never index a prefix', async t => {
  const f = await fixture(t, 'coverage');
  let {r,k} = f;
  const a = Buffer.from('shoal S9'), b = Buffer.from('shoal B8');
  r.plan(k,[0]);
  r.attach(k,0,5);
  for (const [id, data] of [['a',a],['b',b]]) {
    r.open(k,id);
    r.append(k,id,0,data);
  }
  const receipt = r.closeWorkload(k);
  r.rebuild(k);
  assert.deepEqual(r.receipt(k), {...receipt,index:'ready'});
  for (const query of ['S9','shoal']) {
    const page = r.search(k,query);
    t.diagnostic(JSON.stringify({query,page}));
    assert.equal(page.generation,1);
    assert.equal(page.status,'text_only');
    assert.equal(page.skipped,2);
    assert.equal(page.exhaustive,false);
    assert.equal(page.limited,false);
    assert.deepEqual(page.hits,[]);
  }
  for (const table of ['sources','chunks','refs_b','codes_b']) {
    assert.equal(f.db.prepare(`SELECT count(*) n FROM ${table}`).get().n,0);
  }
  ({r,k} = await f.connect());
  r.append(k,'a',0,a);
  assert.throws(() => r.append(k,'a',0,b), /Conflicting part/);
  assert.throws(() => r.seal(k,'a',a.length,hash(b)), /does not match/);
  assert.equal(r.search(k,'S9').generation,1);
  r.seal(k,'a',a.length,hash(a));
  assert.throws(() => r.search(k,'S9'), /index_pending/);
  r.ingest(k,'binary',Buffer.from([0,0xff]));
  r.rebuild(k);
  const hit = r.search(k,'S9');
  t.diagnostic(JSON.stringify(hit));
  assert.equal(hit.generation,2);
  assert.equal(hit.skipped,2);
  assert.equal(hit.exhaustive,false);
  assert.deepEqual(hit.hits.map(h => [h.stream,h.start,h.end,h.sha256]), [['a',6,8,hash(a)]]);
  assert.deepEqual(r.search(k,'shoal').hits.map(h => h.stream), ['a']);
  assert.deepEqual(r.search(k,'B8').hits,[]);
  const stale = r.prepare(k,hit.hits[0]);
  r.rebuild(k);
  assert.throws(() => r.deliver(k,stale), /unavailable/);
  ({r,k} = await f.connect());
  assert.deepEqual(r.search(k,'S9'), {...hit,generation:3});
  assert.deepEqual(r.info(k,'b'), {length:b.length, sealed:false, sha256:null});
  assert.deepEqual(Buffer.from(r.read(k,'b',0,b.length).data), b);
  r.append(k,'b',b.length,Buffer.from(' C7'));
  assert.equal(r.receipt(k).index,'pending');
  r.rebuild(k);
  assert.equal(r.search(k,'C7').hits.length,0);
  const full = Buffer.concat([b,Buffer.from(' C7')]);
  r.seal(k,'b',full.length,hash(full));
  assert.equal(r.receipt(k).index,'pending');
  r.rebuild(k);
  r.seal(k,'b',full.length,hash(full));
  const end = r.search(k,'C7');
  assert.equal(end.generation,5);
  assert.equal(end.skipped,1);
  assert.equal(end.hits[0].sha256,hash(full));
  assert.deepEqual(Buffer.from(r.read(k,'b',0,full.length).data),full);
  assert.deepEqual(r.receipt(k), {...receipt,index:'ready'});
});

test('abort after replacement writes and generation update: ready and pending rollback', async t => {
  const f = await fixture(t,'atomic');
  const {db} = f;
  let {r,k} = f;
  r.ingest(k,'sealed',Buffer.from('seabed D4'));
  r.open(k,'other');
  r.append(k,'other',0,Buffer.from('wave E5'));
  r.rebuild(k);
  const page = r.search(k,'D4'), words = r.search(k,'seabed');
  const key = r.prepare(k,page.hits[0]);
  const before = snapshot(db);
  db.exec(`CREATE TRIGGER fail_publication AFTER UPDATE OF generation ON state_b
    WHEN NEW.generation=2 AND NEW.state='ready'
      AND EXISTS(SELECT 1 FROM codes_b WHERE token='D4')
      AND EXISTS(SELECT 1 FROM refs_b WHERE stream='sealed')
    BEGIN SELECT RAISE(ABORT,'abort after generation write'); END`);
  assert.throws(() => r.rebuild(k), /abort after generation write/);
  assert.deepEqual(snapshot(db),before);
  assert.deepEqual(r.search(k,'D4'),page);
  assert.deepEqual(r.search(k,'seabed'),words);
  assert.equal(Buffer.from(r.deliver(k,key)).toString(),'D4');
  ({r,k} = await f.connect());
  assert.deepEqual(r.search(k,'D4'),page);
  r.seal(k,'other',7,hash('wave E5'));
  const pending = snapshot(db);
  assert.throws(() => r.rebuild(k), /abort after generation write/);
  assert.deepEqual(snapshot(db),pending);
  ({r,k} = await f.connect());
  assert.throws(() => r.search(k,'E5'), /index_pending/);
  assert.equal(Buffer.from(r.read(k,'other',0,7).data).toString(),'wave E5');
  db.exec('DROP TRIGGER fail_publication');
  r.rebuild(k);
  const after = r.search(k,'E5');
  assert.equal(after.generation,2);
  assert.equal(after.exhaustive,true);
  assert.equal(after.hits[0].stream,'other');
  t.diagnostic(JSON.stringify({before:before.state_b, pending:pending.state_b, recovered:after}));
});

test('planned command can resume after partial publication without replacing its acknowledged prefix', async t => {
  const {r,k} = await fixture(t,'planned');
  r.plan(k,[0]);
  r.open(k,'cmd:0:stdout');
  r.append(k,'cmd:0:stdout',0,Buffer.from('abc'));
  r.ingest(k,'cmd:0:stderr',Buffer.from('notice N1'));
  r.rebuild(k);
  const page = r.search(k,'N1');
  const ticket = r.prepare(k,page.hits[0]);
  assert.throws(() => r.record(k,0,0,Buffer.from('abcdef'),Buffer.from('different')), /conflicting capture/);
  assert.deepEqual(r.search(k,'N1'),page);
  assert.equal(Buffer.from(r.deliver(k,ticket)).toString(),'N1');
  assert.deepEqual(r.receipt(k).commands,[]);
  assert.deepEqual(r.info(k,'cmd:0:stdout'),{length:3,sealed:false,sha256:null});
  r.record(k,0,0,Buffer.from('abcdef'),Buffer.from('notice N1'));
  assert.equal(r.receipt(k).index,'pending');
  assert.equal(r.closeWorkload(k).workload,'passed');
  assert.equal(Buffer.from(r.read(k,'cmd:0:stdout',0,6).data).toString(),'abcdef');
  r.rebuild(k);
  assert.equal(r.search(k,'N1').generation,2);
  assert.equal(r.search(k,'N1').skipped,0);
});
