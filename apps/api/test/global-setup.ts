import pg from 'pg';
import { runMigrations } from '../src/db/migrator.js';
import { TEST_DATABASE_URL } from './helpers.js';

/** Recreates the test database and applies migrations once per test run. */
export default async function setup() {
  const url = new URL(TEST_DATABASE_URL);
  const name = url.pathname.slice(1);
  url.pathname = '/postgres';
  const admin = new pg.Client({ connectionString: url.toString() });
  await admin.connect();
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${name}"`);
  await admin.end();
  await runMigrations(TEST_DATABASE_URL);
}
