import assert from 'node:assert/strict';
import { copyFileSync, existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  attach, begin, digest, fresh, pathOf, prove, query, record, rows, seed, workerIn,
} from './fixture.mjs';

function alter(file, sql) {
  const db = new DatabaseSync(file);
  try {
    db.exec(sql);
  } finally {
    db.close();
  }
}
const results = [];
const fingerprint = file => existsSync(file) ? digest(readFileSync(file)) : null;
for (const [fault, global, sql] of [
  ['missing catalog', true],
  ['corrupt catalog', true],
  ['tick tamper', true, 'UPDATE directory SET tick=111'],
  ['lost binding', true, 'DELETE FROM scopes WHERE rowid=1'],
  ['bad expiry', true, 'UPDATE scopes SET expires=777 WHERE rowid=1'],
  ['missing run', false],
  ['corrupt run', false],
  ['misbound run', false],
  ['missing capture table', false, 'DROP TABLE capture_parts'],
  ['missing publication table', false, 'DROP TABLE codes_b'],
  ['missing intent', false, 'DELETE FROM wire_plan'],
  ['unknown cancellation', false, 'DELETE FROM wire_reason WHERE slot=0'],
  ['damaged part', false, "UPDATE capture_parts SET data=x'000000000000'"],
]) {
  const cwd = fresh();
  await workerIn(cwd, async client => {
    await seed(client, 'north');
    await seed(client, 'south');
  });
  const file = pathOf(cwd, global ? undefined : 'north');
  // Keep the original separately; modify only a closed disposable duplicate.
  const saved = join(cwd, 'preserved.db');
  renameSync(file, saved);
  if (sql) {
    copyFileSync(saved, file);
    alter(file, sql);
  } else if (fault.startsWith('corrupt')) {
    writeFileSync(file, 'invalid sqlite', { flag: 'wx' });
  } else if (fault === 'misbound run') {
    copyFileSync(pathOf(cwd, 'south'), file);
  }
  const before = fingerprint(file);
  const attempts = global ? [query('hello'), attach('south')] : [attach('north'), begin('north')];
  const failures = [];
  for (const q of attempts) {
    const exit = await workerIn(cwd, client => client.fail(q, global ? 'E36_CATALOG' : 'E36_RUN'));
    failures.push({ op: q.op, ...exit });
    assert.equal(fingerprint(file), before);
  }
  if (!global) {
    assert.equal(await workerIn(cwd, c => prove(c, 'south')), 1);
    await workerIn(cwd, async c => {
      await c.ask(query('hello', null, { at: 100 }));
      await c.ask(attach('north', 100), 'retired');
    });
    assert.equal(fingerprint(file), before);
  }
  results.push({ fault, failures, preserved: fingerprint(saved), before, after: fingerprint(file),
    verifiedSouth: !global });
}

// Fail the second step of compound effects, after the native first step.
for (const [fault, event, operation] of [
  ['first append', 'INSERT ON capture_parts', query('put', 'north',
    { slot: 0, pipe: 'err', start: 0, bytes: 'eA==' })],
  ['empty seal', 'UPDATE OF sha256 ON capture_streams', query('seal', 'north',
    { slot: 0, pipe: 'err', length: 0, sha256: digest('') })],
  ['cancel', 'INSERT ON wire_reason', query('outcome', 'north', { slot: 0, value: 'cancelled' })],
]) {
  const cwd = fresh();
  await workerIn(cwd, async c => {
    await c.ask(begin('north'));
    await c.ask(query('rebuild', 'north'));
  });
  const file = pathOf(cwd, 'north');
  alter(file, `CREATE TRIGGER interrupt BEFORE ${event} BEGIN SELECT RAISE(ABORT,'fault'); END`);
  const exit = await workerIn(cwd, async c => {
    await c.ask(attach('north'));
    return c.fail(operation, 'E36_RUN');
  });
  const state = rows(file, `SELECT generation,state,
    (SELECT count(*) FROM capture_streams) AS streams,
    (SELECT count(*) FROM capture_parts) AS parts,
    (SELECT count(*) FROM commands_b) AS commands,
    (SELECT count(*) FROM wire_reason) AS reasons FROM state_b`);
  assert.deepEqual(state, [{ generation: 1, state: 'ready', streams: 0, parts: 0, commands: 0, reasons: 0 }]);
  results.push({ fault, exit, state });
}
// An unwritable barrier is not evidence for either storage refusal.
const cwd = fresh();
const request = query('hello', null, { at: 10 });
await workerIn(cwd, c => c.ask(query('hello')));
writeFileSync(join(cwd, 'e36-held.tmp'), 'occupied', { flag: 'wx' });
const exit = await workerIn(cwd, c => c.fail(request, 'E36_HOOK'),
  { id: request.id, edge: 'catalog-before' });
assert(!existsSync(join(cwd, 'e36-held.json')));
assert.deepEqual(rows(pathOf(cwd), 'SELECT tick FROM directory'), [{ tick: 1 }]);
results.push({ fault: 'marker unavailable (negative control only)', exit });
record('faults', results);
