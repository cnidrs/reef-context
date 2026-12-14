import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { Captures } from './captures.ts';

const bytes = (...values) => Uint8Array.of(...values);
const digest = data => createHash('sha256').update(data).digest('hex');
const emptyHash = 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

function database(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => {
    if (db.isOpen) db.close();
  });
  return db;
}

// Reopen the SQLite image on a new connection without a filesystem fixture.
function reopen(t, db) {
  const image = db.serialize();
  db.close();
  const restored = database(t);
  restored.deserialize(image);
  return restored;
}

test('an interrupted stream resumes from its committed prefix and stays sealed on reopen', t => {
  const db = database(t);
  const first = new Captures(db);
  first.open('a');
  const source = bytes(99, 0xff, 0, 0xc3, 98);
  first.append('a', 0, source.subarray(1, 4));
  source.fill(0);

  const next = reopen(t, db);
  const resumed = new Captures(next);
  resumed.open('a');
  t.assert.deepStrictEqual(resumed.info('a'), { length: 3, sealed: false, sha256: null });
  t.assert.deepStrictEqual(resumed.read('a', 0, 3), bytes(0xff, 0, 0xc3));
  resumed.append('a', 3, bytes(0x28, 13, 10));
  const original = bytes(0xff, 0, 0xc3, 0x28, 13, 10);
  const sha256 = digest(original);
  resumed.seal('a', 6, sha256);

  const sealed = new Captures(reopen(t, next));
  sealed.open('a');
  sealed.seal('a', 6, sha256);
  t.assert.throws(() => sealed.append('a', 6, bytes(1)));
  t.assert.throws(() => sealed.append('a', 3, bytes(0x28, 13, 10)));
  t.assert.throws(() => sealed.seal('a', 6, emptyHash));
  t.assert.throws(() => sealed.seal('a', 5, sha256));
  t.assert.deepStrictEqual(sealed.info('a'), { length: 6, sealed: true, sha256 });
  t.assert.deepStrictEqual(sealed.read('a', 0, 6), original);
});

test('only an identical complete part can be retried, even after later appends', t => {
  const store = new Captures(database(t));
  store.open('s');
  store.append('s', 0, bytes(1, 2));
  store.append('s', 2, bytes(3));
  store.append('s', 0, bytes(1, 2));
  for (const [offset, data] of [
    [0, bytes(1, 9)], [0, bytes(1)], [0, bytes(1, 2, 3)],
    [1, bytes(2)], [2, bytes(3, 4)], [4, bytes(4)],
  ]) {
    t.assert.throws(() => store.append('s', offset, data));
  }
  store.append('s', 3, bytes(7));
  t.assert.deepStrictEqual(store.read('s', 0, 4), bytes(1, 2, 3, 7));
});

test('absent, open empty and sealed empty streams are distinct', t => {
  const store = new Captures(database(t));
  t.assert.throws(() => store.append('s', 0, bytes(0)));
  t.assert.throws(() => store.seal('s', 0, emptyHash));
  t.assert.throws(() => store.read('s', 0, 0));
  t.assert.throws(() => store.info('s'));
  store.open('s');
  t.assert.deepStrictEqual(store.info('s'), { length: 0, sealed: false, sha256: null });
  store.seal('s', 0, emptyHash);
  t.assert.deepStrictEqual(store.info('s'), { length: 0, sealed: true, sha256: emptyHash });
  t.assert.deepStrictEqual(store.read('s', 0, 0), bytes());
});

test('bounded ranges cross part boundaries without mixing interleaved streams', t => {
  const store = new Captures(database(t));
  const data = Uint8Array.from({ length: 65_540 }, (_, i) => i % 251);
  store.open('a');
  store.open('b');
  store.append('a', 0, data.subarray(0, 65_536));
  store.append('b', 0, bytes(42));
  store.append('a', 65_536, data.subarray(65_536, 65_537));
  store.append('a', 65_537, data.subarray(65_537));
  t.assert.deepStrictEqual(store.read('a', 4, 65_540), data.slice(4));
  t.assert.deepStrictEqual(store.read('a', 65_535, 65_538), data.slice(65_535, 65_538));
  t.assert.deepStrictEqual(store.read('a', 65_540, 65_540), bytes());
  t.assert.throws(() => store.read('a', 0, 65_537), RangeError);
  store.seal('a', data.length, digest(data));
  t.assert.deepStrictEqual(store.read('b', 0, 1), bytes(42));
});

test('malformed inputs cannot create a stream or advance its length', t => {
  const store = new Captures(database(t));
  for (const id of ['', null, 4, 'a\0b', 'é']) {
    t.assert.throws(() => store.open(id), TypeError);
  }
  store.open('a');
  for (const part of [bytes(), new Uint8Array(65_537), [1], new Uint16Array(1), '1', null]) {
    t.assert.throws(() => store.append('a', 0, part));
  }
  for (const n of [-1, 0.5, NaN, Infinity, 2 ** 53, '0']) {
    t.assert.throws(() => store.append('a', n, bytes(1)), RangeError);
    t.assert.throws(() => store.seal('a', n, emptyHash), RangeError);
    t.assert.throws(() => store.read('a', n, n), RangeError);
  }
  t.assert.deepStrictEqual(store.info('a'), { length: 0, sealed: false, sha256: null });
  store.append('a', 0, bytes(1, 2));
  for (const [start, end] of [[2, 1], [3, 3], [0, 3], [0, 1.5], [0, NaN]]) {
    t.assert.throws(() => store.read('a', start, end), RangeError);
  }
});

test('bad seal claims leave the prefix open for more bytes', t => {
  const store = new Captures(database(t));
  store.open('s');
  store.append('s', 0, bytes(1));
  const sha = digest(bytes(1));
  for (const bad of [sha.toUpperCase(), sha.slice(1), sha + '\n', 'g'.repeat(64), null]) {
    t.assert.throws(() => store.seal('s', 1, bad), TypeError);
  }
  t.assert.throws(() => store.seal('s', 0, sha));
  t.assert.throws(() => store.seal('s', 1, emptyHash));
  t.assert.deepStrictEqual(store.info('s'), { length: 1, sealed: false, sha256: null });
  store.append('s', 1, bytes(2));
  store.seal('s', 2, digest(bytes(1, 2)));
});

test('a database failure after insertion rolls back the part but not caller work', t => {
  const db = database(t);
  const store = new Captures(db);
  db.exec('BEGIN');
  store.open('s');
  store.append('s', 0, bytes(7));
  db.exec(`
    CREATE TEMP TRIGGER interrupt_size AFTER UPDATE OF size ON capture_streams
    BEGIN SELECT RAISE(FAIL, 'synthetic interruption'); END;
  `);
  t.assert.throws(() => store.append('s', 1, bytes(8)), /synthetic interruption/);
  t.assert.strictEqual(store.info('s').length, 1);
  db.exec('DROP TRIGGER interrupt_size');
  store.append('s', 1, bytes(9));
  db.exec('COMMIT');
  t.assert.deepStrictEqual(store.read('s', 0, 2), bytes(7, 9));
});

test('a missing stored part cannot be read as zero bytes or sealed', t => {
  const db = database(t);
  const store = new Captures(db);
  store.open('s');
  store.append('s', 0, bytes(0));
  store.append('s', 1, bytes(1));
  db.exec('DELETE FROM capture_parts WHERE pos = 0');
  t.assert.throws(() => store.read('s', 0, 2));
  t.assert.throws(() => store.seal('s', 2, digest(bytes(1))));
  t.assert.strictEqual(store.info('s').sealed, false);
});
