import { can, canDeleteTask, canManageMember, type Permission, type Role } from '@saas/shared';
import { useQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { api, ApiError } from './api';

export const meQueryKey = ['me'] as const;

/** The signed-in user (null when signed out). */
export const useMe = () =>
  useQuery({
    queryKey: meQueryKey,
    queryFn: async () => {
      try {
        return await api.me();
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
    staleTime: 30_000,
  });

/**
 * The caller's role in the org from the URL, plus permission helpers built on the SAME
 * functions the API uses to enforce access. The UI hides what you can't do; the API refuses it.
 */
export const usePermissions = () => {
  const { slug } = useParams();
  const { data: me } = useMe();
  const membership = me?.memberships.find((m) => m.slug === slug);
  const role: Role | undefined = membership?.role;
  return {
    role,
    membership,
    userId: me?.user.id,
    can: (permission: Permission) => can(role, permission),
    canManage: (target: Role, newRole?: Role) => !!role && canManageMember(role, target, newRole),
    canDeleteTask: (task: { createdBy: string }) => !!role && !!me && canDeleteTask(role, me.user.id, task),
  };
};
