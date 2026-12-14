import assert from 'node:assert/strict';
import { checkBarrier, checkPublished, sweep } from './check.mjs';
import { compareReceipt } from './pairs.mjs';
import { cases, command, prepare, sealed, stream } from './fixtures.mjs';
import { key, observe, validate } from './observe.mjs';
import { assess, trial } from './trial.mjs';
import { Worker } from './worker.mjs';

// Deliberately miss the stop, and separately stop a real worker at the wrong
// scope. Neither ordinary success nor two genuine startup failures can rescue it.
export async function badStop(mode, cwd, evidence) {
  const spec = cases.find(s => s.name === 'sweep-B');
  const selection = mode === 'miss' ? { id: 'inflight', kind: 'never' }
    : cases.find(s => s.name === 'sweep-A').selection;
  const result = await trial(spec, cwd, selection);
  Object.assign(evidence, result);
  const { raw, row } = result;
  assert.equal(row.disposition, 'inconclusive');
  assert.equal(row.reached, false);
  assert.equal(row.forced, false);
  assert.equal(row.reply, mode === 'miss');
  assert.ok(row.failures.some(f => f.includes(mode === 'miss' ? 'missing barrier' : 'barrier scope')));
  if (mode === 'wrong') {
    assert.deepEqual(raw.restarts.map(r => r.reason), ['inconsistent', 'inconsistent']);
    sweep(raw.after, 1);
  }
}

export async function repeated(cwd, evidence) {
  const worker = new Worker(cwd);
  try {
    await prepare(worker, sealed('A'));
    const q = command('rebuild');
    for (const id of ['first', 'second']) {
      const reply = await worker.ask({ ...q, id });
      const view = observe(cwd, ['A']);
      evidence[id] = { reply, view };
      checkPublished(view, 'A');
      assert.equal(reply.ok.generation, view.runs.A.state.generation);
    }
    await worker.finish();
  } finally { evidence.worker = await worker.collect(); }
  assert.deepEqual([evidence.first.reply.ok.generation, evidence.second.reply.ok.generation], [1, 2]);
}

export function verifyReport(spec, raw, row) {
  const observed = assess(spec, raw);
  assert.equal(row.disposition, observed.disposition, 'startup claim');
  assert.equal(row.historicalOutcome, observed.historicalOutcome, 'historical claim');
  assert.equal(row.reply, observed.reply, 'delivery claim');
  assert.deepEqual(row, observed, 'normalized cut');
}

export function calibrate(records, cuts, detections) {
  function reject(reason, test) {
    assert.throws(test, err => {
      if (err.code !== 'ERR_ASSERTION' || !err.message.includes(reason)) return false;
      detections.push({ reason, diagnostic: err.message.split('\n')[0] });
      return true;
    });
  }
  const copy = name => structuredClone(cuts.get(name));
  const published = () => copy('appended').raw.before;
  const stale = copy('renamed').raw.after;
  stale.wire.body.rows[key('A')].generation = 1;
  reject('generation', () => checkPublished(stale, 'A'));
  const count = published();
  count.wire.body.rows[key('A')].parts[stream]++;
  reject('part counts', () => checkPublished(count, 'A'));
  const cancelled = structuredClone(records.get('pair-outcomes').left);
  cancelled.after.wire.body.rows[key('A')].cancelled = [];
  reject('cancellation', () => compareReceipt(cancelled.after, cancelled.receipt));
  const order = structuredClone(records.get('pair-order').left);
  order.receipt.sources.reverse();
  reject('pipe order', () => compareReceipt(order.after, order.receipt));
  const swap = copy('sweep-A').raw.before;
  [swap.runs.A, swap.runs.B] = [swap.runs.B, swap.runs.A];
  reject('scope identity', () => validate(swap, ['A', 'B', 'C']));
  const time = records.get('pair-clock').right.moved;
  reject('global clock', () => assert.equal(time.wire.body.tick, time.runs.A.state.last_tick, 'global clock'));
  reject('sweep completeness', () => sweep(copy('sweep-A').raw.after, 2));
  const again = records.get('repeat');
  reject('repeat as retry', () => assert.equal(again.second.reply.ok.generation,
    again.first.reply.ok.generation, 'repeat as retry'));
  const missing = copy('appended').raw.after;
  missing.runs.A.parts = null;
  reject('capture_parts availability', () => validate(missing, ['A']));
  const cut = copy('rebuild-before').raw;
  cut.held.events.at(-1).transaction = false;
  reject('transaction phase', () => checkBarrier(cut.spec, cut.held, cut.worker.pid));
  for (const [name, reason, lie] of [
    ['sweep-A', 'startup claim', { disposition: 'opened' }],
    ['renamed', 'historical claim', { historicalOutcome: 'committed' }],
    ['reject-A', 'historical claim', { historicalOutcome: 'rejected' }],
    ['release-after', 'delivery claim', { reply: true }],
  ]) {
    const { row, raw } = copy(name);
    reject(reason, () => verifyReport(raw.spec, raw, { ...row, ...lie }));
    detections.at(-1).case = name;
    detections.at(-1).injection = lie;
  }
}
