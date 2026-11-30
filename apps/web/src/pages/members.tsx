import { ROLES, type Role } from '@saas/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router';
import { useInvalidateMe } from '../components/layout';
import { Alert, Can, PageHeader, RoleBadge, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { errorMessage, timeAgo } from '../lib/format';
import { usePermissions } from '../lib/session';

export const MembersPage = () => {
  const { slug = '' } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const invalidateMe = useInvalidateMe();
  const { can, canManage, userId, role: myRole } = usePermissions();
  const members = useQuery({ queryKey: ['members', slug], queryFn: () => api.members(slug) });
  const invitations = useQuery({
    queryKey: ['invitations', slug],
    queryFn: () => api.invitations(slug),
    enabled: can('member:invite'),
  });
  const [inviteLink, setInviteLink] = useState<string | null>(null);

  const refresh = () => {
    void qc.invalidateQueries({ queryKey: ['members', slug] });
    void qc.invalidateQueries({ queryKey: ['invitations', slug] });
    void qc.invalidateQueries({ queryKey: ['org', slug] });
  };
  const changeRole = useMutation({
    mutationFn: (v: { userId: string; role: Role }) => api.changeRole(slug, v.userId, v.role),
    onSuccess: refresh,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.removeMember(slug, id),
    onSuccess: async (_d, id) => {
      if (id === userId) {
        await invalidateMe();
        navigate('/');
      } else refresh();
    },
  });
  const invite = useMutation({
    mutationFn: (v: { email: string; role: Exclude<Role, 'owner'> }) => api.invite(slug, v),
    onSuccess: (inv) => {
      // No email service in the demo: show the link that would be emailed.
      setInviteLink(`${location.origin}/invite/${inv.token}`);
      refresh();
    },
  });
  const revoke = useMutation({ mutationFn: (id: string) => api.revokeInvitation(slug, id), onSuccess: refresh });

  const onInvite = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    invite.mutate(
      { email: String(f.get('email')), role: f.get('role') as Exclude<Role, 'owner'> },
      { onSuccess: () => form.reset() },
    );
  };

  const error = changeRole.error ?? remove.error ?? invite.error ?? revoke.error;
  if (members.isLoading) return <Spinner />;

  return (
    <>
      <PageHeader title="Members" subtitle={`${members.data?.length ?? 0} people in this organization`} />
      {error && (
        <div className="mb-4">
          <Alert>{errorMessage(error)}</Alert>
        </div>
      )}

      <Can permission="member:invite">
        <form onSubmit={onInvite} className="card mb-6 grid gap-2 p-4 sm:grid-cols-[1fr_auto_auto] sm:items-end">
          <label>
            <span className="label">Invite by email</span>
            <input name="email" type="email" required className="input" placeholder="colleague@company.com" />
          </label>
          <select name="role" className="input" defaultValue="member" aria-label="Invite role">
            {ROLES.filter((r) => r !== 'owner' && canManage(r, r)).map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
          <button className="btn-primary" disabled={invite.isPending}>
            Send invite
          </button>
          {inviteLink && (
            <div className="sm:col-span-3">
              <Alert tone="info">
                Invitation created. In production this is emailed; for the demo, share this link:{' '}
                <code data-testid="invite-link" className="break-all">
                  {inviteLink}
                </code>
              </Alert>
            </div>
          )}
        </form>
      </Can>

      <div className="card divide-y divide-slate-200 dark:divide-slate-800">
        {members.data?.map((m) => {
          const self = m.userId === userId;
          const assignable = ROLES.filter((r) => canManage(m.role, r));
          return (
            <div key={m.userId} className="flex flex-wrap items-center gap-3 p-3">
              <div className="grid size-9 place-items-center rounded-full bg-indigo-100 text-sm font-medium text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300">
                {m.name[0]}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">
                  {m.name} {self && <span className="text-xs text-slate-500">(you)</span>}
                </div>
                <div className="truncate text-xs text-slate-500">{m.email}</div>
              </div>
              {!self && can('member:update-role') && assignable.length > 0 ? (
                <select
                  className="input w-auto"
                  value={m.role}
                  aria-label={`Role of ${m.name}`}
                  onChange={(e) => changeRole.mutate({ userId: m.userId, role: e.target.value as Role })}
                >
                  {assignable.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              ) : (
                <RoleBadge role={m.role} />
              )}
              {(self || canManage(m.role)) && (
                <button
                  className="text-xs text-red-600 hover:underline"
                  onClick={() =>
                    confirm(self ? 'Leave this organization?' : `Remove ${m.name}?`) && remove.mutate(m.userId)
                  }
                >
                  {self ? 'Leave' : 'Remove'}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {can('member:invite') && !!invitations.data?.length && (
        <>
          <h2 className="mt-8 mb-3 text-sm font-medium">Pending invitations</h2>
          <div className="card divide-y divide-slate-200 dark:divide-slate-800">
            {invitations.data.map((i) => (
              <div key={i.id} className="flex items-center gap-3 p-3 text-sm">
                <span className="flex-1">{i.email}</span>
                <RoleBadge role={i.role} />
                <span className="text-xs text-slate-500">{timeAgo(i.createdAt)}</span>
                <button className="text-xs text-red-600 hover:underline" onClick={() => revoke.mutate(i.id)}>
                  Revoke
                </button>
              </div>
            ))}
          </div>
        </>
      )}
      {myRole === 'viewer' && (
        <p className="mt-4 text-xs text-slate-500">Viewers can see members but not manage them.</p>
      )}
    </>
  );
};
