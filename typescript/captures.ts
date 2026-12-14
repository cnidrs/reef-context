import { createHash } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';

const maxPart = 65_536;

type Info =
  | { readonly length: number; readonly sealed: false; readonly sha256: null }
  | { readonly length: number; readonly sealed: true; readonly sha256: string };

class CaptureError extends Error {}

function checkId(id: string): void {
  if (typeof id !== 'string' || !/^[\x20-\x7e]+$/.test(id)) {
    throw new TypeError('Expected a nonempty ASCII stream id');
  }
}

function checkPosition(value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError('Expected a nonnegative safe integer');
  }
}

function isDigest(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{64}$/.test(value);
}

export class Captures {
  readonly #db: DatabaseSync;
  readonly #open;
  readonly #info;
  readonly #retry;
  readonly #insert;
  readonly #advance;
  readonly #seal;
  readonly #stream;
  readonly #parts;

  constructor(db: DatabaseSync) {
    this.#db = db;
    this.#atomic(() => db.exec(`
      CREATE TABLE IF NOT EXISTS capture_streams (
        id TEXT PRIMARY KEY,
        size INTEGER NOT NULL DEFAULT 0 CHECK (size >= 0),
        sha256 TEXT
      ) STRICT;
      CREATE TABLE IF NOT EXISTS capture_parts (
        id TEXT NOT NULL REFERENCES capture_streams(id),
        pos INTEGER NOT NULL CHECK (pos >= 0),
        data BLOB NOT NULL CHECK (length(data) BETWEEN 1 AND ${maxPart}),
        PRIMARY KEY (id, pos)
      ) STRICT, WITHOUT ROWID;
    `));
    this.#open = db.prepare('INSERT INTO capture_streams(id) VALUES (?) ON CONFLICT(id) DO NOTHING');
    this.#info = db.prepare('SELECT size, sha256 FROM capture_streams WHERE id = ?');
    this.#retry = db.prepare('SELECT 1 FROM capture_parts WHERE id = ? AND pos = ? AND data = ?');
    this.#insert = db.prepare('INSERT INTO capture_parts(id, pos, data) VALUES (?, ?, ?)');
    this.#advance = db.prepare('UPDATE capture_streams SET size = ? WHERE id = ?');
    this.#seal = db.prepare('UPDATE capture_streams SET sha256 = ? WHERE id = ?');
    this.#stream = db.prepare('SELECT pos, data FROM capture_parts WHERE id = ? ORDER BY pos');
    this.#parts = db.prepare(`
      SELECT pos, data FROM capture_parts
      WHERE id = ? AND pos >= ? AND pos < ? AND pos + length(data) > ?
      ORDER BY pos
    `);
  }

  // A savepoint also works inside a transaction owned by the caller.
  #atomic<T>(work: () => T): T {
    this.#db.exec('SAVEPOINT capture_op');
    try {
      const result = work();
      this.#db.exec('RELEASE capture_op');
      return result;
    } catch (error) {
      if (this.#db.isTransaction) {
        this.#db.exec('ROLLBACK TO capture_op; RELEASE capture_op');
      }
      throw error;
    }
  }

  open(id: string): void {
    checkId(id);
    this.#atomic(() => this.#open.run(id));
  }

  append(id: string, offset: number, bytes: Uint8Array): void {
    checkPosition(offset);
    if (!(bytes instanceof Uint8Array)) throw new TypeError('Expected Uint8Array');
    if (bytes.byteLength < 1 || bytes.byteLength > maxPart) {
      throw new RangeError('Part must contain 1 to 65536 bytes');
    }
    const end = offset + bytes.byteLength;
    checkPosition(end);
    this.#atomic(() => {
      const state = this.info(id);
      if (state.sealed) throw new CaptureError('Stream is sealed');
      if (offset < state.length) {
        if (this.#retry.get(id, offset, bytes)) return;
        throw new CaptureError('Conflicting part');
      }
      if (offset > state.length) throw new CaptureError('Gap before part');
      this.#insert.run(id, offset, bytes);
      this.#advance.run(end, id);
    });
  }

  info(id: string): Info {
    checkId(id);
    const row = this.#info.get(id);
    if (!row) throw new CaptureError('Unknown stream');
    const { size, sha256 } = row;
    if (typeof size !== 'number') throw new CaptureError('Invalid stored size');
    checkPosition(size);
    if (sha256 === null) return { length: size, sealed: false, sha256 };
    if (!isDigest(sha256)) throw new CaptureError('Invalid stored digest');
    return { length: size, sealed: true, sha256 };
  }

  seal(id: string, expectedLength: number, expectedSha256: string): void {
    checkPosition(expectedLength);
    if (!isDigest(expectedSha256)) throw new TypeError('Expected lowercase SHA-256 hex');
    this.#atomic(() => {
      const state = this.info(id);
      if (state.length !== expectedLength) throw new CaptureError('Length mismatch');
      if (state.sealed) {
        if (state.sha256 !== expectedSha256) throw new CaptureError('Conflicting seal');
        return;
      }

      const hash = createHash('sha256');
      let next = 0;
      for (const { pos, data } of this.#stream.iterate(id)) {
        if (pos !== next || !(data instanceof Uint8Array)) {
          throw new CaptureError('Invalid part sequence');
        }
        hash.update(data);
        next += data.byteLength;
      }
      if (next !== expectedLength || hash.digest('hex') !== expectedSha256) {
        throw new CaptureError('Stream does not match seal');
      }
      this.#seal.run(expectedSha256, id);
    });
  }

  read(id: string, start: number, end: number): Uint8Array {
    checkPosition(start);
    checkPosition(end);
    if (end < start || end - start > maxPart) throw new RangeError('Invalid read range');
    return this.#atomic(() => {
      if (end > this.info(id).length) throw new RangeError('Read exceeds stream length');
      const result = new Uint8Array(end - start);
      if (start === end) return result;

      // The part covering start can begin at most maxPart - 1 bytes earlier.
      const lower = Math.max(0, start - maxPart + 1);
      let next = start;
      for (const { pos, data } of this.#parts.iterate(id, lower, end, start)) {
        if (typeof pos !== 'number' || !(data instanceof Uint8Array) || Math.max(pos, start) !== next) {
          throw new CaptureError('Invalid part sequence');
        }
        const slice = data.subarray(next - pos, end - pos);
        result.set(slice, next - start);
        next += slice.byteLength;
      }
      if (next !== end) throw new CaptureError('Incomplete range');
      return result;
    });
  }
}
