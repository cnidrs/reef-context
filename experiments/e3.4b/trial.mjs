import assert from 'node:assert/strict';
import { Worker } from './worker.mjs';
import { cold, compact, diagnostic, disposition, observe } from './observe.mjs';
import { checkBarrier, checkViews } from './check.mjs';
import { prepare } from './fixtures.mjs';

function complete(tail, q) {
  if (!q) return false;
  for (const frame of tail.split('\n').slice(0, -1)) {
    try {
      const reply = JSON.parse(frame);
      if (reply?.id === q.id && reply.v === 1 && ('ok' in reply || 'error' in reply)) return true;
    } catch (err) {
      if (!(err instanceof SyntaxError)) throw err;
    }
  }
  return false;
}

export function assess(spec, raw) {
  const { worker, before, after, restarts } = raw;
  const failures = [...raw.errors];
  const reply = complete(worker.tail, spec.request);
  let reached = false;
  try {
    checkBarrier(spec, raw.held, worker.pid);
    reached = true;
  } catch (err) { failures.push(diagnostic(err)); }
  const forced = reached && worker.kills.length === 1 && worker.kills[0].reason === 'barrier'
    && worker.kills[0].live && worker.kills[0].sent
    && (worker.signal === 'SIGKILL' || (process.platform === 'win32' && worker.exit === 1));
  if (!forced) failures.push('no verified external kill');
  if (worker.tail.length) failures.push('unexpected stdout');
  if (worker.errors.length) failures.push('worker I/O failure');
  if (reached) {
    try {
      checkViews(spec, raw);
      assert.equal(restarts.length, 2);
      assert.ok(restarts.every(r => r.input === '' && r.pid > 0));
    } catch (err) { failures.push(diagnostic(err)); }
  }
  const startup = disposition(raw, failures.length === 0);
  if (startup === 'inconclusive') failures.push('startup inconclusive');
  const row = {
    case: spec.name, op: spec.request?.op ?? 'init', reached, forced, reply,
    marker: after.marker?.kind ?? 'other', wireTick: after.wire?.body?.tick ?? null,
    before: before ? compact(before, false) : null, after: compact(after, spec.name === 'begin-state'),
    restarts: restarts.map(({ exit, stdoutBytes }) => ({ exit, stdoutBytes })),
    disposition: startup, historicalOutcome: 'unknown', failures: [...new Set(failures)],
  };
  return row;
}

export async function trial(spec, cwd, selection = spec.selection) {
  const read = () => observe(cwd, spec.labels);
  const raw = { spec, selection, errors: [], restarts: [] };
  if (!spec.request) raw.before = read();
  const worker = new Worker(cwd, selection);
  try {
    if (spec.request) {
      await prepare(worker, spec.setup);
      raw.before = read();
      worker.send(spec.request);
    }
    raw.held = await worker.hold() ?? null;
    checkBarrier(spec, raw.held, worker.child.pid);
    raw.at = read();
    assert.equal(worker.pending, '');
    worker.kill('barrier');
  } catch (err) {
    raw.errors.push(diagnostic(err));
  } finally {
    raw.worker = await worker.collect();
  }
  raw.after = read();
  if (raw.after.root) {
    for (let n = 0; n < 2; n++) raw.restarts.push(cold(cwd, spec.labels));
  } else raw.errors.push('no root for same-state restart');
  return { raw, row: assess(spec, raw) };
}
