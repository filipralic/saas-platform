import type { Task, TaskPriority, TaskStatus } from '@saas/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { Alert, Can, PageHeader, ReadOnlyNotice, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/format';
import { usePermissions } from '../lib/session';

const COLUMNS: { status: TaskStatus; label: string }[] = [
  { status: 'todo', label: 'To do' },
  { status: 'in_progress', label: 'In progress' },
  { status: 'done', label: 'Done' },
];
const PRIORITY_ORDER: Record<TaskPriority, number> = { high: 0, medium: 1, low: 2 };
const PRIORITY_STYLE: Record<TaskPriority, string> = {
  high: 'text-red-600 dark:text-red-400',
  medium: 'text-amber-600 dark:text-amber-400',
  low: 'text-slate-500',
};

export const ProjectPage = () => {
  const { slug = '', projectId = '' } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const perms = usePermissions();
  const [q, setQ] = useState('');
  const [assigneeId, setAssigneeId] = useState('');

  const project = useQuery({ queryKey: ['project', slug, projectId], queryFn: () => api.project(slug, projectId) });
  const members = useQuery({ queryKey: ['members', slug], queryFn: () => api.members(slug) });
  const tasks = useQuery({
    queryKey: ['tasks', slug, projectId, q, assigneeId],
    queryFn: () => api.tasks(slug, projectId, { q, assigneeId }),
  });
  const nameOf = (id: string | null) => members.data?.find((m) => m.userId === id)?.name ?? 'Unassigned';

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['tasks', slug, projectId] });
    void qc.invalidateQueries({ queryKey: ['project', slug, projectId] });
  };
  const create = useMutation({
    mutationFn: (body: { title: string; priority: TaskPriority; assigneeId: string | null }) =>
      api.createTask(slug, projectId, body),
    onSuccess: refresh,
  });
  const update = useMutation({
    mutationFn: ({ id, ...body }: { id: string; status?: TaskStatus; assigneeId?: string | null }) =>
      api.updateTask(slug, id, body),
    onSuccess: refresh,
  });
  const remove = useMutation({ mutationFn: (id: string) => api.deleteTask(slug, id), onSuccess: refresh });
  const removeProject = useMutation({
    mutationFn: () => api.deleteProject(slug, projectId),
    onSuccess: () => navigate(`/o/${slug}/projects`),
  });

  const onCreate = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    create.mutate(
      {
        title: String(f.get('title')),
        priority: f.get('priority') as TaskPriority,
        assigneeId: (f.get('assigneeId') as string) || null,
      },
      { onSuccess: () => form.reset() },
    );
  };

  if (project.isLoading) return <Spinner />;
  if (project.error) return <Alert>{errorMessage(project.error)}</Alert>;
  const error = create.error ?? update.error ?? remove.error ?? removeProject.error;

  return (
    <>
      <PageHeader
        title={project.data!.name}
        subtitle={project.data!.description}
        actions={
          <Can permission="project:delete">
            <button
              className="btn-danger"
              onClick={() => confirm(`Delete "${project.data!.name}" and all its tasks?`) && removeProject.mutate()}
            >
              Delete project
            </button>
          </Can>
        }
      />
      {error && (
        <div className="mb-4">
          <Alert>{errorMessage(error)}</Alert>
        </div>
      )}

      <div className="mb-4 flex flex-wrap gap-2">
        <input
          className="input max-w-xs"
          placeholder="Search tasks…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          aria-label="Search tasks"
        />
        <select
          className="input max-w-xs"
          value={assigneeId}
          onChange={(e) => setAssigneeId(e.target.value)}
          aria-label="Filter by assignee"
        >
          <option value="">Everyone</option>
          {members.data?.map((m) => (
            <option key={m.userId} value={m.userId}>
              {m.name}
            </option>
          ))}
        </select>
      </div>

      <Can
        permission="task:create"
        fallback={
          <div className="mb-4">
            <ReadOnlyNotice action="create or edit tasks" />
          </div>
        }
      >
        <form onSubmit={onCreate} className="card mb-6 grid gap-2 p-3 sm:grid-cols-[1fr_auto_auto_auto]">
          <input name="title" required placeholder="New task title" className="input" aria-label="Task title" />
          <select name="priority" className="input" defaultValue="medium" aria-label="Priority">
            <option value="high">High</option>
            <option value="medium">Medium</option>
            <option value="low">Low</option>
          </select>
          <select name="assigneeId" className="input" aria-label="Assignee">
            <option value="">Unassigned</option>
            {members.data?.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.name}
              </option>
            ))}
          </select>
          <button className="btn-primary">Add task</button>
        </form>
      </Can>

      <div className="grid gap-4 lg:grid-cols-3">
        {COLUMNS.map((col) => {
          const items = (tasks.data?.items ?? [])
            .filter((t) => t.status === col.status)
            .sort((a, b) => PRIORITY_ORDER[a.priority] - PRIORITY_ORDER[b.priority]);
          return (
            <section
              key={col.status}
              aria-label={col.label}
              className="rounded-xl bg-slate-100 p-3 dark:bg-slate-900/60"
            >
              <h2 className="mb-3 flex items-center justify-between text-sm font-medium">
                {col.label} <span className="text-xs text-slate-500">{items.length}</span>
              </h2>
              <ul className="space-y-2">
                {items.map((t) => (
                  <TaskCard
                    key={t.id}
                    task={t}
                    assignee={nameOf(t.assigneeId)}
                    canEdit={perms.can('task:update')}
                    canDelete={perms.canDeleteTask(t)}
                    onMove={(status) => update.mutate({ id: t.id, status })}
                    onDelete={() => remove.mutate(t.id)}
                  />
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    </>
  );
};

const TaskCard = ({
  task,
  assignee,
  canEdit,
  canDelete,
  onMove,
  onDelete,
}: {
  task: Task;
  assignee: string;
  canEdit: boolean;
  canDelete: boolean;
  onMove: (s: TaskStatus) => void;
  onDelete: () => void;
}) => (
  <li className="card p-3 text-sm">
    <div className="font-medium">{task.title}</div>
    <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
      <span className={`font-medium capitalize ${PRIORITY_STYLE[task.priority]}`}>{task.priority}</span>·
      <span>{assignee}</span>
    </div>
    {(canEdit || canDelete) && (
      <div className="mt-2 flex items-center gap-2">
        {canEdit && (
          <select
            className="input py-1 text-xs"
            value={task.status}
            onChange={(e) => onMove(e.target.value as TaskStatus)}
            aria-label={`Status of ${task.title}`}
          >
            {COLUMNS.map((c) => (
              <option key={c.status} value={c.status}>
                {c.label}
              </option>
            ))}
          </select>
        )}
        {canDelete && (
          <button
            className="text-xs text-red-600 hover:underline"
            onClick={onDelete}
            aria-label={`Delete ${task.title}`}
          >
            Delete
          </button>
        )}
      </div>
    )}
  </li>
);
