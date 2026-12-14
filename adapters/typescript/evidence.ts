import { hash, keyOf } from './store.ts';
import type { Session } from './store.ts';
import { check, digest, invariant, limits, name, Rejection, uint } from './wire.ts';
import type { Fields, Ref } from './wire.ts';

type Value = number | 'cancelled' | 'unknown' | null;

function observations({ run, pass, meta }: Session) {
  const { commands, plan, index } = run.receipt(pass);
  invariant(plan);
  const values: Value[] = meta.plan.map(() => null);
  for (const { slot, exit, required } of commands) {
    invariant(typeof slot === 'number' && required === Number(meta.plan[slot]?.required));
    invariant(exit === null || typeof exit === 'number');
    values[slot] = exit ?? (meta.cancelled.includes(slot) ? 'cancelled' : 'unknown');
  }
  invariant(meta.cancelled.every(i => values[i] === 'cancelled'));
  return { values, closed: plan.closed, index };
}

export function outcome(s: Session, q: Fields) {
  const slot = uint(q.slot), value = q.value;
  check(value === 'cancelled' || value === 'unknown' || (typeof value === 'number' && uint(value) <= 255));
  const command = s.meta.plan[slot];
  check(command, 'missing');
  const { values, closed } = observations(s);
  check(!closed, 'closed');
  if (values[slot] !== null) {
    check(values[slot] === value, 'conflict');
    return {};
  }
  s.run.attach(s.pass, slot, typeof value === 'number' ? value : null, command.required);
  if (value === 'cancelled') s.meta.cancelled.push(slot);
  return {};
}

// General Run streams remain writable after closeWorkload. Sort by plan, not pipe spelling.
export function source(s: Session, q: { slot?: unknown; pipe?: unknown }) {
  const slot = uint(q.slot), pipe = name(q.pipe);
  const order = s.meta.plan[slot]?.pipes.indexOf(pipe);
  check(order !== undefined && order >= 0, 'missing');
  const stream = `pipe:${String(slot).padStart(2, '0')}:${order}:${pipe}`;
  try {
    const info = s.run.info(s.pass, stream);
    invariant((s.meta.parts[stream] ?? 0) > 0 || (info.sealed && info.length === 0));
    return { slot, pipe, stream, info };
  } catch (err) {
    if (!(err instanceof Error && err.message === 'Unknown stream')) throw err;
    invariant(!s.meta.parts[stream]);
    return { slot, pipe, stream, info: null };
  }
}
export type Source = ReturnType<typeof source>;
export function sources(s: Session) {
  return s.meta.plan.flatMap((cmd, slot) => cmd.pipes.map(pipe => source(s, { slot, pipe })));
}

export function put(s: Session, q: Fields) {
  const { stream, info } = source(s, q);
  const start = uint(q.start);
  check(typeof q.bytes === 'string' && q.bytes.length > 0);
  const bytes = Buffer.from(q.bytes, 'base64');
  check(bytes.toString('base64') === q.bytes);
  check(bytes.length <= limits.part, 'limit');
  check(!info?.sealed, 'sealed');
  const length = info?.length ?? 0;
  check(start <= length, 'gap');
  if (start < length) {
    check(start + bytes.length <= length, 'conflict');
    try {
      // Run compares an entire original part, not merely a matching byte slice.
      s.run.append(s.pass, stream, start, bytes);
    } catch (err) {
      if (err instanceof Error && err.message === 'Conflicting part') throw new Rejection('conflict');
      throw err;
    }
    return {};
  }
  const count = s.meta.parts[stream] ?? 0;
  check(count < limits.partsPerSource && length + bytes.length <= limits.source, 'limit');
  const total = sources(s).reduce((n, x) => n + (x.info?.length ?? 0), 0);
  check(total + bytes.length <= limits.run, 'limit');
  if (!info) s.run.open(s.pass, stream);
  s.run.append(s.pass, stream, start, bytes);
  s.meta.parts[stream] = count + 1;
  return {};
}

export function original(s: Session, src: Source) {
  invariant(src.info);
  const bytes = Buffer.alloc(src.info.length);
  for (let pos = 0; pos < bytes.length; pos += limits.part) {
    const end = Math.min(pos + limits.part, bytes.length);
    bytes.set(s.run.read(s.pass, src.stream, pos, end).data, pos);
  }
  if (src.info.sealed) invariant(hash(bytes) === src.info.sha256);
  return bytes;
}
export function metadata(s: Session, src: Source) {
  const { info } = src;
  check(info, 'missing');
  return {
    state: info.sealed ? 'sealed' : 'open',
    length: info.length,
    sha256: info.sha256 ?? hash(original(s, src)),
  };
}

export function seal(s: Session, q: Fields) {
  const src = source(s, q);
  const length = uint(q.length), sha = digest(q.sha256);
  if (src.info?.sealed) {
    check(src.info.length === length && src.info.sha256 === sha, 'sealed');
  } else if (!src.info) {
    check(length === 0 && sha === hash(''), 'integrity');
    s.run.open(s.pass, src.stream);
  }
  try {
    s.run.seal(s.pass, src.stream, length, sha);
  } catch (err) {
    if (err instanceof Error && ['Length mismatch', 'Stream does not match seal'].includes(err.message)) {
      throw new Rejection('integrity');
    }
    throw err;
  }
  return {};
}

function range(src: Source, start: number, end: number) {
  check(src.info, 'missing');
  check(start <= end && end <= src.info.length, 'bounds');
  check(end - start <= limits.read, 'limit');
}
export function readRange(s: Session, q: Fields) {
  const src = source(s, q);
  const start = uint(q.start), end = uint(q.end);
  range(src, start, end);
  const { data } = s.run.read(s.pass, src.stream, start, end);
  return { ...metadata(s, src), bytes: Buffer.from(data).toString('base64') };
}
export function validateRef(s: Session, ref: Ref) {
  check(keyOf(ref.scope) === keyOf(s.meta.scope), 'reference');
  const src = source(s, ref);
  check(src.info, 'missing');
  check(src.info.sealed && src.info.sha256 === ref.sha256, 'reference');
  check(ref.end > ref.start, 'bounds');
  range(src, ref.start, ref.end);
  return src;
}
export function receipt(s: Session) {
  const { plan, generation } = s.meta;
  const { values, closed, index } = observations(s);
  const must = values.filter((_, slot) => plan[slot].required);
  // Wire success depends only on required exits and closure, never on pipe presence.
  const workload = must.some(x => typeof x === 'number' && x !== 0) ? 'failed'
    : closed && must.every(x => x === 0) ? 'passed' : 'unknown';
  const list = sources(s).map(src => ({
    slot: src.slot, pipe: src.pipe,
    ...(src.info ? metadata(s, src) : { state: 'absent', length: null, sha256: null }),
  }));
  const evidence = !list.length ? 'none' : list.every(x => x.state === 'absent') ? 'missing'
    : list.every(x => x.state === 'sealed') ? 'sealed' : 'partial';
  return { plan, values, closed, workload, sources: list, evidence, generation, index };
}
