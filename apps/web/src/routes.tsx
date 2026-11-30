import { Navigate, type RouteObject } from 'react-router';
import { OrgLayout, RequireAuth } from './components/layout';
import { AcceptInvitePage } from './pages/accept-invite';
import { AuditPage } from './pages/audit';
import { LoginPage, SignupPage } from './pages/auth';
import { HomeRedirect, OnboardingPage } from './pages/home';
import { MembersPage } from './pages/members';
import { ProjectPage } from './pages/project';
import { ProjectsPage } from './pages/projects';
import { SettingsPage } from './pages/settings';

export const routes: RouteObject[] = [
  { path: '/login', element: <LoginPage /> },
  { path: '/signup', element: <SignupPage /> },
  {
    element: <RequireAuth />,
    children: [
      { path: '/', element: <HomeRedirect /> },
      { path: '/onboarding', element: <OnboardingPage /> },
      { path: '/invite/:token', element: <AcceptInvitePage /> },
      {
        path: '/o/:slug',
        element: <OrgLayout />,
        children: [
          { index: true, element: <Navigate to="projects" replace /> },
          { path: 'projects', element: <ProjectsPage /> },
          { path: 'projects/:projectId', element: <ProjectPage /> },
          { path: 'members', element: <MembersPage /> },
          { path: 'audit', element: <AuditPage /> },
          { path: 'settings', element: <SettingsPage /> },
        ],
      },
    ],
  },
  { path: '*', element: <Navigate to="/" replace /> },
];
