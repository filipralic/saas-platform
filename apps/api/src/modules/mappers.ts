import type { AuditEntry, Invitation, Member, Project, Task } from '@saas/shared';

/** DB rows (snake_case, Date objects) -> API shapes (camelCase, ISO strings). */
const iso = (d: Date) => d.toISOString();

export const toProject = (r: {
  id: string;
  name: string;
  description: string;
  created_by: string;
  created_at: Date;
  todo?: number;
  in_progress?: number;
  done?: number;
}): Project => ({
  id: r.id,
  name: r.name,
  description: r.description,
  createdBy: r.created_by,
  createdAt: iso(r.created_at),
  taskCounts: { todo: r.todo ?? 0, in_progress: r.in_progress ?? 0, done: r.done ?? 0 },
});

export interface TaskRow {
  id: string;
  project_id: string;
  title: string;
  description: string;
  status: Task['status'];
  priority: Task['priority'];
  assignee_id: string | null;
  created_by: string;
  created_at: Date;
  updated_at: Date;
}
export const toTask = (r: TaskRow): Task => ({
  id: r.id,
  projectId: r.project_id,
  title: r.title,
  description: r.description,
  status: r.status,
  priority: r.priority,
  assigneeId: r.assignee_id,
  createdBy: r.created_by,
  createdAt: iso(r.created_at),
  updatedAt: iso(r.updated_at),
});

export const toMember = (r: {
  user_id: string;
  email: string;
  name: string;
  role: Member['role'];
  created_at: Date;
}): Member => ({
  userId: r.user_id,
  email: r.email,
  name: r.name,
  role: r.role,
  joinedAt: iso(r.created_at),
});

export const toInvitation = (
  r: { id: string; email: string; role: Invitation['role']; expires_at: Date; created_at: Date },
  token?: string,
): Invitation => ({
  id: r.id,
  email: r.email,
  role: r.role,
  expiresAt: iso(r.expires_at),
  createdAt: iso(r.created_at),
  ...(token ? { token } : {}),
});

export const toAuditEntry = (r: {
  id: string;
  actor_id: string | null;
  actor_name: string | null;
  action: string;
  target_type: string;
  target_id: string | null;
  metadata: Record<string, unknown>;
  created_at: Date;
}): AuditEntry => ({
  id: r.id,
  actorId: r.actor_id,
  actorName: r.actor_name,
  action: r.action,
  targetType: r.target_type,
  targetId: r.target_id,
  metadata: r.metadata,
  createdAt: iso(r.created_at),
});
