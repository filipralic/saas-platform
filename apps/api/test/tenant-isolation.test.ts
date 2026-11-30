import { describe, expect, it } from 'vitest';
import { addMember, createOrg, signUp, useTestApp } from './helpers.js';

describe('multi-tenant isolation', () => {
  const ctx = useTestApp();

  const setup = async () => {
    const alice = await signUp(ctx.app, 'Alice');
    const bob = await signUp(ctx.app, 'Bob');
    const acme = await createOrg(alice, 'acme');
    const globex = await createOrg(bob, 'globex');
    const acmeProject = (await alice.call('POST', '/orgs/acme/projects', { name: 'Acme secret' })).body;
    const globexProject = (await bob.call('POST', '/orgs/globex/projects', { name: 'Globex secret' })).body;
    const globexTask = (
      await bob.call('POST', `/orgs/globex/projects/${globexProject.id}/tasks`, { title: 'Globex task' })
    ).body;
    return { alice, bob, acme, globex, acmeProject, globexProject, globexTask };
  };

  describe('API layer', () => {
    it("returns 404 (not 403) for another tenant's org, so its existence isn't revealed", async () => {
      const { alice } = await setup();
      for (const path of ['/orgs/globex', '/orgs/globex/projects', '/orgs/globex/members', '/orgs/globex/audit-log']) {
        expect((await alice.call('GET', path)).status).toBe(404);
      }
      expect((await alice.call('GET', '/orgs/does-not-exist')).status).toBe(404);
    });

    it("can't reach another tenant's resources through your own org's URL", async () => {
      const { alice, globexProject, globexTask } = await setup();
      expect((await alice.call('GET', `/orgs/acme/projects/${globexProject.id}`)).status).toBe(404);
      expect((await alice.call('PATCH', `/orgs/acme/tasks/${globexTask.id}`, { title: 'pwned' })).status).toBe(404);
      expect((await alice.call('DELETE', `/orgs/acme/tasks/${globexTask.id}`)).status).toBe(404);
      expect((await alice.call('GET', `/orgs/acme/projects/${globexProject.id}/tasks`)).status).toBe(404);
    });

    it("rejects tasks that reference another tenant's project or user (composite foreign keys)", async () => {
      const { alice, bob, acmeProject, globexProject } = await setup();
      const intoForeignProject = await alice.call('POST', `/orgs/acme/projects/${globexProject.id}/tasks`, {
        title: 'x',
      });
      expect(intoForeignProject.status).toBe(422);
      const assignForeignUser = await alice.call('POST', `/orgs/acme/projects/${acmeProject.id}/tasks`, {
        title: 'x',
        assigneeId: bob.userId,
      });
      expect(assignForeignUser.status).toBe(422);
    });

    it("lists only the caller's own memberships in /me", async () => {
      const { alice, bob } = await setup();
      await addMember(bob, 'globex', alice, 'viewer');
      const me = (await alice.call('GET', '/me')).body;
      expect(me.memberships.map((m: { slug: string; role: string }) => `${m.slug}:${m.role}`).sort()).toEqual([
        'acme:owner',
        'globex:viewer',
      ]);
      expect((await bob.call('GET', '/me')).body.memberships).toHaveLength(1);
    });

    it("a user in two tenants sees each tenant's data only under its own slug", async () => {
      const { alice, bob } = await setup();
      await addMember(bob, 'globex', alice, 'viewer');
      const acmeNames = (await alice.call('GET', '/orgs/acme/projects')).body.map((p: { name: string }) => p.name);
      const globexNames = (await alice.call('GET', '/orgs/globex/projects')).body.map((p: { name: string }) => p.name);
      expect(acmeNames).toEqual(['Acme secret']);
      expect(globexNames).toEqual(['Globex secret']);
    });
  });

  describe('database layer (PostgreSQL row-level security)', () => {
    it("a query WITHOUT any tenant filter still only returns the current tenant's rows", async () => {
      const { acme, globex } = await setup();
      // Simulates a developer forgetting `WHERE org_id = ...`.
      const asAcme = await ctx.db.transaction({ orgId: acme.id }, (tx) =>
        tx.query<{ name: string }>('SELECT name FROM projects'),
      );
      const asGlobex = await ctx.db.transaction({ orgId: globex.id }, (tx) =>
        tx.query<{ name: string }>('SELECT name FROM projects'),
      );
      expect(asAcme.map((r) => r.name)).toEqual(['Acme secret']);
      expect(asGlobex.map((r) => r.name)).toEqual(['Globex secret']);
    });

    it('returns nothing at all when no tenant context is set', async () => {
      await setup();
      const rows = await ctx.db.transaction({}, (tx) => tx.query('SELECT * FROM tasks'));
      expect(rows).toEqual([]);
    });

    it('refuses to write a row into another tenant', async () => {
      const { acme, globex, alice } = await setup();
      const attempt = ctx.db.transaction({ orgId: acme.id }, (tx) =>
        tx.query('INSERT INTO projects (org_id, name, created_by) VALUES ($1, $2, $3)', [
          globex.id,
          'smuggled',
          alice.userId,
        ]),
      );
      await expect(attempt).rejects.toThrow(/row-level security/);
    });

    it('cannot UPDATE or DELETE across tenants even with a matching id', async () => {
      const { acme, globexProject } = await setup();
      const updated = await ctx.db.transaction({ orgId: acme.id }, (tx) =>
        tx.query('UPDATE projects SET name = $2 WHERE id = $1 RETURNING id', [globexProject.id, 'pwned']),
      );
      const deleted = await ctx.db.transaction({ orgId: acme.id }, (tx) =>
        tx.query('DELETE FROM projects WHERE id = $1 RETURNING id', [globexProject.id]),
      );
      expect(updated).toEqual([]);
      expect(deleted).toEqual([]);
    });

    it('keeps the audit log append-only for the application role', async () => {
      const { acme } = await setup();
      const attempt = ctx.db.transaction({ orgId: acme.id }, (tx) =>
        tx.query(`UPDATE audit_log SET action = 'tampered'`),
      );
      await expect(attempt).rejects.toThrow(/permission denied/);
    });

    it('does not leak tenant context between pooled connections (SET LOCAL semantics)', async () => {
      const { acme } = await setup();
      await ctx.db.transaction({ orgId: acme.id }, (tx) => tx.query('SELECT 1'));
      // Run many context-free transactions; each may reuse the connection used above.
      for (let i = 0; i < 10; i++) {
        const leaked = await ctx.db.transaction({}, (tx) => tx.query('SELECT * FROM projects'));
        expect(leaked).toEqual([]);
      }
    });
  });
});
