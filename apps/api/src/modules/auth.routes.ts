import bcrypt from 'bcryptjs';
import { loginSchema, meSchema, signupSchema, type Me } from '@saas/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import type { Tx } from '../db/database.js';
import { conflict, unauthorized } from '../http/problems.js';
import { requireUser } from '../http/session.js';
import type { Deps } from './deps.js';

// A real hash of a random string, so failed logins for unknown emails take as long as
// for known ones (no user enumeration through timing).
const DUMMY_HASH = bcrypt.hashSync('timing-equalizer', 10);

export const loadMe = async (tx: Tx, userId: string): Promise<Me> => {
  const user = await tx.one<{ id: string; email: string; name: string }>(
    'SELECT id, email, name FROM users WHERE id = $1',
    [userId],
  );
  if (!user) throw unauthorized();
  // RLS: with only app.current_user set, these rows are exactly the caller's memberships.
  const memberships = await tx.query<Me['memberships'][number]>(
    `SELECT o.id AS "orgId", o.slug, o.name, m.role, o.plan
       FROM memberships m JOIN organizations o ON o.id = m.org_id
      WHERE m.user_id = $1
      ORDER BY o.name`,
    [userId],
  );
  return { user, memberships };
};

export const authRoutes: FastifyPluginAsyncZod<Deps> = async (app, { db, session, authRateLimit: max }) => {
  // Stricter limit on credential endpoints to slow down brute force and credential stuffing.
  const authRateLimit = { rateLimit: { max, timeWindow: '1 minute' } };

  app.post(
    '/auth/signup',
    {
      config: authRateLimit,
      schema: { tags: ['auth'], summary: 'Create an account', body: signupSchema, response: { 201: meSchema } },
    },
    async (req, reply) => {
      const email = req.body.email.toLowerCase();
      const passwordHash = await bcrypt.hash(req.body.password, 10);
      const me = await db.transaction({}, async (tx) => {
        const existing = await tx.one('SELECT 1 FROM users WHERE email = $1', [email]);
        if (existing) throw conflict('An account with this email already exists');
        const user = await tx.one<{ id: string }>(
          'INSERT INTO users (email, name, password_hash) VALUES ($1, $2, $3) RETURNING id',
          [email, req.body.name, passwordHash],
        );
        return { user: { id: user!.id, email, name: req.body.name }, memberships: [] };
      });
      session.signIn(reply, me.user.id);
      return reply.code(201).send(me);
    },
  );

  app.post(
    '/auth/login',
    {
      config: authRateLimit,
      schema: { tags: ['auth'], summary: 'Sign in', body: loginSchema, response: { 200: meSchema } },
    },
    async (req, reply) => {
      const email = req.body.email.toLowerCase();
      const user = await db.transaction({}, (tx) =>
        tx.one<{ id: string; password_hash: string }>('SELECT id, password_hash FROM users WHERE email = $1', [email]),
      );
      const ok = await bcrypt.compare(req.body.password, user?.password_hash ?? DUMMY_HASH);
      if (!user || !ok) throw unauthorized('Invalid email or password');
      session.signIn(reply, user.id);
      return db.transaction({ userId: user.id }, (tx) => loadMe(tx, user.id));
    },
  );

  app.post(
    '/auth/logout',
    { schema: { tags: ['auth'], summary: 'Sign out', response: { 204: z.null() } } },
    async (_req, reply) => {
      session.signOut(reply);
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/me',
    { schema: { tags: ['auth'], summary: 'Current user and their organizations', response: { 200: meSchema } } },
    async (req) => {
      const userId = requireUser(req);
      return db.transaction({ userId }, (tx) => loadMe(tx, userId));
    },
  );
};
