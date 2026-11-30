import { loginSchema, signupSchema } from '@saas/shared';
import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { Alert } from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/format';
import { meQueryKey } from '../lib/session';

const DEMO_ACCOUNTS = [
  { email: 'owner@acme.test', label: 'Owner', org: 'Acme' },
  { email: 'admin@acme.test', label: 'Admin', org: 'Acme' },
  { email: 'member@acme.test', label: 'Member', org: 'Acme' },
  { email: 'viewer@acme.test', label: 'Viewer', org: 'Acme' },
  { email: 'sam@consultant.test', label: 'Member + Viewer', org: 'Acme & Globex' },
];

const AuthShell = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <div className="grid min-h-screen place-items-center p-4">
    <div className="w-full max-w-sm">
      <div className="mb-6 flex items-center justify-center gap-2 text-lg font-semibold">
        <span className="grid size-8 place-items-center rounded-lg bg-indigo-600 text-white">✓</span> Taskly
      </div>
      <div className="card p-6">
        <h1 className="mb-4 text-lg font-semibold">{title}</h1>
        {children}
      </div>
    </div>
  </div>
);

const useAfterAuth = () => {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  return async (me: Awaited<ReturnType<typeof api.me>>) => {
    qc.setQueryData(meQueryKey, me);
    navigate(params.get('next') ?? '/', { replace: true });
  };
};

export const LoginPage = () => {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const afterAuth = useAfterAuth();
  const [params] = useSearchParams();

  const login = async (email: string, password: string) => {
    setBusy(true);
    setError(null);
    try {
      await afterAuth(await api.login(loginSchema.parse({ email, password })));
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const onSubmit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void login(String(f.get('email')), String(f.get('password')));
  };

  return (
    <AuthShell title="Sign in">
      <form onSubmit={onSubmit} className="space-y-3">
        {error && <Alert>{error}</Alert>}
        <label className="block">
          <span className="label">Email</span>
          <input name="email" type="email" required className="input" autoComplete="email" />
        </label>
        <label className="block">
          <span className="label">Password</span>
          <input name="password" type="password" required className="input" autoComplete="current-password" />
        </label>
        <button className="btn-primary w-full" disabled={busy}>
          Sign in
        </button>
      </form>
      <p className="mt-4 text-center text-sm text-slate-500">
        No account?{' '}
        <Link
          className="text-indigo-600 underline"
          to={`/signup${params.get('next') ? `?next=${encodeURIComponent(params.get('next')!)}` : ''}`}
        >
          Sign up
        </Link>
      </p>
      <div className="mt-6 border-t border-slate-200 pt-4 dark:border-slate-800">
        <p className="mb-2 text-xs font-medium text-slate-500">Demo accounts (one click)</p>
        <div className="grid gap-1.5">
          {DEMO_ACCOUNTS.map((a) => (
            <button
              key={a.email}
              className="btn-secondary justify-between"
              disabled={busy}
              onClick={() => void login(a.email, 'Password123!')}
            >
              <span>{a.label}</span>
              <span className="text-xs text-slate-500">{a.org}</span>
            </button>
          ))}
        </div>
      </div>
    </AuthShell>
  );
};

export const SignupPage = () => {
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const afterAuth = useAfterAuth();

  const onSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // Same Zod schema the API validates with: instant, consistent client-side errors.
    const parsed = signupSchema.safeParse(Object.fromEntries(new FormData(e.currentTarget)));
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((i) => [String(i.path[0]), i.message])));
      return;
    }
    setErrors({});
    try {
      await afterAuth(await api.signup(parsed.data));
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <AuthShell title="Create your account">
      <form onSubmit={onSubmit} className="space-y-3" noValidate>
        {error && <Alert>{error}</Alert>}
        {(['name', 'email', 'password'] as const).map((field) => (
          <label key={field} className="block">
            <span className="label capitalize">{field}</span>
            <input name={field} type={field === 'name' ? 'text' : field} className="input" />
            {errors[field] && <span className="text-xs text-red-600">{errors[field]}</span>}
          </label>
        ))}
        <button className="btn-primary w-full">Create account</button>
      </form>
      <p className="mt-4 text-center text-sm text-slate-500">
        Have an account?{' '}
        <Link className="text-indigo-600 underline" to="/login">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
};
