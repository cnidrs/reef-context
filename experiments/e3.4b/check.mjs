import assert from 'node:assert/strict';
import { id, key, sha, validate } from './observe.mjs';
import { err, out, ref, stream } from './fixtures.mjs';

export function checkBarrier(spec, held, pid) {
  assert.ok(held, 'missing barrier');
  assert.equal(held.pid, pid, 'worker identity');
  assert.deepEqual(held.request, spec.request, 'request identity');
  const edge = held.events.at(-1);
  const { kind, nativeId } = spec.selection;
  assert.equal(edge.kind, kind, 'edge identity');
  assert.equal(edge.nativeId, nativeId, 'barrier scope');
  if (!spec.request) {
    assert.deepEqual(edge, { kind: 'mkdir', directory: 'reef-v1' });
    return;
  }
  assert.deepEqual(held.events[0], { kind: 'pending', bytes: 7, flush: true });
  const files = held.events.filter(e => ['pending', 'flushed', 'renamed'].includes(e.kind));
  const expected = ['pending'];
  if (['flushed', 'renamed'].includes(kind)) expected.push('flushed');
  if (kind === 'renamed') expected.push('renamed');
  assert.deepEqual(files.map(e => e.kind), expected, 'snapshot event order');
  const commits = held.events.filter(e => e.sql);
  for (const event of commits) {
    assert.equal(event.row.id, event.nativeId, 'writer identity');
    assert.equal(event.transaction, event.kind.endsWith('-before'), 'transaction phase');
    assert.equal(event.sql, event.action === 'append' ? 'RELEASE capture_op' : 'COMMIT');
    if (event.action === 'rebuild') {
      assert.equal(event.row.generation, 2);
      assert.equal(event.row.state, 'ready');
      assert.equal(event.row.skipped, spec.labels.length === 1 ? 1 : 0);
      assert.deepEqual(event.tokens, [{ token: 'Q915' }]);
    }
    if (event.action === 'retire') assert.equal(event.row.retired, 1);
  }
  const sequence = [];
  const transaction = (action, label) => {
    sequence.push([`${action}-before`, id(label)], [`${action}-after`, id(label)]);
  };
  if (spec.labels.length === 3) {
    transaction('retire', 'A');
    if (nativeId !== id('A')) transaction('retire', 'B');
    if (nativeId === id('C')) transaction('rebuild', 'C');
  } else if (spec.request.op === 'rebuild') {
    transaction('rebuild', 'A');
  } else if (nativeId) {
    transaction(kind.split('-')[0], 'A');
  }
  if (nativeId && kind.endsWith('-before')) sequence.pop();
  assert.deepEqual(commits.map(e => [e.kind, e.nativeId]), sequence, 'transaction order');
  if (kind.startsWith('ticket-')) {
    assert.equal(edge.key, key('A'));
    assert.equal(edge.ticket, spec.request.ticket);
    assert.deepEqual(edge.ref, ref);
    assert.equal(edge.present, kind === 'ticket-before');
    if (!edge.present) {
      assert.equal(edge.deleted, true);
      assert.equal(held.events.at(-2).present, true);
    }
  }
}

export function checkPublished(view, label) {
  const r = view.runs[label];
  const mapping = view.wire.body.rows[key(label)];
  assert.equal(mapping.generation, r.state.generation, 'generation');
  assert.equal(mapping.expires, r.state.expires, 'expiry');
  assert.deepEqual(r.plan.required, mapping.plan.flatMap((c, i) => c.required ? [i] : []));
  assert.deepEqual(r.plan.optional, mapping.plan.flatMap((c, i) => c.required ? [] : [i]));
  const counts = {};
  for (const part of r.parts) counts[part.id] = (counts[part.id] ?? 0) + 1;
  assert.deepEqual(mapping.parts, counts, 'part counts');
}

function checkPrior(spec, before) {
  const labels = spec.name === 'begin-state' ? [] : spec.labels;
  validate(before, labels);
  assert.equal(before.marker.kind, 'absent');
  if (!spec.request) {
    assert.equal(before.root, false);
    return;
  }
  assert.equal(before.wire.body.tick, 1, 'initial clock');
  assert.deepEqual(Object.keys(before.wire.body.rows), labels.map(key));
  for (const label of labels) {
    checkPublished(before, label);
    const r = before.runs[label];
    const frames = spec.setup.filter(q => q.scope?.run === label);
    assert.equal(r.state.retired, 0);
    assert.equal(r.state.last_tick, 1);
    assert.equal(r.state.expires, frames[0].expires);
    assert.deepEqual(before.wire.body.rows[key(label)].plan, frames[0].plan);
    assert.equal(r.state.generation, frames.filter(q => q.op === 'rebuild').length);
    assert.equal(r.state.state, r.state.generation && frames.at(-1).op !== 'put' ? 'ready' : 'pending');
    assert.deepEqual(r.parts, frames.filter(q => q.op === 'put').map(q => ({
      id: q.pipe === 'out' ? stream : 'pipe:00:1:err', pos: q.start,
      hex: Buffer.from(q.bytes, 'base64').toString('hex').toUpperCase(),
    })));
    assert.deepEqual(r.streams, r.parts.map(p => ({ id: p.id, size: p.hex.length / 2,
      sha256: frames.find(q => q.op === 'seal' && q.pipe === p.id.split(':').at(-1))?.sha256 ?? null })));
    assert.deepEqual(r.commands, frames.filter(q => q.op === 'outcome').map(q =>
      ({ slot: q.slot, exit: q.value, required: 1 })));
    if (r.state.generation) checkCode(r);
  }
}

function checkCode(run) {
  assert.equal(run.sources, 1);
  assert.equal(run.codes.length, 1);
  const code = run.codes[0];
  assert.equal(code.token, 'Q915');
  assert.deepEqual(run.refs.filter(r => r.source === code.source && r.ord === code.ord),
    [{ source: code.source, ord: code.ord, stream, start: 6, end: 10, sha256: sha(out) }]);
}

function publication(run, prior, skipped) {
  assert.deepEqual(run.state, { ...prior.state, generation: 2, state: 'ready', skipped }, 'publication state');
  for (const field of ['parts', 'streams', 'commands', 'plan']) assert.deepEqual(run[field], prior[field]);
  checkCode(run);
}

export function sweep(view, count) {
  const retired = Object.keys(view.runs).filter(k => view.runs[k].state.retired);
  assert.deepEqual(retired, ['A', 'B'].slice(0, count), 'sweep completeness');
  for (const label of retired) {
    const run = view.runs[label];
    assert.equal(run.plan, null);
    for (const field of ['parts', 'streams', 'commands', 'refs', 'codes']) assert.deepEqual(run[field], []);
    assert.equal(run.sources, 0);
  }
}

function changes(spec, before, after) {
  const old = before.runs.A;
  const a = after.runs.A;
  if (spec.labels.length === 3) {
    const count = spec.name.endsWith('-A') ? 1 : 2;
    sweep(after, count);
    if (count === 1) assert.deepEqual(after.runs.B, before.runs.B);
    const c = structuredClone(before.runs.C);
    if (spec.name.startsWith('sweep-p')) c.state.last_tick = 10;
    if (spec.name !== 'sweep-post') assert.deepEqual(after.runs.C, c);
    else publication(after.runs.C, c, 0);
    return;
  }
  switch (spec.name) {
    case 'init-dir': assert.deepEqual(after.names, []); break;
    case 'begin-state':
      assert.deepEqual(a.state, { id: id('A'), retired: 0, expires: 40, generation: 0,
        state: 'pending', skipped: 0, last_tick: 1 });
      assert.deepEqual(a.commands, []);
      break;
    case 'first-open': case 'empty-open':
      assert.deepEqual(a, { ...old, streams: [{ id: stream, size: 0, sha256: null }] });
      break;
    case 'cancel-row': case 'unknown':
      assert.deepEqual(a, { ...old, commands: [{ slot: 0, exit: null, required: 1 }] });
      assert.deepEqual(after.wire.body.rows[key('A')].cancelled, []);
      break;
    case 'appended': {
      const data = Buffer.from(spec.request.bytes, 'base64');
      assert.deepEqual(a, { ...old, streams: [{ id: stream, size: out.length + data.length, sha256: null }],
        parts: [...old.parts, { id: stream, pos: out.length, hex: data.toString('hex').toUpperCase() }] });
      break;
    }
    case 'rebuild-before': case 'release-before': case 'release-after': case 'retire-before':
      assert.deepEqual(a, old);
      break;
    case 'flushed': case 'renamed': case 'rebuild-after':
      publication(a, old, 1);
      assert.equal(a.streams[1].size, err.length);
      break;
    case 'retire-after': sweep(after, 1); break;
    default: assert.fail('unrecognized trial');
  }
}

export function checkViews(spec, raw) {
  const { before, at, after, held, restarts } = raw;
  checkPrior(spec, before);
  assert.equal(after.root, true);
  validate(after, spec.labels, spec.name === 'begin-state');
  assert.deepEqual(at, after, 'outside reader at barrier versus exit');
  for (const start of restarts) assert.deepEqual(start.view, after, 'cold start changed state');
  const kind = spec.name === 'flushed' ? 'snapshot' :
    ['init-dir', 'renamed'].includes(spec.name) ? 'absent' : 'pending';
  assert.equal(after.marker.kind, kind, 'marker');
  if (spec.name !== 'renamed') assert.deepEqual(after.wire, before.wire, 'prior wire snapshot');
  if (spec.request && kind === 'pending') {
    const inMemory = structuredClone(before.wire.body);
    for (const event of held.events.slice(0, -1)) {
      if (event.kind !== 'retire-after') continue;
      const label = spec.labels.find(label => id(label) === event.nativeId);
      inMemory.rows[key(label)] = null;
    }
    if (spec.name.startsWith('sweep-p')) inMemory.tick = 10;
    assert.deepEqual(held.registry, inMemory, 'in-flight registry');
  }
  if (['flushed', 'renamed'].includes(spec.name)) {
    const file = spec.name === 'flushed' ? after.marker : after.wire;
    const expected = structuredClone(before.wire.body);
    expected.rows[key('A')].generation = 2;
    assert.deepEqual(file.body, expected);
    assert.deepEqual(held.registry, expected);
    assert.ok(held.events.some(e => e.kind === 'flushed' && e.flush && e.bytes === file.bytes));
  }
  changes(spec, before, after);
}
