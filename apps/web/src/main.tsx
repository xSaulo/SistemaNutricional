import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router';
import { FullPageMessage } from './components/full-page-message';
import { RequireSession } from './features/auth/require-session';
import { OrganizationProvider } from './features/organization/organization';
import './index.css';
import { AppShell } from './layouts/app-shell';
import { PortalShell } from './layouts/portal-shell';
import { DashboardPage } from './pages/dashboard';
import { ForgotPasswordPage } from './pages/forgot-password';
import { LoginPage } from './pages/login';
import { PortalHomePage } from './pages/portal-home';
import { ResetPasswordPage } from './pages/reset-password';

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: true } },
});

const router = createBrowserRouter([
  { path: '/', element: <Navigate to="/ingresar" replace /> },
  { path: '/ingresar', element: <LoginPage /> },
  { path: '/recuperar', element: <ForgotPasswordPage /> },
  { path: '/restablecer', element: <ResetPasswordPage /> },
  {
    path: '/app',
    element: (
      <RequireSession kind="member">
        <AppShell />
      </RequireSession>
    ),
    children: [{ index: true, element: <DashboardPage /> }],
  },
  {
    path: '/portal',
    element: (
      <RequireSession kind="client">
        <PortalShell />
      </RequireSession>
    ),
    children: [{ index: true, element: <PortalHomePage /> }],
  },
  { path: '*', element: <FullPageMessage title="Página no encontrada" description="Revisá la dirección." /> },
]);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <OrganizationProvider>
        <RouterProvider router={router} />
      </OrganizationProvider>
    </QueryClientProvider>
  </StrictMode>,
);
