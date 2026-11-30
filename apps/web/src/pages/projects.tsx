import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { Alert, Can, PageHeader, ReadOnlyNotice, Spinner } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { errorMessage } from '../lib/format';
import { usePermissions } from '../lib/session';

export const ProjectsPage = () => {
  const { slug = '' } = useParams();
  const qc = useQueryClient();
  const { can } = usePermissions();
  const projects = useQuery({ queryKey: ['projects', slug], queryFn: () => api.projects(slug) });
  const org = useQuery({ queryKey: ['org', slug], queryFn: () => api.org(slug) });
  const [showForm, setShowForm] = useState(false);

  const create = useMutation({
    mutationFn: (body: { name: string; description: string }) => api.createProject(slug, body),
    onSuccess: () => {
      setShowForm(false);
      void qc.invalidateQueries({ queryKey: ['projects', slug] });
      void qc.invalidateQueries({ queryKey: ['org', slug] });
    },
  });

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    create.mutate({ name: String(f.get('name')), description: String(f.get('description')) });
  };

  const limitReached = create.error instanceof ApiError && create.error.status === 402;
  const usage = org.data && (
    <span>
      {org.data.usage.projects} / {org.data.limits.maxProjects} projects on the {org.data.plan} plan
    </span>
  );

  return (
    <>
      <PageHeader
        title="Projects"
        subtitle={usage}
        actions={
          <Can permission="project:create" fallback={<ReadOnlyNotice action="create projects" />}>
            <button className="btn-primary" onClick={() => setShowForm((v) => !v)}>
              New project
            </button>
          </Can>
        }
      />

      {showForm && (
        <form onSubmit={onSubmit} className="card mb-6 grid gap-3 p-4 sm:grid-cols-[1fr_2fr_auto] sm:items-end">
          <label>
            <span className="label">Name</span>
            <input name="name" required className="input" autoFocus />
          </label>
          <label>
            <span className="label">Description</span>
            <input name="description" className="input" />
          </label>
          <button className="btn-primary" disabled={create.isPending}>
            Create
          </button>
        </form>
      )}
      {create.error && (
        <div className="mb-6">
          <Alert tone={limitReached ? 'warning' : 'error'}>
            {errorMessage(create.error)}
            {limitReached && !can('billing:manage') && ' Ask an owner to upgrade.'}
            {limitReached && can('billing:manage') && (
              <>
                {' '}
                <Link className="underline" to="../settings">
                  Upgrade in settings
                </Link>
              </>
            )}
          </Alert>
        </div>
      )}

      {projects.isLoading ? (
        <Spinner />
      ) : projects.data?.length === 0 ? (
        <div className="card p-8 text-center text-sm text-slate-500">No projects yet.</div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {projects.data?.map((p) => {
            const total = p.taskCounts.todo + p.taskCounts.in_progress + p.taskCounts.done;
            const pct = total ? Math.round((p.taskCounts.done / total) * 100) : 0;
            return (
              <Link key={p.id} to={p.id} className="card block p-4 transition hover:border-indigo-300 hover:shadow-sm">
                <div className="font-medium">{p.name}</div>
                <p className="mt-1 line-clamp-2 min-h-10 text-sm text-slate-500">{p.description || 'No description'}</p>
                <div className="mt-4 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div className="h-full bg-emerald-500" style={{ width: `${pct}%` }} />
                </div>
                <div className="mt-2 flex gap-3 text-xs text-slate-500">
                  <span>{p.taskCounts.todo} to do</span>
                  <span>{p.taskCounts.in_progress} in progress</span>
                  <span>{p.taskCounts.done} done</span>
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
};
