// PRIVATE MODIFIED RESEARCH BUILD: Reef Context / Context Mode v2.2.17
// Copyright 2026 Mert Koseoglu, Elastic License 2.0. See ../../typescript/NOTICE.txt
// and ../../typescript/upstream/LICENSE (also beside the pinned build).
// Only change to the in-memory bundle: give the owner the opened connection
// before Run initializes state. Frozen withWrite and capture savepoints join it.
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hash } from '../../adapters/typescript/store.ts';
import { invariant, limits, planOf, uint } from '../../adapters/typescript/wire.ts';
import { native, root } from './catalog.mjs';

const bundle = readFileSync(new URL('../../typescript/dist-e36d/engine.mjs', import.meta.url));
invariant(hash(bundle) === '7001af131749eac9f06b24392e4400416273e7a90b5191925c0129d2d5db63cb');
const seam = 'const db = handle = await openDb(p);';
const split = bundle.toString().split(seam);
invariant(split.length === 2);
const modified = '// E3.6a modified: same-connection transaction seam. See typescript/NOTICE.txt and upstream/LICENSE.\n'
  + split.join(`${seam} onOpen(db.raw);`).replace('static async connect(root, s, clock, ttl)',
    'static async connect(root, s, clock, ttl, onOpen)');
const { Run } = await import('data:text/javascript;base64,' + Buffer.from(modified).toString('base64'));

function slots(plan) {
  const required = [], optional = [];
  plan.forEach((cmd, slot) => (cmd.required ? required : optional).push(slot));
  return { required, optional };
}

function partCounts(db, plan) {
  const declared = new Set(plan.flatMap(({ pipes }, slot) => pipes.map((pipe, order) =>
    `pipe:${String(slot).padStart(2, '0')}:${order}:${pipe}`)));
  const counts = {};
  let total = 0;
  const parts = db.prepare('SELECT pos,data FROM capture_parts WHERE id=? ORDER BY pos');
  for (const { id, size, sha256 } of db.prepare('SELECT * FROM capture_streams').iterate()) {
    invariant(declared.has(id) && uint(size) <= limits.source);
    const digest = createHash('sha256');
    let end = 0, count = 0;
    for (const { pos, data } of parts.iterate(id)) {
      invariant(pos === end && data instanceof Uint8Array && data.length && data.length <= limits.part);
      end += data.length;
      digest.update(data);
      count++;
    }
    invariant(end === size && count <= limits.partsPerSource);
    invariant(sha256 === null ? size > 0 : sha256 === digest.digest('hex'));
    counts[id] = count;
    total += size;
  }
  invariant(total <= limits.run);
  return counts;
}

// Must precede writable connect: no opportunistic migrations, expiry deletion,
// or CREATE IF NOT EXISTS against a damaged or misdirected active file.
function restore(db, row, catalog) {
  invariant(db.prepare('PRAGMA user_version').get().user_version === 10);
  invariant(db.prepare('PRAGMA quick_check').get().quick_check === 'ok');
  invariant(!db.prepare('PRAGMA foreign_key_check').get());
  // A missing publication table cannot be treated as an empty index.
  db.prepare(`SELECT token,stream,start,end,sha256 FROM codes_b
    JOIN refs_b USING(source,ord) LIMIT 0`).all();
  db.prepare('SELECT id FROM sources LIMIT 0').all();
  db.prepare('SELECT rowid FROM chunks LIMIT 0').all();
  db.prepare('SELECT rowid FROM chunks_tri LIMIT 0').all();
  db.prepare('SELECT rowid FROM line_units LIMIT 0').all();
  const states = db.prepare('SELECT * FROM state_b').all();
  const [state] = states;
  invariant(states.length === 1 && state.id === row.id && state.retired === 0);
  invariant(state.expires === row.expires && uint(state.last_tick) <= catalog.tick);
  const generation = uint(state.generation);
  invariant(state.state === 'pending' || (state.state === 'ready' && generation > 0));
  const bindings = db.prepare('SELECT * FROM wire_plan').all();
  invariant(bindings.length === 1 && bindings[0].binding === row.binding);
  const plan = planOf(JSON.parse(bindings[0].plan));
  invariant(catalog.binding(row.id, plan) === row.binding);
  const workload = JSON.parse(db.prepare("SELECT value FROM meta WHERE key='reef.workload'").get().value);
  invariant(typeof workload.closed === 'boolean');
  invariant(JSON.stringify(workload) === JSON.stringify({ ...slots(plan), closed: workload.closed }));
  const cancelled = [];
  for (const cmd of db.prepare('SELECT * FROM commands_b LEFT JOIN wire_reason USING(slot)').iterate()) {
    invariant(cmd.required === Number(plan[cmd.slot]?.required));
    if (cmd.exit === null) {
      invariant(cmd.reason === 'unknown' || cmd.reason === 'cancelled');
      if (cmd.reason === 'cancelled') cancelled.push(cmd.slot);
    } else {
      invariant(uint(cmd.exit) <= 255 && cmd.reason === null);
    }
  }
  return { scope: JSON.parse(row.scope), plan, generation, cancelled, parts: partCounts(db, plan) };
}

function preflight(row, catalog) {
  const dir = join(root, row.id), path = join(dir, 'context.db');
  invariant(lstatSync(dir).isDirectory() && lstatSync(path).isFile());
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    return restore(db, row, catalog);
  } finally {
    db.close();
  }
}

export async function connect(row, catalog, plan) {
  const creating = plan !== undefined;
  const scope = native(JSON.parse(row.scope));
  const saved = creating ? undefined : preflight(row, catalog);
  const ttl = creating ? row.expires - catalog.tick : undefined;
  let db;
  const run = await Run.connect(root, scope, () => catalog.tick, ttl, raw => {
    db = raw;
    db.exec('BEGIN IMMEDIATE');
  });
  try {
    const pass = run.grant(scope);
    if (creating) {
      const { required, optional } = slots(plan);
      run.plan(pass, required, optional);
      db.exec(`CREATE TABLE wire_plan(binding TEXT PRIMARY KEY, plan TEXT NOT NULL) STRICT;
        CREATE TABLE wire_reason(slot INTEGER PRIMARY KEY REFERENCES commands_b(slot),
          reason TEXT NOT NULL CHECK(reason IN ('unknown','cancelled'))) STRICT;`);
      db.prepare('INSERT INTO wire_plan VALUES(?,?)').run(row.binding, JSON.stringify(plan));
    }
    db.exec('COMMIT');
    return { run, pass, db, meta: saved ?? restore(db, row, catalog) };
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    run.close();
    throw error;
  }
}

export class ConfirmedRollback extends Error {}

// No retry. The adapter's counters change only on successful operations; an
// unexpected storage error terminates this worker and discards all live state.
export function effect(session, request, work) {
  const { db, meta } = session;
  const { q, edge, rollback } = request;
  const publishing = q.op === 'rebuild';
  const prior = meta.generation;
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    if (q.op === 'outcome' && typeof q.raw.value === 'string') {
      db.prepare('INSERT INTO wire_reason VALUES(?,?) ON CONFLICT(slot) DO NOTHING')
        .run(q.raw.slot, q.raw.value);
    }
    if (publishing) {
      invariant(db.prepare('SELECT generation FROM state_b').get().generation === prior + 1);
      if (rollback) {
        try {
          db.exec('INSERT INTO state_b SELECT * FROM state_b');
        } catch (cause) {
          invariant(cause.errcode === 1555 && db.isTransaction);
          db.exec('ROLLBACK');
          invariant(!db.isTransaction && db.prepare('SELECT generation FROM state_b').get().generation === prior);
          throw new ConfirmedRollback('rebuild primary key fault', { cause });
        }
        invariant(false);
      }
      edge('rebuild-before');
    }
    db.exec('COMMIT');
    if (publishing) edge('rebuild-after');
    return result;
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK');
    throw error;
  }
}
