/**
 * Boots the API for end-to-end tests against a FRESH database: drop, create, migrate, seed, serve.
 * Used as Playwright's webServer command, so every e2e run starts from the same known state.
 */
import { execFileSync } from 'node:child_process';
import pg from 'pg';

const url = new URL(process.env.DATABASE_URL!);
const name = url.pathname.slice(1);
const admin = new URL(url);
admin.pathname = '/postgres';
const client = new pg.Client({ connectionString: admin.toString() });
await client.connect();
await client.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
await client.query(`CREATE DATABASE "${name}"`);
await client.end();

const { runMigrations } = await import('../apps/api/src/db/migrator.js');
await runMigrations(url.toString());
execFileSync('npx', ['tsx', 'apps/api/src/db/seed.ts'], { stdio: 'inherit', env: process.env });
await import('../apps/api/src/server.js');
