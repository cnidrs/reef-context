import { outcome, put, readRange, receipt, seal, validateRef } from './evidence.ts';
import { rebuild, release, search } from './search.ts';
import { keyOf, Store } from './store.ts';
import type { Mapping, Session } from './store.ts';
import { check, contract, envelope, limits, name, planOf, refOf, Rejection, uint } from './wire.ts';
import type { Fields, Ref } from './wire.ts';

type Lease = { readonly key: string; until: number; readonly tickets: Map<string, Ref> };
type Request = Extract<ReturnType<typeof envelope>, { scope: unknown }>;

export class Service {
  readonly store = new Store();
  // A single native grant per scope stays private to this process. Wire grants
  // share it but have independent lease intervals and one-shot preview tables.
  readonly leases = new Map<string, Lease>();

  withdraw(key: string) {
    for (const lease of this.leases.values()) {
      if (lease.key !== key) continue;
      lease.until = 0;
      lease.tickets.clear();
    }
    this.store.disconnect(key);
  }
  retire(key: string, s: Session) {
    s.run.retire();
    this.withdraw(key);
    this.store.rows.set(key, null);
  }
  async advance(at: number) {
    // Retire before changing the injected clock: a not-yet-open expired Run
    // would otherwise reject connect before returning a handle.
    for (const [key, row] of this.store.rows) {
      if (row && at >= row.expires) this.retire(key, await this.store.connect(row));
    }
    this.store.tick = at;
  }
  async grant(q: Request, key: string, existing?: Mapping) {
    const create = q.op === 'begin';
    check(!this.leases.has(q.handle), 'exists');
    if (create) check(!existing, 'exists');
    else check(existing, 'missing');
    const until = uint(q.raw.until);
    const expires = existing?.expires ?? uint(q.raw.expires);
    check(q.at < until && until <= expires);
    const meta = existing ?? {
      scope: q.scope, plan: planOf(q.raw.plan), expires, cancelled: [], parts: {}, generation: 0,
    };
    await this.store.connect(meta, create);
    this.leases.set(q.handle, { key, until, tickets: new Map() });
    return {};
  }
  async dispatch(q: Request) {
    const { scope, handle, raw, op } = q;
    const key = keyOf(scope), row = this.store.rows.get(key);
    check(row !== null, 'retired');
    if (op === 'begin' || op === 'attach') return this.grant(q, key, row);
    const lease = this.leases.get(handle);
    check(row && lease?.key === key && q.at < lease.until, 'denied');
    const s = await this.store.connect(row);
    switch (op) {
      case 'renew': {
        const until = uint(raw.until);
        check(until > lease.until && until <= row.expires);
        lease.until = until;
        lease.tickets.clear();
        return {};
      }
      case 'revoke':
        s.run.revoke();
        this.withdraw(key);
        return {};
      case 'retire':
        this.retire(key, s);
        return {};
      case 'outcome': return outcome(s, raw);
      case 'close':
        s.run.closeWorkload(s.pass);
        return {};
      case 'receipt': return receipt(s);
      case 'put': return put(s, raw);
      case 'seal': return seal(s, raw);
      case 'read': return readRange(s, raw);
      case 'rebuild': {
        const result = rebuild(s);
        for (const peer of this.leases.values()) if (peer.key === key) peer.tickets.clear();
        return result;
      }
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
        lease.tickets.delete(ticket);
        return result;
      }
      default: throw new Rejection('invalid');
    }
  }

  async exchange(raw: Fields) {
    const q = envelope(raw);
    check(q.at >= this.store.tick, 'clock');
    this.store.start();
    await this.advance(q.at);
    let ok;
    try {
      ok = 'scope' in q ? await this.dispatch(q) : { contract, limits };
    } catch (err) {
      if (err instanceof Rejection) this.store.commit(); // domain errors still advance the clock
      throw err;
    }
    this.store.commit();
    return ok;
  }
}
