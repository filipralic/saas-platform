import { screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MembersPage } from '../src/pages/members';
import { meAs, mockApi, renderRoute } from './render';

const ids = {
  me: '00000000-0000-4000-8000-000000000001',
  owner: '00000000-0000-4000-8000-000000000002',
  viewer: '00000000-0000-4000-8000-000000000003',
};
const members = [
  { userId: ids.owner, email: 'o@t.dev', name: 'Olivia', role: 'owner', joinedAt: new Date().toISOString() },
  { userId: ids.me, email: 'me@test.dev', name: 'Me', role: 'admin', joinedAt: new Date().toISOString() },
  { userId: ids.viewer, email: 'v@t.dev', name: 'Victor', role: 'viewer', joinedAt: new Date().toISOString() },
];
const routes = [{ path: '/o/:slug/members', element: <MembersPage /> }];

describe('MembersPage applies the shared role hierarchy', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('an admin can manage the viewer but not the owner, and cannot invite owners', async () => {
    mockApi({
      'GET /api/me': meAs('admin'),
      'GET /api/orgs/acme/members': members,
      'GET /api/orgs/acme/invitations': [],
    });
    renderRoute(routes, '/o/acme/members');

    const victorRole = await screen.findByRole('combobox', { name: 'Role of Victor' });
    const options = within(victorRole)
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(options).toEqual(['admin', 'member', 'viewer']); // never "owner"
    expect(screen.queryByRole('combobox', { name: 'Role of Olivia' })).not.toBeInTheDocument();

    const inviteRoles = within(screen.getByRole('combobox', { name: 'Invite role' }))
      .getAllByRole('option')
      .map((o) => o.textContent);
    expect(inviteRoles).toEqual(['admin', 'member', 'viewer']);
  });

  it('a viewer sees the list read-only, without invite controls', async () => {
    mockApi({ 'GET /api/me': meAs('viewer'), 'GET /api/orgs/acme/members': members });
    renderRoute(routes, '/o/acme/members');
    expect(await screen.findByText('Olivia')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Send invite' })).not.toBeInTheDocument();
  });
});
