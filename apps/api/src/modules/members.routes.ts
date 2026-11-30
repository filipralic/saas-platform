import { canManageMember, memberSchema, roleSchema, type Role } from '@saas/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { conflict, forbidden, notFound } from '../http/problems.js';
import { withTenant, type TenantContext } from '../http/tenant.js';
import type { Deps } from './deps.js';
import { toMember } from './mappers.js';

const params = z.object({ slug: z.string() });
const memberParams = params.extend({ userId: z.uuid() });

const loadTarget = async ({ tx, org }: TenantContext, userId: string) => {
  const target = await tx.one<{ role: Role }>('SELECT role FROM memberships WHERE org_id = $1 AND user_id = $2', [
    org.id,
    userId,
  ]);
  if (!target) throw notFound('Member not found');
  return target;
};

/** An organization must always keep at least one owner. */
const assertNotLastOwner = async ({ tx, org }: TenantContext, targetRole: Role) => {
  if (targetRole !== 'owner') return;
  const owners = await tx.one<{ n: number }>(
    `SELECT count(*)::int AS n FROM memberships WHERE org_id = $1 AND role = 'owner'`,
    [org.id],
  );
  if (owners!.n <= 1) throw conflict('An organization must have at least one owner; promote someone else first');
};

export const memberRoutes: FastifyPluginAsyncZod<Deps> = async (app, { db }) => {
  app.get(
    '/orgs/:slug/members',
    { schema: { tags: ['members'], summary: 'List members', params, response: { 200: z.array(memberSchema) } } },
    (req) =>
      withTenant(db, req, 'member:read', async ({ tx, org }) =>
        (
          await tx.query<Parameters<typeof toMember>[0]>(
            `SELECT m.user_id, u.email, u.name, m.role, m.created_at
               FROM memberships m JOIN users u ON u.id = m.user_id
              WHERE m.org_id = $1
              ORDER BY array_position(ARRAY['owner','admin','member','viewer'], m.role), u.name`,
            [org.id],
          )
        ).map(toMember),
      ),
  );

  app.patch(
    '/orgs/:slug/members/:userId',
    {
      schema: {
        tags: ['members'],
        summary: "Change a member's role",
        params: memberParams,
        body: z.object({ role: roleSchema }),
        response: { 200: memberSchema },
      },
    },
    (req) =>
      withTenant(db, req, 'member:update-role', async (ctx) => {
        const target = await loadTarget(ctx, req.params.userId);
        if (!canManageMember(ctx.role, target.role, req.body.role)) {
          throw forbidden(`A ${ctx.role} cannot change a ${target.role} to ${req.body.role}`);
        }
        if (req.body.role !== 'owner') await assertNotLastOwner(ctx, target.role);
        const [row] = await ctx.tx.query<Parameters<typeof toMember>[0]>(
          `UPDATE memberships m SET role = $3 FROM users u
            WHERE m.org_id = $1 AND m.user_id = $2 AND u.id = m.user_id
        RETURNING m.user_id, u.email, u.name, m.role, m.created_at`,
          [ctx.org.id, req.params.userId, req.body.role],
        );
        await ctx.audit('member.role_changed', 'user', req.params.userId, { from: target.role, to: req.body.role });
        return toMember(row!);
      }),
  );

  app.delete(
    '/orgs/:slug/members/:userId',
    {
      schema: {
        tags: ['members'],
        summary: 'Remove a member, or leave the organization',
        params: memberParams,
        response: { 204: z.null() },
      },
    },
    async (req, reply) => {
      // Anyone may leave; removing someone else needs member:remove and a higher-or-equal role.
      await withTenant(db, req, 'org:read', async (ctx) => {
        const target = await loadTarget(ctx, req.params.userId);
        const leaving = req.params.userId === ctx.userId;
        if (!leaving && !canManageMember(ctx.role, target.role)) {
          throw forbidden(`A ${ctx.role} cannot remove a ${target.role}`);
        }
        await assertNotLastOwner(ctx, target.role);
        await ctx.tx.query('DELETE FROM memberships WHERE org_id = $1 AND user_id = $2', [
          ctx.org.id,
          req.params.userId,
        ]);
        await ctx.audit(leaving ? 'member.left' : 'member.removed', 'user', req.params.userId, { role: target.role });
      });
      return reply.code(204).send(null);
    },
  );
};
