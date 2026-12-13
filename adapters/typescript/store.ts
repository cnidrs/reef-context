import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { invariant, object, planOf, scopeOf, uint } from './wire.ts';
import type { Scope, Slot } from './wire.ts';

const root = join(process.cwd(), 'reef-v1');
const state = join(root, 'wire.json');
const intent = join(root, 'wire.next');
const bundle = new URL('../../typescript/dist/engine.mjs', import.meta.url);
export const hash = (data: string | Uint8Array) => createHash('sha256').update(data).digest('hex');
invariant(hash(readFileSync(bundle)) === '9effaf2d0a1615c472b479ba6653c12db49a6ffab703f723b198cca2679492eb');
const { Run }: typeof import('../../typescript/engine.ts') = await import(bundle.href);

// Only metadata not recoverable from Run.receipt/info goes here. A null row is a tombstone.
export type Mapping = {
  readonly scope: Scope;
  readonly plan: readonly Slot[];
  readonly expires: number;
  readonly cancelled: number[];
  readonly parts: Record<string, number>;
  generation: number;
};
type Connected = Awaited<ReturnType<typeof Run.connect>>;
export type Session = Readonly<{
  run: Connected;
  pass: ReturnType<Connected['grant']>;
  meta: Mapping;
}>;
export const keyOf = (s: Scope) => JSON.stringify([s.principal, s.project, s.run, s.visit, s.revision]);

function restore(row: unknown): Mapping {
  invariant(object(row) && Array.isArray(row.cancelled) && object(row.parts));
  const parts = Object.fromEntries(Object.entries(row.parts).map(([k, n]) => [k, uint(n)]));
  return {
    scope: scopeOf(row.scope), plan: planOf(row.plan), expires: uint(row.expires),
    cancelled: row.cancelled.map(uint), parts, generation: uint(row.generation),
  };
}

export class Store {
  tick = 0;
  readonly rows = new Map<string, Mapping | null>();
  readonly live = new Map<string, Session>();

  constructor() {
    const dir = lstatSync(root, { throwIfNoEntry: false });
    if (!dir) {
      mkdirSync(root, { mode: 0o700 });
      this.commit();
      return;
    }
    invariant(dir.isDirectory() && !lstatSync(intent, { throwIfNoEntry: false }));
    invariant(lstatSync(state).isFile());
    const wrapper: unknown = JSON.parse(readFileSync(state, 'utf8'));
    invariant(object(wrapper) && typeof wrapper.body === 'string' && hash(wrapper.body) === wrapper.sha256);
    const saved: unknown = JSON.parse(wrapper.body);
    invariant(object(saved) && object(saved.rows));
    this.tick = uint(saved.tick);
    for (const [key, value] of Object.entries(saved.rows)) {
      const row = value === null ? null : restore(value);
      invariant(!row || (key === keyOf(row.scope) && row.expires > this.tick));
      this.rows.set(key, row);
    }
  }

  // If the process dies between stores, leave a visible refusal marker, not a guessed mapping.
  start() {
    writeFileSync(intent, 'pending', { flag: 'wx', mode: 0o600, flush: true });
  }
  commit() {
    const body = JSON.stringify({ tick: this.tick, rows: Object.fromEntries(this.rows) });
    writeFileSync(intent, JSON.stringify({ body, sha256: hash(body) }), { mode: 0o600, flush: true });
    renameSync(intent, state);
  }
  async connect(meta: Mapping, create = false): Promise<Session> {
    const key = keyOf(meta.scope);
    const current = this.live.get(key);
    if (current) return current;
    const { visit, revision } = meta.scope;
    // The period is outside the wire alphabet. No wire string is ever a path.
    const scope = { ...meta.scope, visit: `${visit}.${revision}`, revision: 1 };
    const run = await Run.connect(root, scope, () => this.tick, create ? meta.expires - this.tick : undefined);
    const pass = run.grant(scope);
    const session = { run, pass, meta };
    this.live.set(key, session);
    const required: number[] = [], optional: number[] = [];
    meta.plan.forEach((s, i) => (s.required ? required : optional).push(i));
    if (create) {
      run.plan(pass, required, optional);
      this.rows.set(key, meta);
    } else {
      const { plan } = run.receipt(pass);
      invariant(plan && JSON.stringify([plan.required, plan.optional]) === JSON.stringify([required, optional]));
    }
    return session;
  }
  disconnect(key: string) {
    this.live.get(key)?.run.close();
    this.live.delete(key);
  }
  close() {
    for (const key of this.live.keys()) this.disconnect(key);
  }
}
