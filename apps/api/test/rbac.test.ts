import { describe, expect, it } from 'vitest';
import { addMember, createOrg, signUp, useTestApp, type Client } from './helpers.js';

describe('role-based permissions (enforced by the API, not just hidden in the UI)', () => {
  const ctx = useTestApp();
  type Roles = Record<'owner' | 'admin' | 'member' | 'viewer', Client>;

  let orgSeq = 0;
  const setup = async () => {
    const slug = `org-${++orgSeq}`;
    const owner = await signUp(ctx.app, 'Owner');
    await createOrg(owner, slug);
    const users = { owner } as Roles;
    for (const role of ['admin', 'member', 'viewer'] as const) {
      users[role] = await signUp(ctx.app, role);
      await addMember(owner, slug, users[role], role);
    }
    const project = (await owner.call('POST', `/orgs/${slug}/projects`, { name: 'P' })).body;
    return { users, project, slug };
  };

  // [action, expected status for owner, admin, member, viewer]
  const matrix: [string, (c: Client, p: { id: string }, s: string) => ReturnType<Client['call']>, number[]][] = [
    ['read projects', (c, _p, s) => c.call('GET', `/orgs/${s}/projects`), [200, 200, 200, 200]],
    ['create project', (c, _p, s) => c.call('POST', `/orgs/${s}/projects`, { name: 'new' }), [201, 201, 201, 403]],
    [
      'rename project',
      (c, p, s) => c.call('PATCH', `/orgs/${s}/projects/${p.id}`, { name: 'x' }),
      [200, 200, 403, 403],
    ],
    [
      'create task',
      (c, p, s) => c.call('POST', `/orgs/${s}/projects/${p.id}/tasks`, { title: 't' }),
      [201, 201, 201, 403],
    ],
    ['list members', (c, _p, s) => c.call('GET', `/orgs/${s}/members`), [200, 200, 200, 200]],
    [
      'invite member',
      (c, _p, s) => c.call('POST', `/orgs/${s}/invitations`, { email: `x${Math.random()}@t.dev`, role: 'viewer' }),
      [201, 201, 403, 403],
    ],
    ['read audit log', (c, _p, s) => c.call('GET', `/orgs/${s}/audit-log`), [200, 200, 403, 403]],
    ['rename org', (c, _p, s) => c.call('PATCH', `/orgs/${s}`, { name: 'Acme 2' }), [200, 200, 403, 403]],
    ['change plan', (c, _p, s) => c.call('PUT', `/orgs/${s}/plan`, { plan: 'pro' }), [200, 403, 403, 403]],
    ['delete project', (c, p, s) => c.call('DELETE', `/orgs/${s}/projects/${p.id}`), [204, 204, 403, 403]],
  ];

  it.each(matrix)('%s', async (_name, action, expected) => {
    for (const [i, role] of (['owner', 'admin', 'member', 'viewer'] as const).entries()) {
      const { users, project, slug } = await setup();
      const res = await action(users[role], project, slug);
      expect({ role, status: res.status }).toEqual({ role, status: expected[i] });
    }
  });

  it('returns a descriptive problem+json body on 403', async () => {
    const { users, slug } = await setup();
    const res = await users.viewer.call('POST', `/orgs/${slug}/projects`, { name: 'nope' });
    expect(res.headers['content-type']).toContain('application/problem+json');
    expect(res.body).toMatchObject({
      status: 403,
      title: 'Forbidden',
      detail: expect.stringContaining('project:create'),
    });
  });

  describe('task ownership', () => {
    it("members can delete their own tasks but not other people's", async () => {
      const { users, project, slug } = await setup();
      const own = (await users.member.call('POST', `/orgs/${slug}/projects/${project.id}/tasks`, { title: 'mine' }))
        .body;
      const theirs = (await users.admin.call('POST', `/orgs/${slug}/projects/${project.id}/tasks`, { title: 'theirs' }))
        .body;
      expect((await users.member.call('DELETE', `/orgs/${slug}/tasks/${theirs.id}`)).status).toBe(403);
      expect((await users.member.call('DELETE', `/orgs/${slug}/tasks/${own.id}`)).status).toBe(204);
      expect((await users.admin.call('DELETE', `/orgs/${slug}/tasks/${theirs.id}`)).status).toBe(204);
    });
  });

  describe('member management hierarchy', () => {
    it('admins cannot demote or remove the owner, nor create owners', async () => {
      const { users, slug } = await setup();
      expect(
        (await users.admin.call('PATCH', `/orgs/${slug}/members/${users.owner.userId}`, { role: 'member' })).status,
      ).toBe(403);
      expect((await users.admin.call('DELETE', `/orgs/${slug}/members/${users.owner.userId}`)).status).toBe(403);
      expect(
        (await users.admin.call('PATCH', `/orgs/${slug}/members/${users.member.userId}`, { role: 'owner' })).status,
      ).toBe(403);
      expect(
        (await users.admin.call('POST', `/orgs/${slug}/invitations`, { email: 'boss@t.dev', role: 'admin' })).status,
      ).toBe(201);
    });

    it('admins can manage members below them', async () => {
      const { users, slug } = await setup();
      const res = await users.admin.call('PATCH', `/orgs/${slug}/members/${users.viewer.userId}`, { role: 'member' });
      expect(res).toMatchObject({ status: 200, body: { role: 'member' } });
      expect((await users.admin.call('DELETE', `/orgs/${slug}/members/${users.member.userId}`)).status).toBe(204);
    });

    it('the last owner cannot leave or be demoted; ownership can be transferred first', async () => {
      const { users, slug } = await setup();
      expect((await users.owner.call('DELETE', `/orgs/${slug}/members/${users.owner.userId}`)).status).toBe(409);
      expect(
        (await users.owner.call('PATCH', `/orgs/${slug}/members/${users.owner.userId}`, { role: 'admin' })).status,
      ).toBe(409);
      expect(
        (await users.owner.call('PATCH', `/orgs/${slug}/members/${users.admin.userId}`, { role: 'owner' })).status,
      ).toBe(200);
      expect((await users.owner.call('DELETE', `/orgs/${slug}/members/${users.owner.userId}`)).status).toBe(204);
    });

    it('any member may leave on their own', async () => {
      const { users, slug } = await setup();
      expect((await users.viewer.call('DELETE', `/orgs/${slug}/members/${users.viewer.userId}`)).status).toBe(204);
      expect((await users.viewer.call('GET', `/orgs/${slug}`)).status).toBe(404); // gone
    });
  });
});
