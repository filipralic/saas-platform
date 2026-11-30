import { createOrgSchema } from '@saas/shared';
import { useState, type FormEvent } from 'react';
import { Navigate, useNavigate } from 'react-router';
import { useInvalidateMe } from '../components/layout';
import { Alert } from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/format';
import { useMe } from '../lib/session';

export const HomeRedirect = () => {
  const { data: me } = useMe();
  const first = me?.memberships[0];
  return <Navigate to={first ? `/o/${first.slug}/projects` : '/onboarding'} replace />;
};

export const OnboardingPage = () => {
  const navigate = useNavigate();
  const invalidateMe = useInvalidateMe();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [error, setError] = useState<string | null>(null);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = createOrgSchema.safeParse({ name, slug });
    if (!parsed.success)
      return setError(parsed.error.issues.map((i) => `${String(i.path[0])}: ${i.message}`).join('; '));
    try {
      const org = await api.createOrg(parsed.data);
      await invalidateMe();
      navigate(`/o/${org.slug}/projects`);
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <div className="grid min-h-screen place-items-center p-4">
      <form onSubmit={onSubmit} className="card w-full max-w-md space-y-4 p-6">
        <div>
          <h1 className="text-lg font-semibold">Create an organization</h1>
          <p className="text-sm text-slate-500">
            Each organization is an isolated tenant with its own members, projects and plan.
          </p>
        </div>
        {error && <Alert>{error}</Alert>}
        <label className="block">
          <span className="label">Name</span>
          <input
            className="input"
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              setSlug(
                e.target.value
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, '-')
                  .replace(/^-|-$/g, ''),
              );
            }}
          />
        </label>
        <label className="block">
          <span className="label">URL</span>
          <div className="flex items-center gap-1 text-sm text-slate-500">
            /o/
            <input className="input" value={slug} onChange={(e) => setSlug(e.target.value)} />
          </div>
        </label>
        <button className="btn-primary w-full">Create organization</button>
      </form>
    </div>
  );
};
