import type pg from 'pg';

export interface Tx {
  query<R extends pg.QueryResultRow = Record<string, unknown>>(text: string, params?: unknown[]): Promise<R[]>;
  one<R extends pg.QueryResultRow = Record<string, unknown>>(text: string, params?: unknown[]): Promise<R | null>;
  /** Switch the tenant context for the rest of this transaction. */
  setOrg(orgId: string): Promise<void>;
}

export interface RequestContext {
  userId?: string;
  orgId?: string;
}

/**
 * All data access goes through `transaction`, which:
 *   1. checks out one connection and opens a transaction;
 *   2. sets the tenant context (app.current_user / app.current_org) LOCAL to that transaction;
 *   3. commits, or rolls back on any error.
 * RLS policies read that context, so even a query that forgets `WHERE org_id = ...` cannot
 * see another tenant's rows.
 */
export class Database {
  constructor(private readonly pool: pg.Pool) {}

  async transaction<T>(ctx: RequestContext, work: (tx: Tx) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    const tx: Tx = {
      query: async (text, params) => (await client.query(text, params)).rows,
      one: async (text, params) => (await client.query(text, params)).rows[0] ?? null,
      setOrg: async (orgId) => {
        await client.query(`SELECT set_config('app.current_org', $1, true)`, [orgId]);
      },
    };
    try {
      await client.query('BEGIN');
      await client.query(`SELECT set_config('app.current_user', $1, true), set_config('app.current_org', $2, true)`, [
        ctx.userId ?? '',
        ctx.orgId ?? '',
      ]);
      const result = await work(tx);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async ping(): Promise<void> {
    await this.pool.query('SELECT 1');
  }

  close(): Promise<void> {
    return this.pool.end();
  }
}
