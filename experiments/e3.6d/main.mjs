// Private E3.6d clock correction. E3.6a dispatch unchanged; run.mjs pins the new engine.
// Frozen wire, capture/receipt and search policy are imported unchanged.
import { once } from 'node:events';
import { renameSync, writeFileSync, writeSync } from 'node:fs';
import { outcome, put, readRange, receipt, seal, validateRef } from '../../adapters/typescript/evidence.ts';
import { rebuild, release, search } from '../../adapters/typescript/search.ts';
import {
  check, contract, envelope, invariant, limits, name, object, planOf, refOf, Rejection, uint,
} from '../../adapters/typescript/wire.ts';
import { Catalog, CatalogFailure } from './catalog.mjs';
import { ConfirmedRollback, connect, effect } from './run.mjs';

const hook = process.env.REEF_E36_HOOK ? JSON.parse(process.env.REEF_E36_HOOK) : null;
function boundaries(q) {
  const selected = hook?.id === q.id ? hook.edge : undefined;
  return {
    q, rollback: selected === 'rollback',
    edge(edge) {
      if (selected !== edge) return;
      const record = { pid: process.pid, id: q.id, op: q.op, edge };
      try {
        writeFileSync('e36-held.tmp', JSON.stringify(record), { flag: 'wx', flush: true });
        renameSync('e36-held.tmp', 'e36-held.json');
      } catch (cause) {
        throw new HookFailure('marker publication', { cause });
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 60_000);
      writeSync(2, 'E36_HOOK_TIMEOUT\n');
      process.exit(1);
    },
  };
}

const live = new Map();
const leases = new Map();
function withdraw(id) {
  for (const lease of leases.values()) {
    if (lease.id === id) {
      lease.until = 0;
      lease.tickets.clear();
    }
  }
  live.get(id)?.run.close();
  live.delete(id);
}

function local(s, request, lease) {
  const { q, edge } = request;
  const { op, raw } = q;
  switch (op) {
    case 'outcome': return outcome(s, raw);
    case 'close':
      s.run.closeWorkload(s.pass);
      return {};
    case 'receipt': return receipt(s);
    case 'put': return put(s, raw);
    case 'seal': return seal(s, raw);
    case 'read': return readRange(s, raw);
    case 'rebuild': return rebuild(s);
    case 'search': return search(s, raw);
    case 'preview': {
      const ref = refOf(raw.ref);
      validateRef(s, ref);
      lease.tickets.set(q.id, ref);
      return { ticket: q.id };
    }
    case 'release': {
      const ticket = name(raw.ticket);
      const ref = lease.tickets.get(ticket);
      check(ref, 'preview');
      const result = release(s, ref);
      edge('ticket-before');
      lease.tickets.delete(ticket);
      edge('ticket-after');
      return result;
    }
    default: throw new Rejection('invalid');
  }
}

class HookFailure extends Error {}
class RunFailure extends Error {}
async function open(row, catalog, plan) {
  try {
    invariant(plan || row.status === 'active');
    live.set(row.id, await connect(row, catalog, plan));
  } catch (cause) {
    // Stored fields failing v1 parsing are not bad requests.
    throw new RunFailure('run open', { cause });
  }
}

async function exchange(catalog, raw) {
  const q = envelope(raw);
  const request = boundaries(q);
  const { edge } = request;
  const { id, row, due } = catalog.advance(q, edge);
  for (const expired of due) withdraw(expired.id);
  if (q.op === 'hello') return { contract, limits };
  check(row?.status !== 'retired', 'retired');
  if (row && !live.has(id)) await open(row, catalog);
  const lease = leases.get(q.handle);
  if (q.op === 'begin' || q.op === 'attach') {
    check(!lease, 'exists');
    if (q.op === 'begin') check(!row, 'exists');
    else check(row, 'missing');
    const until = uint(raw.until), expires = row?.expires ?? uint(raw.expires);
    check(q.at < until && until <= expires);
    if (!row) {
      const plan = planOf(raw.plan);
      const creating = catalog.reserve(q.scope, plan, expires);
      edge('reserved');
      await open(creating, catalog, plan);
      edge('initialized');
      catalog.transaction(() => catalog.transition(creating, 'active'));
      edge('activated');
    }
    leases.set(q.handle, { id, until, tickets: new Map() });
    return {};
  }
  check(row && lease?.id === id && q.at < lease.until, 'denied');
  switch (q.op) {
    case 'renew': {
      const until = uint(raw.until);
      check(until > lease.until && until <= row.expires);
      lease.until = until;
      lease.tickets.clear();
      return {};
    }
    case 'retire':
      catalog.transaction(() => catalog.transition(row, 'retired'));
      withdraw(id);
      return {};
    case 'revoke':
      withdraw(id);
      return {};
    default: {
      const session = live.get(id);
      const result = effect(session, request, () => local(session, request, lease));
      if (q.op === 'rebuild') {
        for (const peer of leases.values()) if (peer.id === id) peer.tickets.clear();
      }
      return result;
    }
  }
}

const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
async function respond(catalog, line) {
  invariant(line.length + 1 <= limits.request && !line.includes(13));
  const raw = JSON.parse(decoder.decode(line));
  invariant(object(raw));
  const reply = { v: 1, id: raw.id };
  try {
    check(typeof raw.id === 'string');
    reply.ok = await exchange(catalog, raw);
  } catch (error) {
    if (!(error instanceof Rejection)) throw error;
    reply.error = error.message;
  }
  const frame = JSON.stringify(reply) + '\n';
  invariant(Buffer.byteLength(frame) <= limits.reply);
  if (!process.stdout.write(frame)) await once(process.stdout, 'drain');
}

let catalog;
try {
  catalog = new Catalog();
  let pending = Buffer.alloc(0);
  for await (const chunk of process.stdin) {
    pending = Buffer.concat([pending, chunk]);
    let end;
    while ((end = pending.indexOf(10)) >= 0) {
      await respond(catalog, pending.subarray(0, end));
      pending = pending.subarray(end + 1);
    }
    invariant(pending.length < limits.request);
  }
  invariant(pending.length === 0);
} catch (error) {
  const code = error instanceof HookFailure || error.cause instanceof HookFailure ? 'E36_HOOK'
    : error instanceof CatalogFailure ? 'E36_CATALOG'
    : error instanceof ConfirmedRollback ? 'E36_ROLLBACK'
    : error instanceof RunFailure || error.code === 'ERR_SQLITE_ERROR' ? 'E36_RUN'
    : 'E36_INTERNAL';
  writeSync(2, code + '\n');
  process.exitCode = 1;
} finally {
  for (const { run } of live.values()) run.close();
  catalog?.db.close();
}
