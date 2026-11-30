import { useMutation } from '@tanstack/react-query';
import { useNavigate, useParams } from 'react-router';
import { useInvalidateMe } from '../components/layout';
import { Alert, RoleBadge } from '../components/ui';
import { api } from '../lib/api';
import { errorMessage } from '../lib/format';
import { useMe } from '../lib/session';

export const AcceptInvitePage = () => {
  const { token = '' } = useParams();
  const { data: me } = useMe();
  const navigate = useNavigate();
  const invalidateMe = useInvalidateMe();
  const accept = useMutation({
    mutationFn: () => api.acceptInvitation(token),
    onSuccess: async (m) => {
      await invalidateMe();
      navigate(`/o/${m.slug}/projects`);
    },
  });

  return (
    <div className="grid min-h-screen place-items-center p-4">
      <div className="card w-full max-w-md space-y-4 p-6">
        <h1 className="text-lg font-semibold">You've been invited</h1>
        <p className="text-sm text-slate-500">
          Accept to join the organization as <strong>{me?.user.email}</strong>.
        </p>
        {accept.error && <Alert>{errorMessage(accept.error)}</Alert>}
        {accept.data && (
          <p className="text-sm">
            Joined {accept.data.name} as <RoleBadge role={accept.data.role} />
          </p>
        )}
        <button className="btn-primary w-full" disabled={accept.isPending} onClick={() => accept.mutate()}>
          Accept invitation
        </button>
      </div>
    </div>
  );
};
