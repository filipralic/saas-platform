import { createHash, randomBytes } from 'node:crypto';
import {
  invitationSchema,
  inviteSchema,
  membershipSummarySchema,
  ROLE_RANK,
  type MembershipSummary,
} from '@saas/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { badRequest, conflict, forbidden, notFound, planLimit } from '../http/problems.js';
import { requireUser } from '../http/session.js';
import { withTenant } from '../http/tenant.js';
import type { Deps } from './deps.js';
import { toInvitation } from './mappers.js';

const params = z.object({ slug: z.string() });
const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
const INVITE_TTL_DAYS = 7;

export const invitationRoutes: FastifyPluginAsyncZod<Deps> = async (app, { db }) => {
  app.get(
    '/orgs/:slug/invitations',
    {
      schema: {
        tags: ['invitations'],
        summary: 'Pending invitations',
        params,
        response: { 200: z.array(invitationSchema) },
      },
    },
    (req) =>
      withTenant(db, req, 'member:invite', async ({ tx, org }) =>
        (
          await tx.query<Parameters<typeof toInvitation>[0]>(
            `SELECT id, email, role, expires_at, created_at FROM invitations
              WHERE org_id = $1 AND accepted_at IS NULL AND expires_at > now() ORDER BY created_at DESC`,
            [org.id],
          )
        ).map((r) => toInvitation(r)),
      ),
  );

  app.post(
    '/orgs/:slug/invitations',
    {
      schema: {
        tags: ['invitations'],
        summary: 'Invite someone by email. The response contains the one-time token (normally emailed).',
        params,
        body: inviteSchema,
        response: { 201: invitationSchema },
      },
    },
    async (req, reply) => {
      const invitation = await withTenant(db, req, 'member:invite', async (ctx) => {
        if (ROLE_RANK[req.body.role] > ROLE_RANK[ctx.role]) {
          throw forbidden(`A ${ctx.role} cannot invite someone as ${req.body.role}`);
        }
        const email = req.body.email.toLowerCase();
        const existing = await ctx.tx.one(
          'SELECT 1 FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.org_id = $1 AND u.email = $2',
          [ctx.org.id, email],
        );
        if (existing) throw conflict(`${email} is already a member`);

        const seats = await ctx.tx.one<{ n: number }>(
          `SELECT (SELECT count(*) FROM memberships WHERE org_id = $1)
                + (SELECT count(*) FROM invitations WHERE org_id = $1 AND accepted_at IS NULL AND expires_at > now()) AS n`,
          [ctx.org.id],
        );
        if (Number(seats!.n) >= ctx.limits.maxMembers) {
          throw planLimit(
            `The ${ctx.limits.label} plan allows ${ctx.limits.maxMembers} members (including pending invitations)`,
          );
        }

        // The token embeds the org id so acceptance can be resolved in that tenant's RLS context
        // without any cross-tenant lookup. Only its hash is stored.
        const token = `${ctx.org.id}.${randomBytes(24).toString('base64url')}`;
        await ctx.tx.query('DELETE FROM invitations WHERE org_id = $1 AND email = $2 AND accepted_at IS NULL', [
          ctx.org.id,
          email,
        ]);
        const row = await ctx.tx.one<Parameters<typeof toInvitation>[0]>(
          `INSERT INTO invitations (org_id, email, role, token_hash, invited_by, expires_at)
           VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6))
           RETURNING id, email, role, expires_at, created_at`,
          [ctx.org.id, email, req.body.role, sha256(token), ctx.userId, INVITE_TTL_DAYS],
        );
        await ctx.audit('member.invited', 'invitation', row!.id, { email, role: req.body.role });
        return toInvitation(row!, token);
      });
      return reply.code(201).send(invitation);
    },
  );

  app.delete(
    '/orgs/:slug/invitations/:id',
    {
      schema: {
        tags: ['invitations'],
        summary: 'Revoke an invitation',
        params: params.extend({ id: z.uuid() }),
        response: { 204: z.null() },
      },
    },
    async (req, reply) => {
      await withTenant(db, req, 'member:invite', async (ctx) => {
        const rows = await ctx.tx.query('DELETE FROM invitations WHERE org_id = $1 AND id = $2 RETURNING id', [
          ctx.org.id,
          req.params.id,
        ]);
        if (!rows.length) throw notFound('Invitation not found');
        await ctx.audit('invitation.revoked', 'invitation', req.params.id);
      });
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/invitations/accept',
    {
      schema: {
        tags: ['invitations'],
        summary: 'Accept an invitation (must be signed in with the invited email)',
        body: z.object({ token: z.string().min(10).max(200) }),
        response: { 200: membershipSummarySchema },
      },
    },
    async (req) => {
      const userId = requireUser(req);
      const [orgId] = req.body.token.split('.');
      if (!orgId || !z.uuid().safeParse(orgId).success) throw badRequest('Malformed invitation token');

      return db.transaction({ userId, orgId }, async (tx): Promise<MembershipSummary> => {
        const inv = await tx.one<{ id: string; email: string; role: MembershipSummary['role'] }>(
          `SELECT id, email, role FROM invitations
            WHERE token_hash = $1 AND accepted_at IS NULL AND expires_at > now()`,
          [sha256(req.body.token)],
        );
        if (!inv) throw notFound('Invitation not found or expired');
        const user = await tx.one<{ email: string }>('SELECT email FROM users WHERE id = $1', [userId]);
        if (user!.email !== inv.email) throw forbidden(`This invitation was sent to ${inv.email}`);
        const already = await tx.one('SELECT 1 FROM memberships WHERE org_id = $1 AND user_id = $2', [orgId, userId]);
        if (already) throw conflict('You are already a member of this organization');

        await tx.query('INSERT INTO memberships (org_id, user_id, role) VALUES ($1, $2, $3)', [
          orgId,
          userId,
          inv.role,
        ]);
        await tx.query('UPDATE invitations SET accepted_at = now() WHERE id = $1', [inv.id]);
        await tx.query(
          `INSERT INTO audit_log (org_id, actor_id, action, target_type, target_id, metadata)
           VALUES ($1, $2::uuid, 'invitation.accepted', 'user', $2::text, $3)`,
          [orgId, userId, { role: inv.role }],
        );
        const org = await tx.one<{ slug: string; name: string; plan: MembershipSummary['plan'] }>(
          'SELECT slug, name, plan FROM organizations WHERE id = $1',
          [orgId],
        );
        return { orgId, slug: org!.slug, name: org!.name, plan: org!.plan, role: inv.role };
      });
    },
  );
};
