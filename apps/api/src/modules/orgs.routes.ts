import { randomUUID } from 'node:crypto';
import { createOrgSchema, orgSchema, planSchema, PLANS, updateOrgSchema, type Org } from '@saas/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { conflict } from '../http/problems.js';
import { requireUser } from '../http/session.js';
import { withTenant, type TenantContext } from '../http/tenant.js';
import type { Deps } from './deps.js';

const params = z.object({ slug: z.string() });

const describeOrg = async ({ tx, org, limits }: Pick<TenantContext, 'tx' | 'org' | 'limits'>): Promise<Org> => {
  const usage = await tx.one<{ projects: number; members: number }>(
    `SELECT (SELECT count(*)::int FROM projects WHERE org_id = $1) AS projects,
            (SELECT count(*)::int FROM memberships WHERE org_id = $1) AS members`,
    [org.id],
  );
  return {
    id: org.id,
    slug: org.slug,
    name: org.name,
    plan: org.plan,
    createdAt: org.createdAt.toISOString(),
    usage: usage!,
    limits: { maxProjects: limits.maxProjects, maxMembers: limits.maxMembers },
  };
};

export const orgRoutes: FastifyPluginAsyncZod<Deps> = async (app, { db }) => {
  app.post(
    '/orgs',
    {
      schema: {
        tags: ['organizations'],
        summary: 'Create an organization (you become its owner)',
        body: createOrgSchema,
        response: { 201: orgSchema },
      },
    },
    async (req, reply) => {
      const userId = requireUser(req);
      const orgId = randomUUID();
      // The new tenant's id is chosen up front so the RLS context can be set BEFORE the insert.
      const org = await db.transaction({ userId, orgId }, async (tx) => {
        // No "is the slug taken?" pre-check: RLS hides other tenants' orgs, so such a query could
        // never see them. The UNIQUE constraint is the only reliable (and race-free) check.
        const row = await tx
          .one<{ created_at: Date }>(
            'INSERT INTO organizations (id, slug, name) VALUES ($1, $2, $3) RETURNING created_at',
            [orgId, req.body.slug, req.body.name],
          )
          .catch((error: { code?: string }) => {
            throw error.code === '23505' ? conflict(`The URL "${req.body.slug}" is already taken`) : error;
          });
        await tx.query(`INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, 'owner')`, [orgId, userId]);
        await tx.query(
          `INSERT INTO audit_log (org_id, actor_id, action, target_type, target_id) VALUES ($1::uuid, $2, 'org.created', 'organization', $1::text)`,
          [orgId, userId],
        );
        return describeOrg({
          tx,
          org: { id: orgId, slug: req.body.slug, name: req.body.name, plan: 'free', createdAt: row!.created_at },
          limits: PLANS.free,
        });
      });
      return reply.code(201).send(org);
    },
  );

  app.get(
    '/orgs/:slug',
    {
      schema: {
        tags: ['organizations'],
        summary: 'Organization details, usage and plan limits',
        params,
        response: { 200: orgSchema },
      },
    },
    (req) => withTenant(db, req, 'org:read', describeOrg),
  );

  app.patch(
    '/orgs/:slug',
    {
      schema: {
        tags: ['organizations'],
        summary: 'Rename the organization',
        params,
        body: updateOrgSchema,
        response: { 200: orgSchema },
      },
    },
    (req) =>
      withTenant(db, req, 'org:update', async (ctx) => {
        await ctx.tx.query('UPDATE organizations SET name = $2 WHERE id = $1', [ctx.org.id, req.body.name]);
        await ctx.audit('org.updated', 'organization', ctx.org.id, { from: ctx.org.name, to: req.body.name });
        return describeOrg({ ...ctx, org: { ...ctx.org, name: req.body.name } });
      }),
  );

  app.put(
    '/orgs/:slug/plan',
    {
      schema: {
        tags: ['organizations'],
        summary: 'Change subscription plan (simulated billing)',
        params,
        body: z.object({ plan: planSchema }),
        response: { 200: orgSchema },
      },
    },
    (req) =>
      withTenant(db, req, 'billing:manage', async (ctx) => {
        const target = PLANS[req.body.plan];
        const current = await describeOrg(ctx);
        if (current.usage.projects > target.maxProjects || current.usage.members > target.maxMembers) {
          throw conflict(`Current usage exceeds the ${target.label} plan limits; remove projects or members first`);
        }
        await ctx.tx.query('UPDATE organizations SET plan = $2 WHERE id = $1', [ctx.org.id, req.body.plan]);
        await ctx.audit('org.plan_changed', 'organization', ctx.org.id, { from: ctx.org.plan, to: req.body.plan });
        return describeOrg({ ...ctx, org: { ...ctx.org, plan: req.body.plan }, limits: target });
      }),
  );

  app.delete(
    '/orgs/:slug',
    {
      schema: {
        tags: ['organizations'],
        summary: 'Delete the organization and all its data',
        params,
        response: { 204: z.null() },
      },
    },
    async (req, reply) => {
      await withTenant(db, req, 'org:delete', ({ tx, org }) =>
        tx.query('DELETE FROM organizations WHERE id = $1', [org.id]),
      );
      return reply.code(204).send(null);
    },
  );
};
