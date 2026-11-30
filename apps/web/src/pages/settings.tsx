import { PLANS, type Plan } from '@saas/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useInvalidateMe } from '../components/layout';
import { Alert, Can, PageHeader, ReadOnlyNotice, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/format';

export const SettingsPage = () => {
  const { slug = '' } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const invalidateMe = useInvalidateMe();
  const org = useQuery({ queryKey: ['org', slug], queryFn: () => api.org(slug) });
  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ['org', slug] });
    await invalidateMe();
  };
  const rename = useMutation({ mutationFn: (name: string) => api.renameOrg(slug, name), onSuccess: refresh });
  const plan = useMutation({ mutationFn: (p: Plan) => api.changePlan(slug, p), onSuccess: refresh });
  const del = useMutation({
    mutationFn: () => api.deleteOrg(slug),
    onSuccess: async () => {
      await invalidateMe();
      navigate('/');
    },
  });

  if (org.isLoading) return <Spinner />;
  const o = org.data!;
  const error = rename.error ?? plan.error ?? del.error;

  return (
    <>
      <PageHeader title="Settings" subtitle={`/o/${o.slug}`} />
      {error && (
        <div className="mb-4">
          <Alert>{errorMessage(error)}</Alert>
        </div>
      )}
      <div className="grid max-w-2xl gap-6">
        <section className="card p-4">
          <h2 className="mb-3 font-medium">General</h2>
          <Can permission="org:update" fallback={<ReadOnlyNotice action="change organization settings" />}>
            <form
              className="flex gap-2"
              onSubmit={(e: FormEvent<HTMLFormElement>) => {
                e.preventDefault();
                rename.mutate(String(new FormData(e.currentTarget).get('name')));
              }}
            >
              <input name="name" defaultValue={o.name} className="input" aria-label="Organization name" />
              <button className="btn-secondary">Save</button>
            </form>
          </Can>
        </section>

        <section className="card p-4">
          <h2 className="mb-3 font-medium">Plan & usage</h2>
          <div className="mb-4 grid grid-cols-2 gap-3 text-sm">
            {(
              [
                ['Projects', o.usage.projects, o.limits.maxProjects],
                ['Members', o.usage.members, o.limits.maxMembers],
              ] as const
            ).map(([label, used, max]) => (
              <div key={label}>
                <div className="flex justify-between text-xs text-slate-500">
                  <span>{label}</span>
                  <span>
                    {used} / {max}
                  </span>
                </div>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                  <div className="h-full bg-indigo-500" style={{ width: `${Math.min(100, (used / max) * 100)}%` }} />
                </div>
              </div>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            {(Object.keys(PLANS) as Plan[]).map((p) => (
              <div
                key={p}
                className={`rounded-lg border p-3 ${o.plan === p ? 'border-indigo-500 ring-2 ring-indigo-500/20' : 'border-slate-200 dark:border-slate-700'}`}
              >
                <div className="font-medium">{PLANS[p].label}</div>
                <div className="text-xs text-slate-500">
                  {PLANS[p].maxProjects} projects · {PLANS[p].maxMembers} members
                </div>
                {o.plan === p ? (
                  <div className="mt-2 text-xs font-medium text-indigo-600">Current plan</div>
                ) : (
                  <Can
                    permission="billing:manage"
                    fallback={<div className="mt-2 text-xs text-slate-500">Only owners can change plans</div>}
                  >
                    <button className="btn-secondary mt-2" onClick={() => plan.mutate(p)}>
                      Switch to {PLANS[p].label}
                    </button>
                  </Can>
                )}
              </div>
            ))}
          </div>
        </section>

        <Can permission="org:delete">
          <section className="card border-red-200 p-4 dark:border-red-900">
            <h2 className="mb-1 font-medium text-red-700 dark:text-red-400">Danger zone</h2>
            <p className="mb-3 text-sm text-slate-500">
              Deleting the organization removes all projects, tasks and memberships.
            </p>
            <button className="btn-danger" onClick={() => confirm(`Delete ${o.name} permanently?`) && del.mutate()}>
              Delete organization
            </button>
          </section>
        </Can>
      </div>
    </>
  );
};
