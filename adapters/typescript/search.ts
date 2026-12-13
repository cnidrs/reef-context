import { isAscii, isUtf8 } from 'node:buffer';
import { metadata, original, sources, validateRef } from './evidence.ts';
import type { Source } from './evidence.ts';
import type { Session } from './store.ts';
import { check, invariant, limits, Rejection, uint } from './wire.ts';
import type { Fields, Ref } from './wire.ts';

const code = (text: string) => /^[A-Za-z0-9_-]{2,96}$/.test(text) && /[a-zA-Z]/.test(text) && /\d/.test(text);

export function rebuild(s: Session) {
  try {
    s.run.rebuild(s.pass);
  } catch (err) {
    if (!(err instanceof Error && err.message === 'incomplete')) throw err;
    // V1 has no "unsupported rebuild" error. Do not acknowledge or synthesize a generation.
    console.error('Run.rebuild rejected open evidence; partial publication unsupported');
    throw new Rejection('invalid');
  }
  invariant(s.run.receipt(s.pass).index === 'ready');
  return { generation: ++s.meta.generation };
}

function identifiers(s: Session, query: string) {
  const page = s.run.search(s.pass, query);
  invariant(page.mode === 'identifier' && page.generation === s.meta.generation);
  return page;
}

// Coverage only: count all codes, irrespective of query; never retain tokens or positions.
function dense(bytes: Buffer) {
  let count = 0;
  for (const [token] of bytes.toString('latin1').matchAll(/[A-Za-z0-9_-]+/g)) {
    if (code(token) && ++count > limits.occurrences) return true;
  }
  return false;
}

type Query = Readonly<{ text: string; page?: ReturnType<typeof identifiers> }>;
type Target = Readonly<{ src: Source; bytes: Buffer }>;

function* matches(s: Session, { src, bytes }: Target, { text, page }: Query) {
  let start = 0;
  if (page && isAscii(bytes)) {
    for (const hit of page.hits) {
      if (hit.stream !== src.stream) continue;
      invariant(hit.sha256 === src.info?.sha256 && hit.start >= start && hit.end <= bytes.length);
      yield hit;
      start = hit.end;
    }
    // Native code search returns a single prefix, ordered by stream then offset.
    const tail = page.hits.at(-1);
    if (!page.limited || (tail && src.stream < tail.stream)) return;
  }

  // Exact literal, continuation past the native page, or Unicode delimiters where
  // native identifiers differ from v1. Only Run.verifyLiteral locates substrings.
  const width = Buffer.byteLength(text);
  const tokenByte = (i: number) => i >= 0 && i < bytes.length && /[A-Za-z0-9_-]/.test(String.fromCharCode(bytes[i]));
  while (start + width <= bytes.length) {
    const end = Math.min(bytes.length, start + limits.part);
    const { match } = s.run.verifyLiteral(s.pass, src.stream, text, start, end);
    if (!match) {
      start = end - width + 1;
    } else if (page && (tokenByte(match.start - 1) || tokenByte(match.end))) {
      start = match.end;
      while (tokenByte(start)) start++;
    } else {
      yield match;
      start = match.start + 1;
    }
  }
}

export function search(s: Session, q: Fields) {
  const take = uint(q.take);
  check(take > 0);
  check(take <= limits.hits, 'limit');
  const { query, mode } = q;
  check(typeof query === 'string' && typeof mode === 'string' && Buffer.from(query).toString() === query);
  const { generation, scope } = s.meta;
  const empty = { generation, limited: false, skipped: [], hits: [] };
  if (!query || Buffer.byteLength(query) > limits.query || !(mode === 'literal' || (mode === 'code' && code(query)))) {
    return { ...empty, status: 'unsupported' };
  }
  const { index } = s.run.receipt(s.pass);
  if (index === 'pending') return { ...empty, status: 'pending' };
  invariant(index === 'ready');
  const request = mode === 'code' ? { text: query, page: identifiers(s, query) } : { text: query };
  const hits: Ref[] = [];
  const skipped = [];
  let limited = false;
  for (const src of sources(s)) {
    const { slot, pipe, info } = src;
    if (!info?.sealed) {
      skipped.push({ slot, pipe, reason: info ? 'open' : 'absent' });
      continue;
    }
    const bytes = original(s, src);
    if (bytes.includes(0) || !isUtf8(bytes)) {
      skipped.push({ slot, pipe, reason: 'format' });
    } else if (mode === 'code' && dense(bytes)) {
      skipped.push({ slot, pipe, reason: 'density' });
    } else if (!limited) {
      for (const { start, end } of matches(s, { src, bytes }, request)) {
        if (hits.length === take) {
          limited = true;
          break;
        }
        hits.push({ scope, slot, pipe, start, end, sha256: info.sha256 });
      }
    }
  }
  return { generation, limited, skipped, hits, status: limited || skipped.length ? 'partial' : 'complete' };
}

// A wire reference can be any sealed range, even before indexing. For an indexed
// identifier citation, require the native single-use delivery to agree with Run.read.
export function release(s: Session, ref: Ref) {
  const src = validateRef(s, ref);
  const { run, pass } = s;
  const data = Buffer.from(run.read(pass, src.stream, ref.start, ref.end).data);
  const text = data.toString();
  if (code(text) && run.receipt(pass).index === 'ready') {
    const hit = identifiers(s, text).hits.find(h =>
      h.stream === src.stream && h.start === ref.start && h.end === ref.end && h.sha256 === ref.sha256);
    if (hit) {
      const delivered = Buffer.from(run.deliver(pass, run.prepare(pass, hit)));
      invariant(delivered.equals(data));
      return { ...metadata(s, src), bytes: delivered.toString('base64') };
    }
  }
  return { ...metadata(s, src), bytes: data.toString('base64') };
}
