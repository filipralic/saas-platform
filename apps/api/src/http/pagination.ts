import { badRequest } from './problems.js';

/**
 * Keyset (cursor) pagination on (created_at, id). Unlike OFFSET it stays fast on large tables
 * and never skips or repeats rows when new ones are inserted between pages.
 */
export interface Cursor {
  createdAt: string;
  id: string;
}

export const encodeCursor = (row: { created_at: Date; id: string }): string =>
  Buffer.from(JSON.stringify({ createdAt: row.created_at.toISOString(), id: row.id })).toString('base64url');

export const decodeCursor = (cursor: string | undefined): Cursor | null => {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString()) as Cursor;
    if (typeof parsed.createdAt !== 'string' || typeof parsed.id !== 'string') throw new Error();
    return parsed;
  } catch {
    throw badRequest('Invalid cursor');
  }
};

/** Fetch limit+1 rows; if we got the extra one, there is a next page. */
export const pageFrom = <R extends { created_at: Date; id: string }, T>(rows: R[], limit: number, map: (r: R) => T) => {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  return { items: items.map(map), nextCursor: hasMore ? encodeCursor(items.at(-1)!) : null };
};
