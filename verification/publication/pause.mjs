// Loaded only by cuts.py inside a disposable adapter process.
// Pause at the real COMMIT of generation two without changing any SQL.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';

const edge = readFileSync('pause-at', 'utf8');
assert.ok(['before', 'after'].includes(edge));
const exec = DatabaseSync.prototype.exec;
DatabaseSync.prototype.exec = function (sql) {
  if (sql !== 'COMMIT' || !this.isTransaction ||
      !this.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='state_b'").get()) {
    return exec.call(this, sql);
  }
  const row = this.prepare('SELECT generation,state,skipped FROM state_b').get();
  if (row?.generation !== 2 || row.state !== 'ready') return exec.call(this, sql);
  const codes = this.prepare('SELECT token FROM codes_b ORDER BY token').all().map(r => r.token);
  if (edge === 'after') exec.call(this, sql);
  assert.equal(this.isTransaction, edge === 'before');
  writeFileSync('observed.json', JSON.stringify({edge, row, codes, inTransaction:this.isTransaction}), {flag:'wx'});
  // No reply to the client. The outside process inspects the store and terminates this writer.
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000);
  throw Error('test observer failed to stop writer at the selected boundary');
};
