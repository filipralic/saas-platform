import type { FastifyRequest } from 'fastify';
import { can, PLANS, type Permission, type Plan, type Role } from '@saas/shared';
import type { Database, Tx } from '../db/database.js';
import { forbidden, notFound } from './problems.js';
import { requireUser } from './session.js';

export interface TenantContext {
  tx: Tx;
  userId: string;
  role: Role;
  org: { id: string; slug: string; name: string; plan: Plan; createdAt: Date };
  limits: (typeof PLANS)[Plan];
  /** Append to the tenant's audit log, inside the same transaction as the change itself. */
  audit: (
    action: string,
    targetType: string,
    targetId: string | null,
    metadata?: Record<string, unknown>,
  ) => Promise<void>;
}

/**
 * Tenant resolution + authorization for every /orgs/:slug/* route:
 *
 *   1. require a session;
 *   2. resolve the org by slug JOINED with the caller's membership - non-members get 404,
 *      so the API never confirms that another tenant exists;
 *   3. pin the transaction to that tenant (RLS context);
 *   4. check the role-based permission -> 403 (a member knows the org exists).
 *
 * The handler then runs inside the same tenant-scoped transaction.
 */
export const withTenant = <T>(
  db: Database,
  req: FastifyRequest,
  permission: Permission,
  work: (ctx: TenantContext) => Promise<T>,
): Promise<T> => {
  const userId = requireUser(req);
  const { slug } = req.params as { slug: string };

  return db.transaction({ userId }, async (tx) => {
    const row = await tx.one<{ id: string; slug: string; name: string; plan: Plan; created_at: Date; role: Role }>(
      `SELECT o.id, o.slug, o.name, o.plan, o.created_at, m.role
         FROM organizations o
         JOIN memberships m ON m.org_id = o.id AND m.user_id = $2
        WHERE o.slug = $1`,
      [slug, userId],
    );
    if (!row) throw notFound('Organization not found');
    await tx.setOrg(row.id);

    if (!can(row.role, permission)) {
      throw forbidden(`Your role (${row.role}) does not have the "${permission}" permission`);
    }

    return work({
      tx,
      userId,
      role: row.role,
      org: { id: row.id, slug: row.slug, name: row.name, plan: row.plan, createdAt: row.created_at },
      limits: PLANS[row.plan],
      audit: async (action, targetType, targetId, metadata = {}) => {
        await tx.query(
          `INSERT INTO audit_log (org_id, actor_id, action, target_type, target_id, metadata)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [row.id, userId, action, targetType, targetId, metadata],
        );
      },
    });
  });
};
