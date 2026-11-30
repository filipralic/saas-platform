import { useInfiniteQuery } from '@tanstack/react-query';
import { useParams } from 'react-router';
import { Alert, PageHeader, Spinner } from '../components/ui';
import { api } from '../lib/api';
import { errorMessage, timeAgo } from '../lib/format';

const describe = (action: string, metadata: Record<string, unknown>) => {
  const m = metadata as Record<string, string>;
  switch (action) {
    case 'member.role_changed':
      return `changed a role from ${m.from} to ${m.to}`;
    case 'member.invited':
      return `invited ${m.email} as ${m.role}`;
    case 'invitation.accepted':
      return `joined as ${m.role}`;
    case 'project.created':
    case 'project.deleted':
      return `${action.split('.')[1]} project “${m.name}”`;
    case 'org.plan_changed':
      return `changed the plan from ${m.from} to ${m.to}`;
    case 'task.deleted':
      return `deleted task “${m.title}”`;
    default:
      return action.replace('.', ' ').replace('_', ' ');
  }
};

/** Cursor-paginated audit log ("Load more" fetches the next keyset page). */
export const AuditPage = () => {
  const { slug = '' } = useParams();
  const log = useInfiniteQuery({
    queryKey: ['audit', slug],
    queryFn: ({ pageParam }) => api.auditLog(slug, pageParam),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });

  if (log.isLoading) return <Spinner />;
  if (log.error) return <Alert>{errorMessage(log.error)}</Alert>;
  const entries = log.data?.pages.flatMap((p) => p.items) ?? [];

  return (
    <>
      <PageHeader title="Audit log" subtitle="Administrative actions in this organization. Append-only." />
      <div className="card divide-y divide-slate-200 dark:divide-slate-800">
        {entries.map((e) => (
          <div key={e.id} className="flex flex-wrap gap-x-2 p-3 text-sm">
            <span className="font-medium">{e.actorName ?? 'Someone'}</span>
            <span className="text-slate-600 dark:text-slate-300">{describe(e.action, e.metadata)}</span>
            <span className="ml-auto text-xs text-slate-500">{timeAgo(e.createdAt)}</span>
          </div>
        ))}
      </div>
      {log.hasNextPage && (
        <button
          className="btn-secondary mt-4"
          onClick={() => void log.fetchNextPage()}
          disabled={log.isFetchingNextPage}
        >
          Load more
        </button>
      )}
    </>
  );
};
