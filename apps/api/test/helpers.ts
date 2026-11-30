import type { FastifyInstance, InjectOptions } from 'fastify';
import { afterAll, beforeEach } from 'vitest';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { Database } from '../src/db/database.js';
import { createPool } from '../src/db/pool.js';

export const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://localhost:5432/saas_test';

/** Boots the real Fastify app on the real (RLS-enabled) test database; wipes data between tests. */
export const useTestApp = () => {
  const config = loadConfig({
    NODE_ENV: 'test',
    LOG_LEVEL: 'silent',
    DATABASE_URL: TEST_DATABASE_URL,
    SESSION_SECRET: 'test-session-secret-at-least-32-characters',
  });
  const db = new Database(createPool(TEST_DATABASE_URL, 5));
  const ctx = { app: undefined as unknown as FastifyInstance, db };

  beforeEach(async () => {
    ctx.app ??= await buildApp(config, db);
    // TRUNCATE as the owner (superuser) bypasses RLS; the app itself never could.
    const admin = new (await import('pg')).default.Client({ connectionString: TEST_DATABASE_URL });
    await admin.connect();
    await admin.query('TRUNCATE users, organizations, memberships, invitations, projects, tasks, audit_log CASCADE');
    await admin.end();
  });
  afterAll(async () => {
    await ctx.app?.close();
    await db.close();
  });
  return ctx;
};

export interface Client {
  cookie: string;
  userId: string;
  email: string;
  call: (
    method: InjectOptions['method'],
    url: string,
    body?: unknown,
  ) => Promise<{ status: number; body: any; headers: Record<string, unknown> }>;
}

let n = 0;
/** Signs up a fresh user and returns a client that sends their session cookie. */
export const signUp = async (app: FastifyInstance, name = 'User'): Promise<Client> => {
  const email = `${name.toLowerCase().replace(/\W/g, '')}${++n}@test.dev`;
  const res = await app.inject({
    method: 'POST',
    url: '/api/auth/signup',
    payload: { email, name, password: 'Password123!' },
  });
  if (res.statusCode !== 201) throw new Error(`signup failed: ${res.body}`);
  const cookie = String(res.headers['set-cookie']).split(';')[0]!;
  return clientFor(app, cookie, res.json().user.id, email);
};

export const clientFor = (app: FastifyInstance, cookie: string, userId: string, email: string): Client => ({
  cookie,
  userId,
  email,
  call: async (method, url, body) => {
    const res = await app.inject({
      method,
      url: `/api${url}`,
      headers: { cookie },
      ...(body !== undefined ? { payload: body as object } : {}),
    });
    return { status: res.statusCode, body: res.body ? res.json() : null, headers: res.headers };
  },
});

/** Creates an org owned by `owner` and returns its slug. */
export const createOrg = async (owner: Client, slug: string) => {
  const res = await owner.call('POST', '/orgs', { name: `Org ${slug}`, slug });
  if (res.status !== 201) throw new Error(`createOrg failed: ${JSON.stringify(res.body)}`);
  return res.body as { id: string; slug: string };
};

/** Adds `user` to the org with `role` via the real invitation flow. */
export const addMember = async (owner: Client, slug: string, user: Client, role: 'admin' | 'member' | 'viewer') => {
  const inv = await owner.call('POST', `/orgs/${slug}/invitations`, { email: user.email, role });
  if (inv.status !== 201) throw new Error(`invite failed: ${JSON.stringify(inv.body)}`);
  const acc = await user.call('POST', '/invitations/accept', { token: inv.body.token });
  if (acc.status !== 200) throw new Error(`accept failed: ${JSON.stringify(acc.body)}`);
};
