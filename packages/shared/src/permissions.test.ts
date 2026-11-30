import { describe, expect, it } from 'vitest';
import { can, canDeleteTask, canManageMember, PERMISSIONS, ROLES, type Permission, type Role } from './permissions.js';

describe('permission matrix', () => {
  // The full matrix as a readable table: any change to who-can-do-what shows up in review.
  const expected: Record<Role, Permission[]> = {
    owner: [...PERMISSIONS],
    admin: PERMISSIONS.filter((p) => p !== 'org:delete' && p !== 'billing:manage'),
    member: ['org:read', 'member:read', 'project:read', 'task:read', 'task:create', 'task:update', 'project:create'],
    viewer: ['org:read', 'member:read', 'project:read', 'task:read'],
  };

  it.each(ROLES)('%s has exactly the expected permissions', (role) => {
    expect(PERMISSIONS.filter((p) => can(role, p)).sort()).toEqual([...expected[role]].sort());
  });

  it('roles are strictly nested (each role has everything the role below has)', () => {
    for (let i = 1; i < ROLES.length; i++) {
      for (const p of PERMISSIONS) if (can(ROLES[i]!, p)) expect(can(ROLES[i - 1]!, p)).toBe(true);
    }
  });

  it('denies everything without a role', () => {
    expect(PERMISSIONS.some((p) => can(undefined, p))).toBe(false);
  });
});

describe('member management rules', () => {
  it.each([
    ['owner', 'admin', 'member', true],
    ['owner', 'owner', 'admin', true],
    ['admin', 'member', 'admin', true],
    ['admin', 'owner', 'member', false], // can't touch the owner
    ['admin', 'member', 'owner', false], // can't create owners
    ['admin', 'admin', 'viewer', true],
    ['member', 'viewer', 'member', false], // no permission at all
  ] as const)('%s acting on %s (-> %s): %s', (actor, target, newRole, allowed) => {
    expect(canManageMember(actor, target, newRole)).toBe(allowed);
  });
});

describe('task deletion', () => {
  it('lets members delete their own tasks only, managers any task', () => {
    expect(canDeleteTask('member', 'u1', { createdBy: 'u1' })).toBe(true);
    expect(canDeleteTask('member', 'u1', { createdBy: 'u2' })).toBe(false);
    expect(canDeleteTask('admin', 'u1', { createdBy: 'u2' })).toBe(true);
    expect(canDeleteTask('viewer', 'u1', { createdBy: 'u1' })).toBe(false);
  });
});
