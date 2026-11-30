import { z } from 'zod';
import { ROLES } from './permissions.js';

/**
 * API contract shared by server (request validation + OpenAPI generation) and client
 * (form validation + typed responses).
 */

const slug = z
  .string()
  .min(3)
  .max(40)
  .regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, 'lowercase letters, digits and single dashes');

export const roleSchema = z.enum(ROLES);
export const planSchema = z.enum(['free', 'pro']);
export const taskStatusSchema = z.enum(['todo', 'in_progress', 'done']);
export const taskPrioritySchema = z.enum(['low', 'medium', 'high']);

// ---------- auth ----------
export const signupSchema = z.object({
  email: z.email().max(254),
  name: z.string().trim().min(1).max(80),
  password: z.string().min(8, 'at least 8 characters').max(72),
});
export const loginSchema = z.object({ email: z.email(), password: z.string().min(1).max(72) });

export const userSchema = z.object({ id: z.uuid(), email: z.string(), name: z.string() });
export const membershipSummarySchema = z.object({
  orgId: z.uuid(),
  slug: z.string(),
  name: z.string(),
  role: roleSchema,
  plan: planSchema,
});
export const meSchema = z.object({ user: userSchema, memberships: z.array(membershipSummarySchema) });

// ---------- organizations ----------
export const createOrgSchema = z.object({ name: z.string().trim().min(2).max(80), slug });
export const updateOrgSchema = z.object({ name: z.string().trim().min(2).max(80) });
export const orgSchema = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  plan: planSchema,
  createdAt: z.string(),
  usage: z.object({ projects: z.number(), members: z.number() }),
  limits: z.object({ maxProjects: z.number(), maxMembers: z.number() }),
});

// ---------- members & invitations ----------
export const memberSchema = z.object({
  userId: z.uuid(),
  email: z.string(),
  name: z.string(),
  role: roleSchema,
  joinedAt: z.string(),
});
export const inviteSchema = z.object({ email: z.email(), role: roleSchema.exclude(['owner']) });
export const invitationSchema = z.object({
  id: z.uuid(),
  email: z.string(),
  role: roleSchema,
  token: z.string().optional(),
  expiresAt: z.string(),
  createdAt: z.string(),
});
export const updateMemberRoleSchema = z.object({ role: roleSchema });

// ---------- projects ----------
export const createProjectSchema = z.object({
  name: z.string().trim().min(1).max(100),
  description: z.string().trim().max(1000).default(''),
});
export const updateProjectSchema = createProjectSchema.partial();
export const projectSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string(),
  createdBy: z.uuid(),
  createdAt: z.string(),
  taskCounts: z.object({ todo: z.number(), in_progress: z.number(), done: z.number() }),
});

// ---------- tasks ----------
export const createTaskSchema = z.object({
  title: z.string().trim().min(1).max(200),
  description: z.string().trim().max(5000).default(''),
  status: taskStatusSchema.default('todo'),
  priority: taskPrioritySchema.default('medium'),
  assigneeId: z.uuid().nullable().default(null),
});
export const updateTaskSchema = createTaskSchema.partial();
export const taskSchema = z.object({
  id: z.uuid(),
  projectId: z.uuid(),
  title: z.string(),
  description: z.string(),
  status: taskStatusSchema,
  priority: taskPrioritySchema,
  assigneeId: z.uuid().nullable(),
  createdBy: z.uuid(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export const listTasksQuerySchema = z.object({
  status: taskStatusSchema.optional(),
  assigneeId: z.uuid().optional(),
  q: z.string().trim().max(100).optional(),
  /** Keyset (cursor) pagination needs a stable, unique ordering, so only createdAt is offered. */
  sort: z.enum(['createdAt', '-createdAt']).default('-createdAt'),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  cursor: z.string().optional(),
});

// ---------- audit ----------
export const auditEntrySchema = z.object({
  id: z.uuid(),
  actorId: z.uuid().nullable(),
  actorName: z.string().nullable(),
  action: z.string(),
  targetType: z.string(),
  targetId: z.string().nullable(),
  metadata: z.record(z.string(), z.unknown()),
  createdAt: z.string(),
});

// ---------- common ----------
export const pageOf = <T extends z.ZodType>(item: T) =>
  z.object({ items: z.array(item), nextCursor: z.string().nullable() });

/** RFC 9457 problem details - the error shape of every non-2xx response. */
export const problemSchema = z.object({
  type: z.string(),
  title: z.string(),
  status: z.number(),
  detail: z.string().optional(),
  errors: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
});

export type Signup = z.infer<typeof signupSchema>;
export type Login = z.infer<typeof loginSchema>;
export type User = z.infer<typeof userSchema>;
export type MembershipSummary = z.infer<typeof membershipSummarySchema>;
export type Me = z.infer<typeof meSchema>;
export type CreateOrg = z.infer<typeof createOrgSchema>;
export type Org = z.infer<typeof orgSchema>;
export type Member = z.infer<typeof memberSchema>;
export type Invite = z.infer<typeof inviteSchema>;
export type Invitation = z.infer<typeof invitationSchema>;
export type CreateProject = z.input<typeof createProjectSchema>;
export type Project = z.infer<typeof projectSchema>;
export type CreateTask = z.input<typeof createTaskSchema>;
export type UpdateTask = z.input<typeof updateTaskSchema>;
export type Task = z.infer<typeof taskSchema>;
export type TaskStatus = z.infer<typeof taskStatusSchema>;
export type TaskPriority = z.infer<typeof taskPrioritySchema>;
export type ListTasksQuery = z.input<typeof listTasksQuerySchema>;
export type AuditEntry = z.infer<typeof auditEntrySchema>;
export type Problem = z.infer<typeof problemSchema>;
export type Page<T> = { items: T[]; nextCursor: string | null };
