import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Navigate, NavLink, Outlet, useLocation, useNavigate, useParams } from 'react-router';
import { api, ApiError } from '../lib/api';
import { meQueryKey, useMe, usePermissions } from '../lib/session';
import { Alert, RoleBadge, Spinner } from './ui';

export const RequireAuth = () => {
  const { data: me, isLoading } = useMe();
  const location = useLocation();
  if (isLoading) return <Spinner />;
  if (!me) return <Navigate to={`/login?next=${encodeURIComponent(location.pathname)}`} replace />;
  return <Outlet />;
};

export const OrgLayout = () => {
  const { slug = '' } = useParams();
  const { data: me } = useMe();
  const { role, can } = usePermissions();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const org = useQuery({ queryKey: ['org', slug], queryFn: () => api.org(slug) });

  // Not a member (or the org doesn't exist): the API answers 404 either way.
  if (org.error instanceof ApiError && org.error.status === 404) {
    return (
      <div className="mx-auto max-w-md p-8">
        <Alert>Organization not found, or you're not a member of it.</Alert>
        <button className="btn-secondary mt-4" onClick={() => navigate('/')}>
          Back to my organizations
        </button>
      </div>
    );
  }

  const nav = [
    { to: 'projects', label: 'Projects', show: true },
    { to: 'members', label: 'Members', show: can('member:read') },
    { to: 'audit', label: 'Audit log', show: can('audit:read') },
    { to: 'settings', label: 'Settings', show: true },
  ];

  const logout = async () => {
    await api.logout();
    qc.clear();
    navigate('/login');
  };

  return (
    <div className="flex min-h-screen flex-col md:flex-row">
      <aside className="flex shrink-0 flex-col gap-4 border-b border-slate-200 bg-white p-4 md:w-60 md:border-r md:border-b-0 dark:border-slate-800 dark:bg-slate-900">
        <div className="flex items-center gap-2 font-semibold">
          <span className="grid size-7 place-items-center rounded-lg bg-indigo-600 text-white">✓</span> Taskly
        </div>

        <label className="block">
          <span className="label">Organization</span>
          <select
            aria-label="Switch organization"
            className="input"
            value={slug}
            onChange={(e) =>
              e.target.value === '__new' ? navigate('/onboarding') : navigate(`/o/${e.target.value}/projects`)
            }
          >
            {me?.memberships.map((m) => (
              <option key={m.orgId} value={m.slug}>
                {m.name}
              </option>
            ))}
            <option value="__new">+ New organization</option>
          </select>
        </label>
        {role && (
          <div className="flex items-center gap-2 text-xs text-slate-500">
            Your role <RoleBadge role={role} />
            {org.data && (
              <span className="ml-auto rounded bg-slate-100 px-1.5 py-0.5 uppercase dark:bg-slate-800">
                {org.data.plan}
              </span>
            )}
          </div>
        )}

        <nav className="flex gap-1 overflow-x-auto md:flex-col">
          {nav
            .filter((n) => n.show)
            .map((n) => (
              <NavLink
                key={n.to}
                to={n.to}
                className={({ isActive }) =>
                  `rounded-lg px-3 py-1.5 text-sm whitespace-nowrap ${isActive ? 'bg-indigo-50 font-medium text-indigo-700 dark:bg-indigo-500/10 dark:text-indigo-300' : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800'}`
                }
              >
                {n.label}
              </NavLink>
            ))}
        </nav>

        <div className="mt-auto hidden border-t border-slate-200 pt-4 text-sm md:block dark:border-slate-800">
          <div className="font-medium">{me?.user.name}</div>
          <div className="truncate text-xs text-slate-500">{me?.user.email}</div>
          <button
            className="mt-2 text-xs text-slate-500 underline hover:text-slate-800 dark:hover:text-slate-200"
            onClick={logout}
          >
            Sign out
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-4 md:p-8">
        <Outlet />
      </main>
    </div>
  );
};

export const useInvalidateMe = () => {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: meQueryKey });
};
