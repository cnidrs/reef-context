// Loaded only in a new synthetic worker. No fixture commands are added to v1.
import fs from 'node:fs';
import { join } from 'node:path';
import { syncBuiltinESMExports } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import assert from 'node:assert/strict';
import { Service } from '../../adapters/typescript/service.ts';
import { Run } from '../../typescript/dist/engine.mjs';

const { mkdirSync, writeFileSync, renameSync } = fs;
const root = join(process.cwd(), 'reef-v1');
const intent = join(root, 'wire.next');
const state = join(root, 'wire.json');
const config = JSON.parse(fs.readFileSync('selection.json', 'utf8'));
const events = [];
let request = null;
let action = null;
let service;

function record(file, detail) {
  const evidence = { pid: process.pid, request, events, ...detail };
  writeFileSync(file + '.part', JSON.stringify(evidence), { flag: 'wx' });
  renameSync(file + '.part', file);
}

function edge(kind, detail) {
  events.push({ kind, ...detail });
  if (kind !== config.kind || config.nativeId !== detail.nativeId) return;
  const registry = service && { tick: service.store.tick, rows: Object.fromEntries(service.store.rows) };
  record('held.json', { registry });
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 30000);
  throw new RangeError('observer failed to terminate held worker');
}

fs.mkdirSync = function (path, options) {
  const result = mkdirSync(path, options);
  if (path === root) edge('mkdir', { directory: 'reef-v1' });
  return result;
};
fs.writeFileSync = function (path, data, options) {
  const result = writeFileSync(path, data, options);
  if (request && path === intent) {
    edge(data === 'pending' ? 'pending' : 'flushed', { flush: options.flush, bytes: Buffer.byteLength(data) });
  }
  return result;
};
fs.renameSync = function (from, to) {
  const result = renameSync(from, to);
  if (request && from === intent && to === state) edge('renamed', { from: 'wire.next', to: 'wire.json' });
  return result;
};
syncBuiltinESMExports();

// Scope the SQL hook to actual synchronous Run calls, not commit ordinals.
for (const method of ['open', 'append', 'attach', 'rebuild', 'retire', 'plan']) {
  const original = Run.prototype[method];
  Run.prototype[method] = function (...args) {
    const previous = action;
    action = method;
    try { return original.apply(this, args); }
    finally { action = previous; }
  };
}

const { exec, prepare } = DatabaseSync.prototype;
DatabaseSync.prototype.exec = function (sql) {
  if (!request || !this.isTransaction || !['COMMIT', 'RELEASE capture_op'].includes(sql)
      || (sql === 'RELEASE capture_op' && action !== 'append')
      || !this.prepare("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='state_b'").get()) {
    return exec.call(this, sql);
  }
  const row = this.prepare('SELECT * FROM state_b').get();
  const nativeId = row.id;
  const op = action ?? (sql === 'COMMIT' && request.op === 'begin' ? 'create' : 'capture');
  const detail = { sql, nativeId, row, action: op };
  if (op === 'rebuild' && sql === 'COMMIT') {
    detail.tokens = this.prepare('SELECT token FROM codes_b ORDER BY token').all();
  }
  edge(`${op}-before`, { ...detail, transaction: this.isTransaction });
  const result = exec.call(this, sql);
  edge(`${op}-after`, { ...detail, transaction: this.isTransaction });
  return result;
};

// Control only: force a real uniqueness failure within north's write transaction.
// No trigger, schema change, or durable control row.
if (config.kind === 'abort') {
  DatabaseSync.prototype.prepare = function (sql) {
    const statement = prepare.call(this, sql);
    if (!request || action !== 'rebuild' || !sql.startsWith('INSERT INTO codes_b ')) return statement;
    const db = this;
    const { run } = statement;
    statement.run = function (...args) {
      const id = prepare.call(db, 'SELECT id FROM state_b').get().id;
      assert.equal(id, config.nativeId);
      assert.equal(db.isTransaction, true);
      run.apply(this, args);
      try { return run.apply(this, args); }
      catch (error) {
        record('abort.json', { id, sql, args, transaction: db.isTransaction,
          errcode: error.errcode, message: error.message });
        throw error;
      }
    };
    return statement;
  };
}

function watchTicket(lease) {
  const tickets = lease.tickets;
  const remove = tickets.delete;
  tickets.delete = function (ticket) {
    const ref = this.get(ticket);
    assert.equal(this, tickets);
    assert.equal(ticket, request.ticket);
    assert.ok(ref);
    edge('ticket-before', { key: lease.key, ticket, ref, present: this.has(ticket) });
    const deleted = remove.call(this, ticket);
    edge('ticket-after', { key: lease.key, ticket, ref, deleted, present: this.has(ticket) });
    return deleted;
  };
}

const exchange = Service.prototype.exchange;
Service.prototype.exchange = async function (raw) {
  if (raw.id !== config.id) return exchange.call(this, raw);
  request = raw;
  service = this;
  events.length = 0;
  if (raw.op === 'release') watchTicket(this.leases.get(raw.handle));
  try { return await exchange.call(this, raw); }
  finally { request = null; }
};
