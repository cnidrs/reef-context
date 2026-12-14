// Isolated E3.6a. The catalog decides eligibility; native bytes never grant it.
import { randomUUID } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { hash, keyOf } from '../../adapters/typescript/store.ts';
import { check, invariant, scopeOf, uint } from '../../adapters/typescript/wire.ts';

export const root = join(process.cwd(), 'reef-e36');
const file = join(root, 'catalog.db');
// Outside the store so even loss of the entire store is not a fresh launch.
const anchor = '.reef-e36-id';
export class CatalogFailure extends Error {}

export function native(scope) {
  return { ...scope, visit: `${scope.visit}.${scope.revision}`, revision: 1 };
}
const idOf = scope => hash(keyOf(native(scope)));
const checksum = (...fields) => hash(JSON.stringify(fields));
const rowSeal = (owner, row) => checksum(owner, row.id, row.scope, row.binding,
  row.expires, row.status, row.cleanup);

function initialize(owner) {
  writeFileSync(anchor, owner, { flag: 'wx', flush: true });
  mkdirSync(root);
  const db = new DatabaseSync(file);
  try {
    db.exec(`PRAGMA journal_mode=WAL;
      BEGIN IMMEDIATE;
      CREATE TABLE directory(tick INTEGER NOT NULL, total INTEGER NOT NULL, seal TEXT NOT NULL) STRICT;
      CREATE TABLE scopes(
        id TEXT PRIMARY KEY, scope TEXT UNIQUE NOT NULL, binding TEXT UNIQUE NOT NULL,
        expires INTEGER NOT NULL, status TEXT NOT NULL CHECK(status IN ('creating','active','retired')),
        cleanup INTEGER NOT NULL CHECK(cleanup=(status='retired')), seal TEXT NOT NULL
      ) STRICT;
      CREATE INDEX due ON scopes(expires) WHERE status!='retired';`);
    db.prepare('INSERT INTO directory VALUES(0,0,?)').run(checksum(owner, 0, 0));
    db.exec('COMMIT');
  } finally {
    db.close();
  }
}

function verified(row, catalog) {
  invariant(row.seal === rowSeal(catalog.owner, row));
  const scope = scopeOf(JSON.parse(row.scope));
  invariant(JSON.stringify(scope) === row.scope && idOf(scope) === row.id);
  invariant(/^[a-f0-9]{64}$/.test(row.binding) && uint(row.expires) > 0);
  invariant(['active', 'creating', 'retired'].includes(row.status));
  invariant(row.cleanup === Number(row.status === 'retired'));
  invariant(row.cleanup || row.expires > catalog.tick);
  return row;
}

export class Catalog {
  constructor() {
    try {
      if (!lstatSync(root, { throwIfNoEntry: false })) initialize(randomUUID());
      invariant(lstatSync(anchor).isFile() && lstatSync(root).isDirectory() && lstatSync(file).isFile());
      this.owner = readFileSync(anchor, 'utf8');
      this.db = new DatabaseSync(file);
      const db = this.db;
      invariant(db.prepare('PRAGMA integrity_check').get().integrity_check === 'ok');
      invariant(db.prepare('PRAGMA journal_mode').get().journal_mode === 'wal');
      invariant(!db.prepare("SELECT 1 FROM sqlite_schema WHERE type='trigger'").get());
      const rows = db.prepare('SELECT * FROM directory').all();
      invariant(rows.length === 1);
      this.tick = uint(rows[0].tick);
      this.total = uint(rows[0].total);
      invariant(rows[0].seal === checksum(this.owner, this.tick, this.total));
      let count = 0;
      for (const row of db.prepare('SELECT * FROM scopes').iterate()) {
        verified(row, this);
        count++;
      }
      invariant(count === this.total);
      this.version = db.prepare('PRAGMA data_version').get().data_version;
    } catch (cause) {
      this.db?.close();
      throw new CatalogFailure('catalog open', { cause });
    }
  }

  // Single cooperative writer. Any unexpected external commit requires a cold check.
  transaction(work, edge) {
    const db = this.db;
    try {
      db.exec('BEGIN IMMEDIATE');
      invariant(db.prepare('PRAGMA data_version').get().data_version === this.version);
      const result = work(db);
      edge?.('catalog-before');
      db.exec('COMMIT');
      edge?.('catalog-after');
      return result;
    } catch (cause) {
      if (db.isTransaction) db.exec('ROLLBACK');
      throw new CatalogFailure('catalog transaction', { cause });
    }
  }

  header(tick, total) {
    invariant(this.db.prepare('UPDATE directory SET tick=?,total=?,seal=?')
      .run(tick, total, checksum(this.owner, tick, total)).changes === 1);
    this.tick = tick;
    this.total = total;
  }

  transition(row, status) {
    const next = { ...row, status, cleanup: Number(status === 'retired') };
    invariant(this.db.prepare('UPDATE scopes SET status=?,cleanup=?,seal=? WHERE id=? AND status=?')
      .run(status, next.cleanup, rowSeal(this.owner, next), row.id, row.status).changes === 1);
  }

  advance(q, edge) {
    check(q.at >= this.tick, 'clock');
    return this.transaction(db => {
      const due = db.prepare("SELECT * FROM scopes WHERE status!='retired' AND expires<=?").all(q.at);
      for (const row of due) this.transition(verified(row, this), 'retired');
      if (q.at !== this.tick) this.header(q.at, this.total);
      const id = q.scope && idOf(q.scope);
      const row = id && db.prepare('SELECT * FROM scopes WHERE id=?').get(id);
      if (row) {
        verified(row, this);
        invariant(row.scope === JSON.stringify(q.scope));
      }
      return { id, row, due };
    }, edge);
  }

  binding(id, plan) {
    return checksum(this.owner, id, plan);
  }

  reserve(scope, plan, expires) {
    const id = idOf(scope);
    const binding = this.binding(id, plan);
    const row = { id, scope: JSON.stringify(scope), binding, expires, status: 'creating', cleanup: 0 };
    return this.transaction(db => {
      db.prepare("INSERT INTO scopes VALUES(?,?,?,?,'creating',0,?)")
        .run(id, row.scope, binding, expires, rowSeal(this.owner, row));
      this.header(this.tick, this.total + 1);
      return row;
    });
  }
}
