import { auditEntrySchema, pageOf } from '@saas/shared';
import type { FastifyPluginAsyncZod } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { decodeCursor, pageFrom } from '../http/pagination.js';
import { withTenant } from '../http/tenant.js';
import type { Deps } from './deps.js';
import { toAuditEntry } from './mappers.js';

export const auditRoutes: FastifyPluginAsyncZod<Deps> = async (app, { db }) => {
  app.get(
    '/orgs/:slug/audit-log',
    {
      schema: {
        tags: ['audit'],
        summary: 'Audit log of administrative actions (newest first)',
        params: z.object({ slug: z.string() }),
        querystring: z.object({
          limit: z.coerce.number().int().min(1).max(100).default(25),
          cursor: z.string().optional(),
        }),
        response: { 200: pageOf(auditEntrySchema) },
      },
    },
    (req) =>
      withTenant(db, req, 'audit:read', async ({ tx, org }) => {
        const cursor = decodeCursor(req.query.cursor);
        const rows = await tx.query<Parameters<typeof toAuditEntry>[0] & { created_at: Date; id: string }>(
          `SELECT a.id, a.actor_id, u.name AS actor_name, a.action, a.target_type, a.target_id, a.metadata, a.created_at
             FROM audit_log a LEFT JOIN users u ON u.id = a.actor_id
            WHERE a.org_id = $1 ${cursor ? 'AND (a.created_at, a.id) < ($3::timestamptz, $4::uuid)' : ''}
            ORDER BY a.created_at DESC, a.id DESC
            LIMIT $2`,
          cursor ? [org.id, req.query.limit + 1, cursor.createdAt, cursor.id] : [org.id, req.query.limit + 1],
        );
        return pageFrom(rows, req.query.limit, toAuditEntry);
      }),
  );
};
