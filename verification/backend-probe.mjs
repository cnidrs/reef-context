import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { Run } from '../typescript/dist/engine.mjs';

const sha = b => createHash('sha256').update(b).digest('hex');
const entry = fileURLToPath(new URL('../adapters/typescript/main.ts', import.meta.url));
const cwd = mkdtempSync(join(tmpdir(), 'rc-probe-'));
const root = join(cwd, 'reef-v1');
const scope = { principal: 'lake', project: 'drift', run: 'indigo', visit: 'deck', revision: 'beta-9' };
const mapped = { ...scope, visit: 'deck.beta-9', revision: 1 };
const plan = [
  { name: 'stage', required: true, pipes: ['err', 'out'] },
  { name: 'extra', required: false, pipes: [] },
];
const stream = 'pipe:00:1:out';
const marker = 'VX782';
const prefix = Buffer.from('mist ');
const suffix = Buffer.from(`${marker} ` + 'øR2 '.repeat(19) + 'end');
const data = Buffer.concat([prefix, suffix]);
const binary = Buffer.from([255, 0, 200, 155]);
const pin = sha(readFileSync(new URL('../typescript/dist/engine.mjs', import.meta.url)));
assert.equal(pin, JSON.parse(readFileSync(new URL('./publication/pin.json', import.meta.url))).engine);
let sequence = 0;
const evidence = { pin, checks: [] };
const child = () => spawn(process.execPath, [entry], {
  cwd, timeout: 12000, killSignal: 'SIGKILL', stdio: ['pipe', 'pipe', 'pipe'],
});
async function session(handle, kill, work) {
  const proc = child();
  const closed = once(proc, 'close');
  const lines = createInterface({ input: proc.stdout })[Symbol.asyncIterator]();
  proc.stderr.on('data', b => process.stderr.write(b));
  async function send(op, fields = {}, error) {
    const id = 'probe' + ++sequence;
    proc.stdin.write(JSON.stringify({ v: 1, id, at: sequence, scope, handle, op, ...fields }) + '\n');
    const line = await lines.next();
    assert.equal(line.done, false, `early EOF during ${op}`);
    const reply = JSON.parse(line.value);
    assert.equal(reply.id, id);
    assert.equal(reply.v, 1);
    assert.equal(reply.error, error, op);
    if (!error) assert.ok(Object.hasOwn(reply, 'ok'), op);
    else evidence.checks.push({ op, rejected: error });
    return reply.ok;
  }
  try {
    await work(send);
    if (kill) assert.equal(proc.kill('SIGKILL'), true);
    else proc.stdin.end();
    const [code, signal] = await closed;
    if (kill) assert.ok(signal === 'SIGKILL' || (code !== null && code !== 0));
    else assert.deepEqual([code, signal], [0, null]);
    evidence.checks.push({ stop: kill ? 'forced' : 'clean', code, signal });
  } finally {
    if (proc.exitCode === null && !proc.signalCode) proc.kill('SIGKILL');
  }
}
const out = { slot: 0, pipe: 'out' };
const first = { ...out, start: 0, bytes: prefix.toString('base64') };
const until = 500;
const query = { mode: 'code', query: marker, take: 4 };
await session('alpha', true, async send => {
  await send('begin', { plan, until, expires: 600 });
  await send('outcome', { slot: 0, value: 0 });
  await send('outcome', { slot: 1, value: 'cancelled' });
  await send('outcome', { slot: 1, value: 'unknown' }, 'conflict');
  await send('close');
  await send('put', { ...first, bytes: 'YQ' }, 'invalid');
  await send('put', first);
});

// Inspect the prefix and commands through Run with no adapter code loaded here.
const interrupted = await Run.connect(root, mapped, () => sequence);
try {
  const pass = interrupted.grant(mapped);
  const raw = interrupted.read(pass, stream, 0, prefix.length);
  assert.equal(raw.sealed, false);
  assert.deepEqual(Buffer.from(raw.data), prefix);
  const receipt = interrupted.receipt(pass);
  assert.deepEqual(receipt.commands.map(c => [c.slot, c.exit, c.required]), [[0, 0, 1], [1, null, 0]]);
  assert.equal(receipt.plan.closed, true);
  evidence.nativeAfterKill = { prefixSHA256: sha(raw.data), sealed: raw.sealed, receipt };
} finally {
  interrupted.close();
}

let ref, stale;
await session('bravo', false, async send => {
  await send('receipt', { handle: 'alpha' }, 'denied');
  await send('attach', { until });
  await send('put', first);
  assert.deepEqual(await send('rebuild'), { generation: 1 });
  const partial = await send('search', query);
  assert.deepEqual(partial, {
    status: 'partial', limited: false, generation: 1, hits: [],
    skipped: [{ slot: 0, pipe: 'err', reason: 'absent' }, { ...out, reason: 'open' }],
  });
  evidence.firstPublication = partial;
  await send('put', first);
  await send('put', { ...first, bytes: prefix.subarray(0, 2).toString('base64') }, 'conflict');
  const receipt = await send('receipt');
  assert.deepEqual(receipt.values, [0, 'cancelled']);
  assert.equal(receipt.workload, 'passed');
  assert.equal(receipt.generation, 1);
  assert.equal(receipt.index, 'ready');
  assert.deepEqual(receipt.sources[1], { ...out, state: 'open', length: prefix.length, sha256: sha(prefix) });
  const claim = { ...out, length: data.length, sha256: sha(data) };
  await send('seal', claim, 'integrity');
  assert.equal((await send('receipt')).index, 'ready');
  await send('put', { ...out, start: prefix.length, bytes: suffix.toString('base64') });
  const pending = await send('receipt');
  assert.deepEqual([pending.index, pending.generation], ['pending', 1]);
  await send('seal', { ...claim, sha256: sha(prefix) }, 'integrity');
  await send('seal', claim);
  await send('put', first, 'sealed');
  assert.equal((await send('search', query)).status, 'pending');
  assert.deepEqual(await send('rebuild'), { generation: 2 });
  const found = await send('search', query);
  ref = { scope, ...out, start: prefix.length, end: prefix.length + marker.length, sha256: sha(data) };
  assert.deepEqual(found.hits, [ref]);
  assert.deepEqual(found.skipped, [{ slot: 0, pipe: 'err', reason: 'absent' }]);
  const other = await send('search', { ...query, query: 'R2', take: 19 });
  assert.deepEqual(other.hits.map(h => h.start), Array.from({ length: 19 }, (_, i) => 13 + 5 * i));
  stale = await send('preview', { ref });
});

const reopened = await Run.connect(root, mapped, () => sequence);
try {
  const pass = reopened.grant(mapped);
  const result = reopened.search(pass, marker);
  assert.equal(result.generation, 2);
  assert.equal(result.hits.length, 1);
  const [hit] = result.hits;
  assert.equal(hit.sha256, sha(data));
  assert.equal(hit.stream, stream);
  const original = reopened.deliver(pass, reopened.prepare(pass, hit));
  assert.deepEqual(Buffer.from(original), Buffer.from(marker));
  evidence.nativeAfterEOF = { mode: result.mode, generation: result.generation, hit, deliveredSHA256: sha(original) };
} finally {
  reopened.close();
}
await session('charlie', false, async send => {
  await send('attach', { until });
  await send('release', stale, 'preview');
  await send('preview', { ref: { ...ref, sha256: sha(binary) } }, 'reference');
  const ticket = await send('preview', { ref });
  assert.equal((await send('release', ticket)).bytes, Buffer.from(marker).toString('base64'));
  await send('release', ticket, 'preview');
  const err = { slot: 0, pipe: 'err' };
  await send('put', { ...err, start: 0, bytes: binary.toString('base64') });
  await send('seal', { ...err, length: binary.length, sha256: sha(binary) });
  assert.equal((await send('read', { ...err, start: 1, end: 3 })).bytes, binary.subarray(1, 3).toString('base64'));
  await send('read', { ...err, start: 1, end: 5 }, 'bounds');
  assert.deepEqual(await send('rebuild'), { generation: 3 });
  const miss = await send('search', { mode: 'literal', query: 'absent word', take: 2 });
  assert.equal(miss.status, 'partial');
  assert.deepEqual(miss.skipped, [{ ...err, reason: 'format' }]);
  assert.deepEqual(miss.hits, []);
});

// Simulate an interrupted cross-store update in this disposable directory only.
writeFileSync(join(root, 'wire.next'), 'pending', { flag: 'wx' });
const broken = child();
const stopped = once(broken, 'close');
let output = '', diagnostic = '';
broken.stdout.on('data', b => { output += b; });
broken.stderr.on('data', b => { diagnostic += b; });
broken.stdin.end('{"v":1,"id":"blocked","at":99,"op":"hello"}\n');
const [code] = await stopped;
assert.equal(code, 1);
assert.equal(output, '');
assert.match(diagnostic, /inconsistent adapter or engine state/);
console.log(JSON.stringify({ ok: true, requests: sequence, ...evidence, interruptedMarkerExit: code }, null, 2));
