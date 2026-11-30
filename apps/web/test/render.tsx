import type { Me, Role } from '@saas/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { createMemoryRouter, RouterProvider, type RouteObject } from 'react-router';
import { vi } from 'vitest';

export const meAs = (role: Role): Me => ({
  user: { id: '00000000-0000-4000-8000-000000000001', email: 'me@test.dev', name: 'Me' },
  memberships: [{ orgId: '00000000-0000-4000-8000-0000000000aa', slug: 'acme', name: 'Acme', role, plan: 'free' }],
});

type Handler = (init: RequestInit | undefined) => { status?: number; body?: unknown };

/** Mocks fetch with a route table: "GET /api/me" -> handler. Records every call. */
export const mockApi = (routes: Record<string, Handler | unknown>) => {
  const calls: { method: string; url: string; body?: unknown }[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? 'GET';
      const path = url.split('?')[0];
      calls.push({ method, url, body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const route = routes[`${method} ${path}`];
      if (route === undefined)
        return new Response(JSON.stringify({ status: 404, title: 'Not Found' }), { status: 404 });
      const { status = 200, body } = typeof route === 'function' ? (route as Handler)(init) : { body: route };
      return new Response(status === 204 ? null : JSON.stringify(body), { status });
    }),
  );
  return calls;
};

export const renderRoute = (routes: RouteObject[], path: string) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(
    <QueryClientProvider client={client}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );
};
