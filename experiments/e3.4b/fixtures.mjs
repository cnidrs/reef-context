import assert from 'node:assert/strict';
import { id, scope, sha } from './observe.mjs';

export const out = 'ocean Q915';
export const err = 'tidal R812';
export const stream = 'pipe:00:0:out';
export const plan = [{ name: 'measure', required: true, pipes: ['out', 'err'] }];
export const b64 = data => Buffer.from(data).toString('base64');
export const ref = { scope: scope('A'), slot: 0, pipe: 'out', start: 6, end: 10, sha256: sha(out) };
export const labels3 = ['A', 'B', 'C'];

export function command(op, run = 'A', fields = {}) {
  const identity = op === 'hello' ? {} : { scope: scope(run), handle: `h-${run}` };
  return { v: 1, op, at: 1, ...identity, ...fields };
}
export const begin = (run, expires = 40, slots = plan) =>
  command('begin', run, { plan: slots, until: expires, expires });
export const put = (run, data = out, pipe = 'out') =>
  command('put', run, { slot: 0, pipe, start: 0, bytes: b64(data) });
export const seal = (run, data = out) =>
  command('seal', run, { slot: 0, pipe: 'out', length: data.length, sha256: sha(data) });
export const outcome = value => command('outcome', 'A', { slot: 0, value });
export const sealed = run => [begin(run), put(run), seal(run)];
const build = command('rebuild');
const mixed = [...sealed('A'), build, put('A', err, 'err')];
const release = [...sealed('A'), build, { ...command('preview', 'A', { ref }), id: 'previewA' }];
const retire = [...sealed('A'), outcome(0), build];
export const three = [begin('A', 10), put('A', 'north A1'), begin('B', 10), put('B', 'west B2'),
  ...sealed('C'), command('rebuild', 'C')];
export const targets = {
  rebuild: command('rebuild', 'C', { at: 10 }),
  hello: command('hello', undefined, { at: 10 }),
  denied: command('rebuild', 'C', { at: 10, handle: 'wrong' }),
};

function fixture(name, setup, q, boundary) {
  const [kind, run] = boundary.split(':');
  const selection = { id: 'inflight', kind };
  if (run) selection.nativeId = id(run);
  return { name, setup, request: q && { ...q, id: selection.id }, selection,
    labels: name === 'init-dir' ? [] : setup === three ? labels3 : ['A'] };
}

export const cases = [
  fixture('init-dir', [], null, 'mkdir'),
  fixture('begin-state', [command('hello')], begin('A'), 'create-after:A'),
  fixture('first-open', [begin('A')], put('A'), 'open-after:A'),
  fixture('empty-open', [begin('A')], seal('A', ''), 'open-after:A'),
  fixture('cancel-row', [begin('A')], outcome('cancelled'), 'attach-after:A'),
  fixture('appended', [begin('A'), put('A')],
    { ...put('A', ' second'), start: out.length }, 'append-after:A'),
  fixture('rebuild-before', mixed, build, 'rebuild-before:A'),
  fixture('rebuild-after', mixed, build, 'rebuild-after:A'),
  fixture('flushed', mixed, build, 'flushed'),
  fixture('renamed', mixed, build, 'renamed'),
  ...['before', 'after'].map(side => fixture(`release-${side}`, release,
    command('release', 'A', { ticket: 'previewA' }), `ticket-${side}`)),
  ...['before', 'after'].map(side => fixture(`retire-${side}`, retire,
    command('retire'), `retire-${side}:A`)),
  fixture('sweep-A', three, targets.rebuild, 'retire-after:A'),
  fixture('sweep-B', three, targets.rebuild, 'retire-after:B'),
  fixture('sweep-pre', three, targets.rebuild, 'rebuild-before:C'),
  fixture('sweep-post', three, targets.rebuild, 'rebuild-after:C'),
  fixture('hello-A', three, targets.hello, 'retire-after:A'),
  fixture('reject-A', three, targets.denied, 'retire-after:A'),
];

export async function prepare(worker, frames) {
  const generations = {};
  for (const [i, frame] of frames.entries()) {
    const q = { id: `setup${i}`, ...frame };
    const reply = await worker.ask(q);
    assert.ok(reply.ok, `setup failed ${q.id} ${q.op}: ${reply.error}`);
    switch (q.op) {
      case 'rebuild': {
        const run = q.scope.run;
        generations[run] = (generations[run] ?? 0) + 1;
        assert.deepEqual(reply.ok, { generation: generations[run] });
        break;
      }
      case 'preview': assert.deepEqual(reply.ok, { ticket: q.id }); break;
      case 'hello': assert.equal(reply.ok.contract, 'reef-context/evidence/1'); break;
      default: assert.deepEqual(reply.ok, {});
    }
  }
}
