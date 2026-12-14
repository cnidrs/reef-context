import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { clean, restart } from './worker.mjs';

export const sha = value => createHash('sha256').update(value).digest('hex');
export const scope = run => ({ principal: 'fixture', project: 'reef', run, visit: 'visit', revision: 'r1' });
export const key = run => JSON.stringify(Object.values(scope(run)));
export function id(run) {
  const s = scope(run);
  return sha(JSON.stringify([s.principal, s.project, run, `${s.visit}.${s.revision}`, 1]));
}
export const diagnostic = err => clean(err instanceof Error ? `${err.name}: ${err.message}` : err).slice(0, 2048);

function native(path) {
  const db = new DatabaseSync(path, { readOnly: true, timeout: 3000 });
  try {
    db.exec('PRAGMA query_only=ON; BEGIN');
    const rows = sql => db.prepare(sql).all().map(row => ({ ...row }));
    const tables = rows("SELECT name FROM sqlite_schema WHERE type='table' ORDER BY name").map(t => t.name);
    const state = rows('SELECT * FROM state_b');
    assert.equal(state.length, 1);
    const workload = rows("SELECT value FROM meta WHERE key='reef.workload'");
    const result = {
      journal: rows('PRAGMA journal_mode')[0].journal_mode,
      quick: rows('PRAGMA quick_check'), tables, state: state[0],
      plan: workload.length ? JSON.parse(workload[0].value) : null,
      commands: rows('SELECT * FROM commands_b ORDER BY slot'),
      streams: tables.includes('capture_streams')
        ? rows('SELECT * FROM capture_streams ORDER BY id') : null,
      parts: tables.includes('capture_parts')
        ? rows('SELECT id,pos,hex(data) AS hex FROM capture_parts ORDER BY id,pos') : null,
      refs: rows('SELECT * FROM refs_b ORDER BY source,ord'),
      codes: rows('SELECT * FROM codes_b ORDER BY token,source,ord'),
      sources: rows('SELECT count(*) AS n FROM sources')[0].n,
    };
    db.exec('COMMIT');
    return result;
  } finally { db.close(); }
}

function sidecar(path) {
  const data = readFileSync(path, 'utf8');
  const common = { bytes: Buffer.byteLength(data), digest: sha(data) };
  if (data === 'pending') return { ...common, kind: 'pending', data };
  try {
    const wrapper = JSON.parse(data);
    const body = JSON.parse(wrapper.body);
    if (sha(wrapper.body) === wrapper.sha256 && Number.isSafeInteger(body.tick) && body.rows) {
      return { ...common, kind: 'snapshot', checksum: wrapper.sha256, body };
    }
  } catch (err) {
    if (!(err instanceof SyntaxError || err instanceof TypeError)) throw err;
  }
  return { ...common, kind: 'other', data: data.slice(0, 4096) };
}

export function observe(cwd, labels) {
  const root = join(cwd, 'reef-v1');
  const result = { root: null, names: [], runs: {}, missing: [], errors: [] };
  try {
    result.root = readdirSync(cwd).includes('reef-v1');
    if (result.root) result.names = readdirSync(root).sort();
  } catch (err) {
    result.errors.push(diagnostic(err));
    return result;
  }
  for (const [field, file] of [['wire', 'wire.json'], ['marker', 'wire.next']]) {
    try {
      result[field] = result.names.includes(file) ? sidecar(join(root, file)) : { kind: 'absent' };
    } catch (err) { result.errors.push(`${file}: ${diagnostic(err)}`); }
  }
  for (const label of labels) {
    const folder = id(label);
    if (!result.names.includes(folder)) {
      result.missing.push({ label, folder });
      continue;
    }
    try {
      result.runs[label] = native(join(root, folder, 'context.db'));
    } catch (err) { result.errors.push(`${label}: ${diagnostic(err)}`); }
  }
  return result;
}

export function validate(view, labels, early = false) {
  assert.deepEqual(view.errors, [], 'observation unavailable');
  assert.deepEqual(Object.keys(view.runs), labels, 'scope set');
  assert.deepEqual(view.names.filter(n => !['wire.json', 'wire.next'].includes(n)), labels.map(id).sort());
  for (const [label, run] of Object.entries(view.runs)) {
    assert.equal(run.journal, 'wal');
    assert.deepEqual(run.quick, [{ quick_check: 'ok' }]);
    assert.equal(run.state.id, id(label), 'scope identity');
    assert.ok(['pending', 'ready'].includes(run.state.state));
    assert.ok([0, 1].includes(run.state.retired));
    assert.ok(Number.isSafeInteger(run.state.generation));
    assert.equal(run.parts === null, early, 'capture_parts availability');
    assert.equal(run.streams === null, early, 'capture_streams availability');
    if (early) {
      assert.equal(run.plan, null);
      continue;
    }
    for (const part of run.parts) assert.ok(run.streams.some(s => s.id === part.id));
    for (const stream of run.streams) {
      const parts = run.parts.filter(p => p.id === stream.id);
      let length = 0;
      for (const part of parts) {
        assert.equal(part.pos, length, 'part boundary');
        length += part.hex.length / 2;
      }
      assert.equal(length, stream.size);
      const bytes = Buffer.from(parts.map(p => p.hex).join(''), 'hex');
      if (stream.sha256 !== null) assert.equal(sha(bytes), stream.sha256, 'original seal');
    }
  }
}

export function compact(view, early) {
  return Object.fromEntries(Object.entries(view.runs).map(([label, r]) => [label, {
    generation: r.state.generation, index: r.state.state, retired: r.state.retired === 1,
    parts: early && r.parts === null && !r.tables.includes('capture_parts') ? 0 : r.parts?.length ?? null,
    commands: r.commands.length,
  }]));
}

export function cold(cwd, labels, frame) {
  const result = restart(cwd, frame);
  const { stderr, exit, signal, stdoutBytes, error } = result;
  let reason = 'unclassified';
  if (!error && !signal && stdoutBytes === 0) {
    if (exit === 0 && !frame) reason = 'clean EOF';
    if (exit === 1 && stderr.includes('at new Store (')) {
      if (/^Inconsistent .*inconsistent adapter or engine state/m.test(stderr)) reason = 'inconsistent';
      if (/^Error: ENOENT: .*lstat .*wire\.json/m.test(stderr)) reason = 'missing wire.json';
    }
  }
  return { ...result, reason, view: observe(cwd, labels) };
}

export function disposition(evidence, valid) {
  const { restarts, after } = evidence;
  if (!valid || restarts.length !== 2) return 'inconclusive';
  if (after.marker.kind === 'absent' && after.wire.kind === 'snapshot'
      && restarts.every(r => r.reason === 'clean EOF')) return 'opened';
  const expected = after.marker.kind === 'absent' ? 'missing wire.json' : 'inconsistent';
  if (expected === 'missing wire.json' && after.wire.kind !== 'absent') return 'inconclusive';
  return restarts.every(r => r.reason === expected) ? 'refused' : 'inconclusive';
}
