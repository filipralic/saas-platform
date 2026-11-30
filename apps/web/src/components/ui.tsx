import type { Permission, Role } from '@saas/shared';
import type { ReactNode } from 'react';
import { usePermissions } from '../lib/session';

const ROLE_STYLES: Record<Role, string> = {
  owner: 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300',
  admin: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-500/15 dark:text-indigo-300',
  member: 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300',
  viewer: 'bg-slate-200 text-slate-700 dark:bg-slate-700/50 dark:text-slate-300',
};

export const RoleBadge = ({ role }: { role: Role }) => (
  <span className={`rounded-full px-2 py-0.5 text-xs font-medium capitalize ${ROLE_STYLES[role]}`}>{role}</span>
);

/** Renders children only if the current role has the permission (purely cosmetic; the API enforces). */
export const Can = ({
  permission,
  children,
  fallback = null,
}: {
  permission: Permission;
  children: ReactNode;
  fallback?: ReactNode;
}) => {
  const { can } = usePermissions();
  return <>{can(permission) ? children : fallback}</>;
};

export const PageHeader = ({
  title,
  subtitle,
  actions,
}: {
  title: string;
  subtitle?: ReactNode;
  actions?: ReactNode;
}) => (
  <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
    <div>
      <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
      {subtitle && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
  </div>
);

export const Alert = ({ children, tone = 'error' }: { children: ReactNode; tone?: 'error' | 'info' | 'warning' }) => {
  const styles = {
    error: 'border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950/50 dark:text-red-300',
    info: 'border-indigo-200 bg-indigo-50 text-indigo-800 dark:border-indigo-900 dark:bg-indigo-950/50 dark:text-indigo-300',
    warning:
      'border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950/50 dark:text-amber-300',
  }[tone];
  return (
    <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-lg border px-3 py-2 text-sm ${styles}`}>
      {children}
    </div>
  );
};

export const ReadOnlyNotice = ({ action }: { action: string }) => {
  const { role } = usePermissions();
  return (
    <p className="text-xs text-slate-500 dark:text-slate-400">
      As a <strong>{role}</strong> you can't {action}.
    </p>
  );
};

export const Spinner = () => <div className="p-8 text-center text-sm text-slate-500">Loading…</div>;
