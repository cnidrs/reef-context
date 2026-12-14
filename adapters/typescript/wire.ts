import profile from '../../conformance/profile.json' with { type: 'json' };

export const { limits, contract } = profile;
export type Fields = Record<string, unknown>;
export type Scope = Readonly<{
  principal: string; project: string; run: string; visit: string; revision: string;
}>;
export type Slot = Readonly<{ name: string; required: boolean; pipes: readonly string[] }>;
export type Ref = Readonly<{
  scope: Scope; slot: number; pipe: string; start: number; end: number; sha256: string;
}>;

type Fault = 'invalid' | 'version' | 'clock' | 'exists' | 'missing' | 'denied' | 'retired'
  | 'closed' | 'conflict' | 'gap' | 'limit' | 'sealed' | 'integrity' | 'bounds' | 'reference' | 'preview';
export class Rejection extends Error {}
export function check(condition: unknown, code: Fault = 'invalid'): asserts condition {
  if (!condition) throw new Rejection(code);
}

// A failed invariant is not a request error. Never publish a reply on uncertain storage.
export class Inconsistent extends Error {}
export function invariant(condition: unknown): asserts condition {
  if (!condition) throw new Inconsistent('inconsistent adapter or engine state');
}

export function object(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function exact(value: unknown, keys: readonly string[]): asserts value is Fields {
  check(object(value) && Object.keys(value).length === keys.length && keys.every(k => Object.hasOwn(value, k)));
}
export function uint(n: unknown): number {
  check(typeof n === 'number' && Number.isSafeInteger(n) && n >= 0);
  return n;
}
export function name(s: unknown): string {
  check(typeof s === 'string' && /^[A-Za-z0-9_-]{1,32}$/.test(s));
  return s;
}
export function digest(s: unknown): string {
  check(typeof s === 'string' && /^[a-f0-9]{64}$/.test(s));
  return s;
}
export function scopeOf(s: unknown): Scope {
  exact(s, profile.scope);
  return {
    principal: name(s.principal), project: name(s.project), run: name(s.run),
    visit: name(s.visit), revision: name(s.revision),
  };
}
export function refOf(ref: unknown): Ref {
  exact(ref, ['scope', 'slot', 'pipe', 'start', 'end', 'sha256']);
  return {
    scope: scopeOf(ref.scope), slot: uint(ref.slot), pipe: name(ref.pipe),
    start: uint(ref.start), end: uint(ref.end), sha256: digest(ref.sha256),
  };
}
export function planOf(raw: unknown): Slot[] {
  check(Array.isArray(raw) && raw.length);
  check(raw.length <= limits.slots, 'limit');
  const plan = raw.map((slot: unknown) => {
    exact(slot, ['name', 'required', 'pipes']);
    const { required, pipes } = slot;
    check(typeof required === 'boolean' && Array.isArray(pipes));
    check(pipes.every(p => p === 'out' || p === 'err') && new Set(pipes).size === pipes.length);
    return { name: name(slot.name), required, pipes: pipes.map(name) };
  });
  check(plan.some(s => s.required) && new Set(plan.map(s => s.name)).size === plan.length);
  return plan;
}

export function envelope(raw: Fields) {
  check(raw.v === profile.version, 'version');
  const ops: Readonly<Record<string, readonly string[]>> = profile.requiredOps;
  const op = raw.op;
  check(typeof op === 'string' && Object.hasOwn(ops, op));
  const identity = op === 'hello' ? [] : ['scope', 'handle'];
  exact(raw, ['v', 'id', 'at', 'op', ...identity, ...ops[op]]);
  const base = { id: name(raw.id), at: uint(raw.at), op, raw };
  if (op === 'hello') return base;
  return { ...base, scope: scopeOf(raw.scope), handle: name(raw.handle) };
}
