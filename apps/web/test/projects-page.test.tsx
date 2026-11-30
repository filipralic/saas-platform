import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProjectsPage } from '../src/pages/projects';
import { meAs, mockApi, renderRoute } from './render';

const org = {
  id: '00000000-0000-4000-8000-0000000000aa',
  slug: 'acme',
  name: 'Acme',
  plan: 'free',
  createdAt: new Date().toISOString(),
  usage: { projects: 3, members: 2 },
  limits: { maxProjects: 3, maxMembers: 5 },
};
const project = {
  id: '00000000-0000-4000-8000-0000000000b1',
  name: 'Website',
  description: 'Redesign',
  createdBy: '00000000-0000-4000-8000-000000000001',
  createdAt: new Date().toISOString(),
  taskCounts: { todo: 1, in_progress: 1, done: 2 },
};
const routes = [{ path: '/o/:slug/projects', element: <ProjectsPage /> }];

describe('ProjectsPage', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('shows projects with progress and plan usage', async () => {
    mockApi({ 'GET /api/me': meAs('member'), 'GET /api/orgs/acme': org, 'GET /api/orgs/acme/projects': [project] });
    renderRoute(routes, '/o/acme/projects');
    expect(await screen.findByText('Website')).toBeInTheDocument();
    expect(screen.getByText('2 done')).toBeInTheDocument();
    expect(await screen.findByText(/3 \/ 3 projects on the free plan/)).toBeInTheDocument();
  });

  it('offers "New project" to members but not to viewers', async () => {
    mockApi({ 'GET /api/me': meAs('viewer'), 'GET /api/orgs/acme': org, 'GET /api/orgs/acme/projects': [project] });
    renderRoute(routes, '/o/acme/projects');
    expect(await screen.findByText(/can't create projects/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'New project' })).not.toBeInTheDocument();
  });

  it('turns a 402 plan-limit response into an upgrade prompt for owners', async () => {
    const calls = mockApi({
      'GET /api/me': meAs('owner'),
      'GET /api/orgs/acme': org,
      'GET /api/orgs/acme/projects': [project],
      'POST /api/orgs/acme/projects': () => ({
        status: 402,
        body: {
          type: 'x/plan-limit-reached',
          title: 'Plan Limit Reached',
          status: 402,
          detail: 'The Free plan allows 3 projects.',
        },
      }),
    });
    renderRoute(routes, '/o/acme/projects');
    await userEvent.click(await screen.findByRole('button', { name: 'New project' }));
    await userEvent.type(screen.getByLabelText('Name'), 'Fourth');
    await userEvent.click(screen.getByRole('button', { name: 'Create' }));

    expect(await screen.findByText(/The Free plan allows 3 projects/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Upgrade in settings' })).toBeInTheDocument();
    expect(calls.find((c) => c.method === 'POST')?.body).toEqual({ name: 'Fourth', description: '' });
  });
});
