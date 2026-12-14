// Reef Context E3.6d · see NOTICE.txt and upstream/LICENSE.
import type { Chunk, DbHandle, SourceRow } from './upstream/src/core/contracts/types.ts';
import { ftsInsert } from './upstream/src/core/store/fts.ts';

const lastDateMillisecond = 8_640_000_000_000_000;

/** The vendor derives ISO text and both numeric columns from one argument.
 * Keep the ISO display representable, but order and age by the exact tick. */
export function publishSource(db: DbHandle, source: Omit<SourceRow, 'id'>, chunks: Chunk[]): number {
  const tick = source.createdAt;
  if (tick <= lastDateMillisecond) return ftsInsert(db, source, chunks);

  // The intermediate numeric values must never commit or be visible to a reader.
  if (!db.raw.isTransaction) throw new Error('Publication requires the rebuild transaction');
  const id = ftsInsert(db, { ...source, createdAt: lastDateMillisecond }, chunks);
  const result = db.raw.prepare('UPDATE sources SET created_ts=?, accessed_ts=? WHERE id=?')
    .run(tick, tick, id);
  if (result.changes !== 1) throw new Error('Missing source during publication');
  return id;
}
