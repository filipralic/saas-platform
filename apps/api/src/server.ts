import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { Database } from './db/database.js';
import { runMigrations } from './db/migrator.js';
import { createPool } from './db/pool.js';

const config = loadConfig();
await runMigrations(config.DATABASE_URL);
const db = new Database(createPool(config.DATABASE_URL));
const app = await buildApp(config, db);

await app.listen({ port: config.PORT, host: '0.0.0.0' });

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, async () => {
    app.log.info({ signal }, 'shutting down');
    await app.close();
    await db.close();
    process.exit(0);
  });
}
