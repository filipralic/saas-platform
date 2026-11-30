/**
 * Role-based access control - the SINGLE source of truth, imported by both the API (to enforce)
 * and the web app (to decide what to show). They can never drift apart.
 */

export const ROLES = ['owner', 'admin', 'member', 'viewer'] as const;
export type Role = (typeof ROLES)[number];

export const PERMISSIONS = [
  'org:read',
  'org:update',
  'org:delete',
  'billing:manage',
  'member:read',
  'member:invite',
  'member:update-role',
  'member:remove',
  'project:read',
  'project:create',
  'project:update',
  'project:delete',
  'task:read',
  'task:create',
  'task:update',
  'task:delete',
  'audit:read',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

const READ: Permission[] = ['org:read', 'member:read', 'project:read', 'task:read'];
const CONTRIBUTE: Permission[] = [...READ, 'task:create', 'task:update', 'project:create'];
const MANAGE: Permission[] = [
  ...CONTRIBUTE,
  'org:update',
  'member:invite',
  'member:update-role',
  'member:remove',
  'project:update',
  'project:delete',
  'task:delete',
  'audit:read',
];

export const ROLE_PERMISSIONS: Record<Role, ReadonlySet<Permission>> = {
  owner: new Set(PERMISSIONS),
  admin: new Set(MANAGE),
  member: new Set(CONTRIBUTE),
  viewer: new Set(READ),
};

export const can = (role: Role | undefined | null, permission: Permission): boolean =>
  !!role && ROLE_PERMISSIONS[role].has(permission);

/** Higher rank = more privileged. */
export const ROLE_RANK: Record<Role, number> = { owner: 3, admin: 2, member: 1, viewer: 0 };

/**
 * Rules for changing someone's role or removing them, beyond the plain permission:
 *  - you can't act on someone with a HIGHER role than yours (an admin can't demote the owner);
 *  - you can't grant a role higher than your own (an admin can't create owners);
 *  - only owners can manage other owners.
 */
export const canManageMember = (actor: Role, target: Role, newRole?: Role): boolean => {
  if (!can(actor, 'member:update-role') && !can(actor, 'member:remove')) return false;
  if (ROLE_RANK[target] > ROLE_RANK[actor]) return false;
  if (target === 'owner' && actor !== 'owner') return false;
  if (newRole && ROLE_RANK[newRole] > ROLE_RANK[actor]) return false;
  return true;
};

/** Members may delete tasks they created; managers may delete any task. */
export const canDeleteTask = (role: Role, userId: string, task: { createdBy: string }): boolean =>
  can(role, 'task:delete') || (can(role, 'task:create') && task.createdBy === userId);
