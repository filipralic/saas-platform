import type {
  AuditEntry,
  CreateOrg,
  CreateProject,
  CreateTask,
  Invitation,
  Invite,
  Login,
  Me,
  Member,
  MembershipSummary,
  Org,
  Page,
  Plan,
  Problem,
  Project,
  Role,
  Signup,
  Task,
  UpdateTask,
} from '@saas/shared';

/** Error carrying the API's RFC 9457 problem details. */
export class ApiError extends Error {
  constructor(readonly problem: Problem) {
    super(problem.detail ?? problem.title);
  }
  get status() {
    return this.problem.status;
  }
}

const request = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
  const res = await fetch(`/api${path}`, {
    method,
    credentials: 'same-origin',
    // The API requires JSON on every state-changing request (CSRF defence), so always send it.
    headers: method === 'GET' ? {} : { 'content-type': 'application/json' },
    body: method === 'GET' ? undefined : JSON.stringify(body ?? {}),
  });
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data ?? { type: 'about:blank', title: res.statusText, status: res.status });
  return data as T;
};

const qs = (params: Record<string, string | number | undefined>) => {
  const s = new URLSearchParams(
    Object.entries(params).filter(([, v]) => v !== undefined && v !== '') as [string, string][],
  ).toString();
  return s ? `?${s}` : '';
};

/** Typed client for every endpoint; request/response types come from @saas/shared. */
export const api = {
  me: () => request<Me>('GET', '/me'),
  signup: (body: Signup) => request<Me>('POST', '/auth/signup', body),
  login: (body: Login) => request<Me>('POST', '/auth/login', body),
  logout: () => request<void>('POST', '/auth/logout'),

  createOrg: (body: CreateOrg) => request<Org>('POST', '/orgs', body),
  org: (slug: string) => request<Org>('GET', `/orgs/${slug}`),
  renameOrg: (slug: string, name: string) => request<Org>('PATCH', `/orgs/${slug}`, { name }),
  changePlan: (slug: string, plan: Plan) => request<Org>('PUT', `/orgs/${slug}/plan`, { plan }),
  deleteOrg: (slug: string) => request<void>('DELETE', `/orgs/${slug}`),

  members: (slug: string) => request<Member[]>('GET', `/orgs/${slug}/members`),
  changeRole: (slug: string, userId: string, role: Role) =>
    request<Member>('PATCH', `/orgs/${slug}/members/${userId}`, { role }),
  removeMember: (slug: string, userId: string) => request<void>('DELETE', `/orgs/${slug}/members/${userId}`),

  invitations: (slug: string) => request<Invitation[]>('GET', `/orgs/${slug}/invitations`),
  invite: (slug: string, body: Invite) => request<Invitation>('POST', `/orgs/${slug}/invitations`, body),
  revokeInvitation: (slug: string, id: string) => request<void>('DELETE', `/orgs/${slug}/invitations/${id}`),
  acceptInvitation: (token: string) => request<MembershipSummary>('POST', '/invitations/accept', { token }),

  projects: (slug: string) => request<Project[]>('GET', `/orgs/${slug}/projects`),
  project: (slug: string, id: string) => request<Project>('GET', `/orgs/${slug}/projects/${id}`),
  createProject: (slug: string, body: CreateProject) => request<Project>('POST', `/orgs/${slug}/projects`, body),
  deleteProject: (slug: string, id: string) => request<void>('DELETE', `/orgs/${slug}/projects/${id}`),

  tasks: (
    slug: string,
    projectId: string,
    params: { q?: string; assigneeId?: string; cursor?: string; limit?: number } = {},
  ) => request<Page<Task>>('GET', `/orgs/${slug}/projects/${projectId}/tasks${qs({ limit: 100, ...params })}`),
  createTask: (slug: string, projectId: string, body: CreateTask) =>
    request<Task>('POST', `/orgs/${slug}/projects/${projectId}/tasks`, body),
  updateTask: (slug: string, id: string, body: UpdateTask) => request<Task>('PATCH', `/orgs/${slug}/tasks/${id}`, body),
  deleteTask: (slug: string, id: string) => request<void>('DELETE', `/orgs/${slug}/tasks/${id}`),

  auditLog: (slug: string, cursor?: string) =>
    request<Page<AuditEntry>>('GET', `/orgs/${slug}/audit-log${qs({ cursor })}`),
};
