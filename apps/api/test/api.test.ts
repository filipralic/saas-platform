import { describe, expect, it } from 'vitest';
import { addMember, createOrg, signUp, useTestApp } from './helpers.js';

describe('REST API', () => {
  const ctx = useTestApp();

  describe('authentication', () => {
    it('signs up, sets an httpOnly SameSite cookie, and never returns the password hash', async () => {
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/signup',
        payload: { email: 'Ann@Test.dev', name: 'Ann', password: 'Password123!' },
      });
      expect(res.statusCode).toBe(201);
      const cookie = String(res.headers['set-cookie']);
      expect(cookie).toMatch(/HttpOnly/i);
      expect(cookie).toMatch(/SameSite=Lax/i);
      expect(res.json().user).toEqual({ id: expect.any(String), email: 'ann@test.dev', name: 'Ann' });
      expect(res.body).not.toContain('password');
    });

    it('logs in, rejects bad credentials uniformly, and logs out', async () => {
      const u = await signUp(ctx.app, 'Ben');
      const ok = await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/login',
        payload: { email: u.email, password: 'Password123!' },
      });
      expect(ok.statusCode).toBe(200);
      for (const payload of [
        { email: u.email, password: 'wrong' },
        { email: 'nobody@test.dev', password: 'Password123!' },
      ]) {
        const bad = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload });
        expect(bad.json()).toMatchObject({ status: 401, detail: 'Invalid email or password' });
      }
      const out = await u.call('POST', '/auth/logout', {});
      expect(out.status).toBe(204);
      expect(String(out.headers['set-cookie'])).toMatch(/sid=;/);
    });

    it('rejects duplicate emails (409) and unauthenticated access (401)', async () => {
      const u = await signUp(ctx.app, 'Cat');
      const dup = await ctx.app.inject({
        method: 'POST',
        url: '/api/auth/signup',
        payload: { email: u.email, name: 'X', password: 'Password123!' },
      });
      expect(dup.statusCode).toBe(409);
      expect((await ctx.app.inject({ method: 'GET', url: '/api/me' })).statusCode).toBe(401);
    });

    it('blocks CSRF-style form posts: state-changing requests must be JSON (415)', async () => {
      const u = await signUp(ctx.app, 'Dan');
      const res = await ctx.app.inject({
        method: 'POST',
        url: '/api/orgs',
        headers: { cookie: u.cookie, 'content-type': 'application/x-www-form-urlencoded' },
        payload: 'name=Evil&slug=evil',
      });
      expect(res.statusCode).toBe(415);
    });
  });

  describe('validation & errors', () => {
    it('returns RFC 9457 problem details with field errors', async () => {
      const u = await signUp(ctx.app, 'Eve');
      const res = await u.call('POST', '/orgs', { name: 'X', slug: 'Not A Slug!' });
      expect(res.status).toBe(400);
      expect(res.headers['content-type']).toContain('application/problem+json');
      expect(res.body).toMatchObject({ type: expect.stringContaining('validation-error'), status: 400 });
      expect(res.body.errors.map((e: { path: string }) => e.path)).toEqual(expect.arrayContaining(['name', 'slug']));
    });

    it('rejects a taken org slug with 409', async () => {
      const a = await signUp(ctx.app, 'Fay');
      const b = await signUp(ctx.app, 'Gus');
      await createOrg(a, 'taken');
      expect((await b.call('POST', '/orgs', { name: 'Other', slug: 'taken' })).status).toBe(409);
    });
  });

  describe('invitations', () => {
    it('lets the invited user join with the invited role', async () => {
      const owner = await signUp(ctx.app, 'Hal');
      const guest = await signUp(ctx.app, 'Ivy');
      await createOrg(owner, 'acme');
      const inv = await owner.call('POST', '/orgs/acme/invitations', { email: guest.email, role: 'member' });
      expect(inv.status).toBe(201);
      expect(inv.body.token).toMatch(/^[0-9a-f-]{36}\./);
      expect((await owner.call('GET', '/orgs/acme/invitations')).body[0]).not.toHaveProperty('token');

      const acc = await guest.call('POST', '/invitations/accept', { token: inv.body.token });
      expect(acc.body).toMatchObject({ slug: 'acme', role: 'member' });
      expect((await guest.call('POST', '/invitations/accept', { token: inv.body.token })).status).toBe(404); // single use
    });

    it('only the invited email can accept', async () => {
      const owner = await signUp(ctx.app, 'Jon');
      const other = await signUp(ctx.app, 'Kim');
      await createOrg(owner, 'acme');
      const inv = await owner.call('POST', '/orgs/acme/invitations', {
        email: 'someone-else@test.dev',
        role: 'viewer',
      });
      expect((await other.call('POST', '/invitations/accept', { token: inv.body.token })).status).toBe(403);
    });

    it('rejects tampered tokens', async () => {
      const owner = await signUp(ctx.app, 'Lea');
      const guest = await signUp(ctx.app, 'Max');
      await createOrg(owner, 'acme');
      const inv = await owner.call('POST', '/orgs/acme/invitations', { email: guest.email, role: 'viewer' });
      const [orgId] = inv.body.token.split('.');
      expect((await guest.call('POST', '/invitations/accept', { token: `${orgId}.forged-secret-value` })).status).toBe(
        404,
      );
      expect((await guest.call('POST', '/invitations/accept', { token: 'not-a-uuid.secret-value' })).status).toBe(400);
    });
  });

  describe('subscription plan limits', () => {
    it('enforces the free plan project limit (402) and lifts it after upgrading', async () => {
      const owner = await signUp(ctx.app, 'Ned');
      await createOrg(owner, 'acme');
      for (let i = 0; i < 3; i++)
        expect((await owner.call('POST', '/orgs/acme/projects', { name: `P${i}` })).status).toBe(201);
      const blocked = await owner.call('POST', '/orgs/acme/projects', { name: 'P4' });
      expect(blocked).toMatchObject({ status: 402, body: { type: expect.stringContaining('plan-limit-reached') } });

      const upgraded = await owner.call('PUT', '/orgs/acme/plan', { plan: 'pro' });
      expect(upgraded.body).toMatchObject({ plan: 'pro', limits: { maxProjects: 100 }, usage: { projects: 3 } });
      expect((await owner.call('POST', '/orgs/acme/projects', { name: 'P4' })).status).toBe(201);
      // Can't downgrade while over the free limits.
      expect((await owner.call('PUT', '/orgs/acme/plan', { plan: 'free' })).status).toBe(409);
    });

    it('counts pending invitations toward the member limit', async () => {
      const owner = await signUp(ctx.app, 'Oda');
      await createOrg(owner, 'acme');
      for (let i = 0; i < 4; i++)
        expect(
          (await owner.call('POST', '/orgs/acme/invitations', { email: `p${i}@t.dev`, role: 'viewer' })).status,
        ).toBe(201);
      expect((await owner.call('POST', '/orgs/acme/invitations', { email: 'p5@t.dev', role: 'viewer' })).status).toBe(
        402,
      );
    });
  });

  describe('tasks: filtering & cursor pagination', () => {
    it('pages through results without gaps or duplicates and supports filters', async () => {
      const owner = await signUp(ctx.app, 'Pat');
      await createOrg(owner, 'acme');
      const project = (await owner.call('POST', '/orgs/acme/projects', { name: 'P' })).body;
      for (let i = 0; i < 7; i++) {
        await owner.call('POST', `/orgs/acme/projects/${project.id}/tasks`, {
          title: `Task ${i}`,
          status: i % 2 ? 'done' : 'todo',
        });
      }
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const res = await owner.call(
          'GET',
          `/orgs/acme/projects/${project.id}/tasks?limit=3${cursor ? `&cursor=${cursor}` : ''}`,
        );
        seen.push(...res.body.items.map((t: { title: string }) => t.title));
        cursor = res.body.nextCursor;
        pages++;
      } while (cursor);
      expect(pages).toBe(3);
      expect(seen).toEqual(['Task 6', 'Task 5', 'Task 4', 'Task 3', 'Task 2', 'Task 1', 'Task 0']);

      const done = await owner.call('GET', `/orgs/acme/projects/${project.id}/tasks?status=done`);
      expect(done.body.items).toHaveLength(3);
      const search = await owner.call('GET', `/orgs/acme/projects/${project.id}/tasks?q=task%205`);
      expect(search.body.items.map((t: { title: string }) => t.title)).toEqual(['Task 5']);
      expect((await owner.call('GET', `/orgs/acme/projects/${project.id}/tasks?cursor=garbage`)).status).toBe(400);
    });

    it('reports task counts per status on projects', async () => {
      const owner = await signUp(ctx.app, 'Quin');
      await createOrg(owner, 'acme');
      const project = (await owner.call('POST', '/orgs/acme/projects', { name: 'P' })).body;
      await owner.call('POST', `/orgs/acme/projects/${project.id}/tasks`, { title: 'a', status: 'done' });
      await owner.call('POST', `/orgs/acme/projects/${project.id}/tasks`, { title: 'b' });
      const res = await owner.call('GET', `/orgs/acme/projects/${project.id}`);
      expect(res.body.taskCounts).toEqual({ todo: 1, in_progress: 0, done: 1 });
    });
  });

  describe('audit log', () => {
    it('records administrative actions with the actor, newest first', async () => {
      const owner = await signUp(ctx.app, 'Ray');
      const guest = await signUp(ctx.app, 'Sue');
      await createOrg(owner, 'acme');
      await addMember(owner, 'acme', guest, 'viewer');
      await owner.call('PATCH', `/orgs/acme/members/${guest.userId}`, { role: 'member' });
      const log = (await owner.call('GET', '/orgs/acme/audit-log')).body.items;
      expect(log.map((e: { action: string }) => e.action)).toEqual([
        'member.role_changed',
        'invitation.accepted',
        'member.invited',
        'org.created',
      ]);
      expect(log[0]).toMatchObject({ actorName: 'Ray', metadata: { from: 'viewer', to: 'member' } });
    });
  });

  describe('OpenAPI', () => {
    it('publishes an OpenAPI document generated from the shared Zod schemas', async () => {
      const res = await ctx.app.inject({ method: 'GET', url: '/api/docs/json' });
      const doc = res.json();
      expect(doc.openapi).toMatch(/^3\./);
      expect(doc.servers).toEqual([{ url: '/api' }]);
      expect(Object.keys(doc.paths)).toEqual(expect.arrayContaining(['/orgs/{slug}/projects', '/invitations/accept']));
    });
  });
});
