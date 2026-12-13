import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const adapter = fileURLToPath(new URL('../../adapters/typescript/main.ts', import.meta.url));
const scope = {principal:'local', project:'river', run:'mixed', visit:'deck', revision:'r1'};
const hash = data => createHash('sha256').update(data).digest('hex');
const bytes = data => Buffer.from(data).toString('base64');

test('partial publication after writer loss, peer previews, append, seal and second reopen', async t => {
  mkdirSync('scratch', {recursive:true});
  const cwd = mkdtempSync(join(resolve('scratch'), 'wire-'));
  let child, closed, replies, sequence = 0;
  function start() {
    child = spawn(process.execPath, [adapter], {cwd, stdio:['pipe','pipe','inherit']});
    closed = once(child, 'close');
    replies = createInterface({input:child.stdout})[Symbol.asyncIterator]();
  }
  async function stop(kill = false) {
    if (kill) child.kill('SIGKILL');
    else child.stdin.end();
    const [exit, signal] = await closed;
    child = null;
    assert.equal(kill ? signal : exit, kill ? 'SIGKILL' : 0);
    assert.equal((await replies.next()).done, true);
  }
  t.after(async () => {
    if (child) { child.kill(); await closed; }
    rmSync(cwd, {recursive:true, force:true});
  });
  async function ask(op, fields = {}, error) {
    const id = `w${++sequence}`;
    const q = {v:1, id, op, scope, handle:'main', at:1, ...fields};
    child.stdin.write(JSON.stringify(q) + '\n');
    const r = JSON.parse((await replies.next()).value);
    console.log(JSON.stringify({request:q, reply:r}));
    assert.deepEqual(r, error ? {v:1, id, error} : {v:1, id, ok:r.ok});
    return r.ok;
  }
  const out = {slot:0, pipe:'out'}, err = {slot:0, pipe:'err'};
  const raw = 'freshwater', prefix = 'still writing', suffix = ' K3';
  const put = (src, value, start = 0) => ask('put', {...src, start, bytes:bytes(value)});
  const seal = (src, value) => ask('seal', {...src, length:value.length, sha256:hash(value)});
  const search = () => ask('search', {mode:'literal', query:'water', take:1});
  const ref = {...out, scope, start:5, end:10, sha256:hash(raw)};
  const partial = {generation:1, status:'partial', limited:false, skipped:[{...err, reason:'open'}], hits:[ref]};
  start();
  await ask('begin', {until:40, expires:50, plan:[{name:'check', required:true, pipes:['out','err']}]});
  await put(out, raw);
  await seal(out, raw);
  await put(err, prefix);
  await ask('outcome', {slot:0, value:7});
  await ask('close');
  await stop(true);
  start();
  await ask('attach', {until:40});
  const before = await ask('receipt');
  assert.deepEqual(await ask('rebuild'), {generation:1});
  assert.deepEqual(await search(), partial);
  assert.deepEqual(await ask('receipt'), {...before, generation:1, index:'ready'});
  await stop();
  start();
  await ask('attach', {until:40});
  await ask('attach', {until:35, handle:'peer'});
  assert.deepEqual(await search(), partial);
  for (const [src, data, state] of [[out,raw,'sealed'], [err,prefix,'open']]) {
    assert.deepEqual(await ask('read', {...src, start:0, end:data.length}),
      {state, length:data.length, sha256:hash(data), bytes:bytes(data)});
  }
  const tickets = [];
  for (const handle of ['main','peer']) tickets.push({handle, ...await ask('preview', {ref,handle})});
  assert.deepEqual(await ask('rebuild'), {generation:2});
  for (const item of tickets) await ask('release', item, 'preview');
  await put(err, prefix);
  await seal(out, raw);
  await ask('seal', {...err, length:prefix.length, sha256:hash('wrong')}, 'integrity');
  assert.deepEqual(await search(), {...partial, generation:2});
  await put(err, suffix, prefix.length);
  const pending = {status:'pending', limited:false, hits:[], skipped:[], generation:2};
  assert.deepEqual(await search(), pending);
  assert.deepEqual(await ask('rebuild'), {generation:3});
  assert.deepEqual(await search(), {...partial, generation:3});
  await seal(err, prefix + suffix);
  assert.deepEqual(await search(), {...pending, generation:3});
  assert.deepEqual(await ask('rebuild'), {generation:4});
  assert.deepEqual(await ask('search', {mode:'code', query:'K3', take:1}), {
    status:'complete', generation:4, limited:false, skipped:[],
    hits:[{...err, scope, start:14, end:16, sha256:hash(prefix + suffix)}],
  });
  await stop();
});

test('all-open wire coverage and fail-closed metadata after a failed replacement', t => {
  mkdirSync('scratch', {recursive:true});
  const cwd = mkdtempSync(join(resolve('scratch'), 'marker-'));
  const root = join(cwd,'reef-v1');
  t.after(() => rmSync(cwd,{recursive:true, force:true}));
  let seq = 0;
  function exchange(requests) {
    const input = requests.map(([op,fields]) => JSON.stringify({
      v:1, id:`a${++seq}`, at:1, scope, handle:'writer', op, ...fields,
    }) + '\n').join('');
    const result = spawnSync(process.execPath,[adapter],{cwd,input,encoding:'utf8',timeout:15000});
    assert.ifError(result.error);
    assert.equal(result.signal,null);
    t.diagnostic(JSON.stringify({input, exit:result.status, stdout:result.stdout, stderr:result.stderr}));
    return result;
  }
  const pipes = ['err','out'];
  const query = {query:'H2',take:2};
  const first = exchange([
    ['begin',{until:20,expires:30,plan:[{name:'sample',required:true,pipes}]}],
    ...pipes.map(pipe => ['put',{slot:0,pipe,start:0,bytes:bytes('H2')}]),
    ['rebuild'], ['search',{...query,mode:'literal'}], ['search',{...query,mode:'code'}],
    ['seal',{slot:0,pipe:'out',length:2,sha256:hash('H2')}], ['rebuild'],
  ]);
  assert.equal(first.status,0,first.stderr);
  const replies = first.stdout.trim().split('\n').map(line => JSON.parse(line).ok);
  const empty = {status:'partial', generation:1, hits:[], limited:false,
    skipped:pipes.map(pipe => ({slot:0,pipe,reason:'open'}))};
  assert.deepEqual(replies,[{},{},{},{generation:1},empty,empty,{},{generation:2}]);
  const wire = () => readFileSync(join(root,'wire.json'),'utf8');
  const saved = wire();
  const db = new DatabaseSync(join(root,readdirSync(root).find(n => /^[0-9a-f]{64}$/.test(n)),'context.db'));
  try {
    const state = () => db.prepare('SELECT generation, state, skipped FROM state_b').get();
    const before = state();
    assert.deepEqual({...before},{generation:2,state:'ready',skipped:1});
    db.exec(`CREATE TRIGGER fail_wire AFTER UPDATE OF generation ON state_b
      WHEN NEW.generation=3 BEGIN SELECT RAISE(ABORT,'wire rollback'); END`);
    const failure = exchange([['attach',{until:20}],['rebuild']]);
    assert.equal(failure.status,1);
    assert.match(failure.stderr,/wire rollback/);
    assert.deepEqual(failure.stdout.trim().split('\n').map(line => JSON.parse(line)),[{v:1,id:'a9',ok:{}}]);
    assert.deepEqual(state(),before);
    assert.equal(wire(),saved);
    assert.equal(readFileSync(join(root,'wire.next'),'utf8'),'pending');
    const restart = exchange([['attach',{until:20}]]);
    assert.equal(restart.status,1);
    assert.equal(restart.stdout,'');
    assert.match(restart.stderr,/inconsistent adapter or engine state/);
    assert.equal(wire(),saved);
    assert.deepEqual(state(),before);
  } finally {
    db.close();
  }
});
