import assert from 'node:assert/strict';
import { join } from 'node:path';
import { Worker, json } from './worker.mjs';
import { cold, id, key, observe, validate } from './observe.mjs';
import { checkPublished, sweep } from './check.mjs';
import { b64, cases, command, out, prepare, sealed } from './fixtures.mjs';

// Each unique schedule gets an unmodified baseline and a non-stopping preload.
export const schedules = [...new Map(cases.map(s => [JSON.stringify([s.setup, s.request]), s])).values()];

async function uninterrupted(spec, cwd, instrument) {
  const w = new Worker(cwd, instrument ? { id: 'inflight', kind: 'observe' } : undefined);
  const record = {};
  try {
    await prepare(w, spec.setup);
    if (spec.request) {
      record.before = observe(cwd, spec.labels);
      record.reply = await w.ask(spec.request);
    }
    await w.finish();
  } finally { record.worker = await w.collect(); }
  record.after = observe(cwd, spec.labels);
  return record;
}

export async function matched(spec, folder, evidence) {
  const plain = evidence.plain = await uninterrupted(spec, folder('plain'), false);
  const watched = evidence.watched = await uninterrupted(spec, folder('watched'), true);
  assert.deepEqual(watched.worker.stdout, plain.worker.stdout, 'preload changed replies');
  assert.deepEqual(watched.before, plain.before, 'preload changed setup');
  assert.deepEqual(watched.after, plain.after, 'preload changed state');
  const { after, reply } = plain;
  validate(after, spec.labels);
  assert.equal(after.marker.kind, 'absent');
  assert.equal(after.wire.kind, 'snapshot');
  if (!spec.request) {
    assert.deepEqual(after.wire.body, { tick: 0, rows: {} });
    return;
  }
  const q = spec.request;
  assert.equal(after.wire.body.tick, q.at);
  if (spec.labels.length === 3) {
    sweep(after, 2);
    for (const label of ['A', 'B']) assert.equal(after.wire.body.rows[key(label)], null);
    checkPublished(after, 'C');
    if (q.op === 'hello' || q.handle === 'wrong') {
      assert.deepEqual(after.runs.C, plain.before.runs.C);
      if (q.op === 'hello') assert.equal(reply.ok.contract, 'reef-context/evidence/1');
      else assert.deepEqual(reply, { v: 1, id: q.id, error: 'denied' });
    } else {
      assert.deepEqual(reply.ok, { generation: 2 });
      assert.equal(after.runs.C.state.generation, 2);
    }
    return;
  }
  assert.ok(reply.ok);
  if (q.op === 'retire') {
    sweep(after, 1);
    assert.equal(after.wire.body.rows[key('A')], null);
    return;
  }
  checkPublished(after, 'A');
  const run = after.runs.A;
  switch (q.op) {
    case 'begin': assert.ok(run.plan); break;
    case 'put': assert.equal(run.parts.length, q.start === 0 ? 1 : 2); break;
    case 'seal': assert.equal(run.streams[0].sha256, q.sha256); break;
    case 'outcome': assert.deepEqual(after.wire.body.rows[key('A')].cancelled, [0]); break;
    case 'rebuild': assert.deepEqual(reply.ok, { generation: 2 }); break;
    case 'release': assert.equal(reply.ok.bytes, b64(out.slice(6))); break;
    default: assert.fail('unexpected control');
  }
}

export async function northSouth(cwd, evidence) {
  const labels = ['north', 'south'];
  const setup = labels.flatMap(run => [...sealed(run), command('rebuild', run)]);
  const worker = new Worker(cwd, { kind: 'abort', id: 'abortNorth', nativeId: id('north') });
  try {
    await prepare(worker, setup);
    evidence.before = observe(cwd, labels);
    worker.send({ ...command('rebuild', 'north'), id: 'abortNorth' });
    await worker.waitFor(() => worker.pending.includes('\n'));
  } finally { evidence.worker = await worker.collect(); }
  evidence.after = observe(cwd, labels);
  evidence.attempts = ['south', 'north'].map(run => cold(cwd, labels, {
    ...command('attach', run, { until: 30 }), id: `attach-${run}`,
  }));
  const fault = evidence.fault = json(join(cwd, 'abort.json'));
  const { before, after, attempts } = evidence;
  validate(before, labels);
  validate(after, labels);
  assert.equal(fault.pid, evidence.worker.pid);
  assert.equal(fault.id, id('north'));
  assert.equal(fault.transaction, true);
  assert.match(fault.message, /UNIQUE constraint failed: codes_b/);
  assert.ok(evidence.worker.stderr.includes(fault.message));
  assert.equal(evidence.worker.exit, 1);
  assert.equal(evidence.worker.tail, '');
  assert.deepEqual(evidence.worker.kills, []);
  assert.deepEqual(after.runs, before.runs);
  assert.deepEqual(after.wire, before.wire);
  assert.equal(before.marker.kind, 'absent');
  assert.equal(after.marker.kind, 'pending');
  for (const attempt of attempts) {
    assert.equal(attempt.reason, 'inconsistent');
    assert.deepEqual(attempt.view, after);
  }
}

// Only after an acknowledged exchange in a separate healthy fixture.
export async function authority(folder, evidence) {
  const spec = cases.find(c => c.name === 'release-after');
  const first = new Worker(folder);
  try {
    await prepare(first, spec.setup);
    await first.finish();
  } finally { evidence.issued = await first.collect(); }
  const next = new Worker(folder);
  try {
    const ask = (id, op, fields) => next.ask({ id, ...command(op, 'A', fields) });
    assert.equal((await ask('stale', 'release', { ticket: 'previewA' })).error, 'denied');
    assert.deepEqual((await ask('grant', 'attach', { until: 20 })).ok, {});
    assert.equal((await ask('old', 'release', { ticket: 'previewA' })).error, 'preview');
    const { ref } = spec.setup.at(-1);
    assert.equal((await ask('fresh', 'preview', { ref })).ok.ticket, 'fresh');
    assert.equal((await ask('redeem', 'release', { ticket: 'fresh' })).ok.bytes, b64('Q915'));
    assert.equal((await ask('twice', 'release', { ticket: 'fresh' })).error, 'preview');
    await next.finish();
  } finally { evidence.reopened = await next.collect(); }
}
