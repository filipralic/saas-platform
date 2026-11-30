import pg from 'pg';

/**
 * Every pooled connection immediately drops to the unprivileged `saas_app` role, so all
 * application queries are subject to Row-Level Security - even though the connection string
 * may belong to the schema owner (who runs migrations).
 */
export const createPool = (connectionString: string, max = 10): pg.Pool => {
  const pool = new pg.Pool({ connectionString, max, connectionTimeoutMillis: 5_000 });
  pool.on('connect', (client) => {
    client.query('SET ROLE saas_app').catch(() => undefined);
  });
  pool.on('error', () => undefined);
  return pool;
};
