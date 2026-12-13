import assert from 'node:assert/strict';
import { isDeepStrictEqual } from 'node:util';
import { Worker } from './worker.mjs';
import { key, observe, sha, validate } from './observe.mjs';
import { checkPublished } from './check.mjs';
import { begin, command, outcome, plan, prepare, put, seal } from './fixtures.mjs';

const reversed = { pipes: ['err', 'out'] };
export const pairs = [
  ['names', {}, { name: 'inspect' }, 'plan.name'],
  ['absent', { pipes: [] }, { pipes: ['out'] }, 'plan.pipes'],
  ['order', {}, reversed, 'plan.pipes'],
  ['outcomes', { value: 'cancelled' }, { value: 'unknown' }, 'cancelled'],
  ['clock', { tick: 1 }, { tick: 9 }, 'tick'],
  ['materialized', { capture: true }, { capture: true, ...reversed }, 'plan.pipes'],
];

export function compareReceipt(view, receipt) {
  validate(view, ['A']);
  checkPublished(view, 'A');
  const run = view.runs.A;
  const row = view.wire.body.rows[key('A')];
  assert.equal(view.marker.kind, 'absent');
  assert.equal(receipt.closed, run.plan.closed, 'closure');
  assert.equal(receipt.index, run.state.state, 'index');
  assert.equal(receipt.generation, run.state.generation, 'generation');
  assert.deepEqual(receipt.plan, row.plan, 'wire plan');
  assert.deepEqual(receipt.sources.map(s => s.pipe), row.plan[0].pipes, 'pipe order');
  assert.deepEqual(receipt.values, row.plan.map((_, slot) => {
    const commandRow = run.commands.find(c => c.slot === slot);
    if (!commandRow) return null;
    return commandRow.exit ?? (row.cancelled.includes(slot) ? 'cancelled' : 'unknown');
  }), 'cancellation');
  for (const stream of run.streams) {
    const [, slot, ordinal, pipe] = stream.id.split(':');
    const source = receipt.sources[Number(ordinal)];
    assert.equal(source.slot, Number(slot));
    assert.equal(source.pipe, pipe, 'materialized ordinal');
    assert.equal(source.length, stream.size);
    const bytes = Buffer.from(run.parts.filter(p => p.id === stream.id).map(p => p.hex).join(''), 'hex');
    assert.equal(source.sha256, sha(bytes));
    assert.equal(source.state, stream.sha256 === null ? 'open' : 'sealed');
  }
}

async function member(cwd, variant, evidence) {
  const { tick, value, capture, ...changes } = variant;
  const slots = [{ ...plan[0], ...changes }];
  const frames = [begin('A', 40, slots)];
  if (capture) frames.push(put('A'), seal('A'), put('A', 'other', 'err'), command('rebuild'));
  if (value) frames.push(outcome(value));
  frames.push(command('close'));
  const worker = new Worker(cwd);
  try {
    await prepare(worker, frames);
    evidence.receipt = (await worker.ask({ id: 'readback', ...command('receipt') })).ok;
    evidence.prior = observe(cwd, ['A']);
    if (tick) {
      await prepareHello(worker, tick);
      evidence.moved = observe(cwd, ['A']);
      assert.equal(evidence.moved.wire.body.tick, tick, 'global clock');
      assert.deepEqual(evidence.moved.runs, evidence.prior.runs);
      evidence.probe = await worker.ask({ id: 'probe', ...command('hello', undefined, { at: 2 }) });
    }
    await worker.finish();
  } finally { evidence.worker = await worker.collect(); }
  evidence.after = observe(cwd, ['A']);
  compareReceipt(evidence.prior, evidence.receipt);
  compareReceipt(evidence.after, evidence.receipt);
  assert.deepEqual(evidence.prior.runs, evidence.after.runs);
  assert.deepEqual(evidence.receipt.plan, slots);
  assert.deepEqual(evidence.receipt.values, [value ?? null]);
  assert.equal(evidence.receipt.closed, true);
  if (!capture) {
    assert.deepEqual(evidence.after.runs.A.streams, []);
    assert.equal(evidence.receipt.evidence, slots[0].pipes.length ? 'missing' : 'none');
  }
  if (value) assert.deepEqual(evidence.after.runs.A.commands, [{ slot: 0, exit: null, required: 1 }]);
}

async function prepareHello(worker, at) {
  const response = await worker.ask({ id: 'move', ...command('hello', undefined, { at }) });
  assert.equal(response.ok.contract, 'reef-context/evidence/1');
}

export async function pair(definition, folder, evidence) {
  const [name, left, right, field] = definition;
  const a = evidence.left = {};
  const b = evidence.right = {};
  await member(folder('left'), left, a);
  await member(folder('right'), right, b);
  evidence.field = field;
  evidence.nativeEqual = isDeepStrictEqual(a.after.runs, b.after.runs);
  assert.equal(evidence.nativeEqual, name !== 'materialized', 'native distinguishability');
  const x = structuredClone(a.after.wire.body);
  const y = b.after.wire.body;
  assert.notDeepEqual(x, y, 'wire must distinguish pair');
  const first = x.rows[key('A')], second = y.rows[key('A')];
  switch (field) {
    case 'plan.name': first.plan[0].name = second.plan[0].name; break;
    case 'plan.pipes':
      first.plan[0].pipes = second.plan[0].pipes;
      if (name === 'materialized') {
        assert.deepEqual(a.after.runs.A.streams.map(s => s.id), ['pipe:00:0:out', 'pipe:00:1:err']);
        assert.deepEqual(b.after.runs.A.streams.map(s => s.id), ['pipe:00:0:err', 'pipe:00:1:out']);
        first.parts = second.parts;
      }
      break;
    case 'cancelled':
      assert.deepEqual(first.cancelled, [0]);
      assert.deepEqual(second.cancelled, []);
      first.cancelled = second.cancelled;
      break;
    case 'tick':
      assert.deepEqual(a.prior, b.prior);
      assert.equal(a.probe.ok.contract, 'reef-context/evidence/1');
      assert.equal(b.probe.error, 'clock');
      assert.deepEqual([x.tick, y.tick], [2, 9], 'global clock');
      x.tick = y.tick;
      break;
    default: assert.fail('unknown pair');
  }
  assert.deepEqual(x, y, 'unexplained wire difference');
}
