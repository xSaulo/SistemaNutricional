import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Permission } from '@sn/shared';
import { type ReactNode, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { createBrowserRouter, createMemoryRouter, Navigate, Outlet, RouterProvider, matchRoutes, type RouteObject } from 'react-router';
import { FullPageMessage } from './components/full-page-message';
import { RequireSession } from './features/auth/require-session';
import { OrganizationProvider } from './features/organization/organization';
import './index.css';
import { AppShell } from './layouts/app-shell';
import { PortalShell } from './layouts/portal-shell';
import { AccountPage } from './pages/account';
import { DashboardPage } from './pages/dashboard';
import { ForgotPasswordPage } from './pages/forgot-password';
import { LoginPage } from './pages/login';
import { NotificationsPage } from './pages/notifications';
import { PortalHomePage } from './pages/portal-home';
import { PortalDietPage } from './pages/portal-diet';
import { PortalPrintPlanPage, PortalPrintRoutinePage } from './pages/portal-print';
import { PortalQuestionnairePage } from './pages/portal-questionnaire';
import { PortalTrainingPage } from './pages/portal-training';
import { PortalProgressPage } from './pages/portal-progress';
import { PortalAppointmentsPage } from './pages/portal-appointments';
import { PortalGuidePage, PortalGuidesPage } from './pages/portal-guides';
import { PortalDataPage } from './pages/portal-data';
import { PortalMessagesPage } from './pages/portal-messages';
import { PortalPhotosPage } from './pages/portal-photos';
import { MessagesPage } from './pages/messages/messages';
import { DataRequestsPage } from './pages/privacy/data-requests';
import { GuideEditPage, GuidesPage, GuideViewPage } from './pages/guides/guides';
import { AgendaPage } from './pages/agenda/agenda';
import { AvailabilityPage } from './pages/agenda/availability';
import { ServicesSettingsPage } from './pages/settings/services';
import { SiteSettingsPage } from './pages/settings/site';
import { LeadsPage } from './pages/leads';
import { PublicSitePage } from './pages/public-site';
import { SecuritySettingsPage } from './pages/settings/security';
import { PrintProgressReportPage } from './pages/reports/print-progress';
import { ReportsPage } from './pages/reports/reports';
import { QuestionnairesPage } from './pages/questionnaires';
import { ResetPasswordPage } from './pages/reset-password';
import { RequirePermission } from './features/auth/permissions';
import { AcceptInvitationPage } from './pages/accept-invitation';
import { ClientDetailPage } from './pages/clients/client-detail';
import { ClientNewPage } from './pages/clients/client-new';
import { ClientsListPage } from './pages/clients/clients-list';
import { BrandingSettingsPage } from './pages/settings/branding';
import { ConsentsSettingsPage } from './pages/settings/consents';
import { CustomFieldsSettingsPage } from './pages/settings/custom-fields';
import { RolesSettingsPage } from './pages/settings/roles';
import { SettingsIndex, SettingsLayout } from './pages/settings/settings-layout';
import { FoodsPage } from './pages/nutrition/foods';
import { PrintClientPlanPage, PrintTemplatePage } from './pages/nutrition/print-plan';
import { TemplatesPage } from './pages/nutrition/templates';
import { TeamPage } from './pages/team/team';
import { ExercisesPage } from './pages/training/exercises';
import { TrainingClientsPage } from './pages/training/training-clients';
import { RoutineTemplatesPage } from './pages/training/routine-templates';
import { VerifyEmailPage } from './pages/verify-email';
import { registerServiceWorker } from './lib/push';
import { CelebrationHost } from './components/form/celebrate';
import { ConfirmHost } from './components/confirm-dialog';
import { connectDemo, DemoBar, DemoPicker } from './demo/demo-ui';
import { demoRole } from './demo/mock';

/** Demo sin servidor (VITE_DEMO): respuestas grabadas, enrutador en memoria y selector de vista. */
const DEMO = import.meta.env.VITE_DEMO === '1';

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: true } },
});

/** Pantalla que pide un permiso; la API igual lo vuelve a revisar. */
const guard = (permission: Permission, page: ReactNode) => <RequirePermission permission={permission}>{page}</RequirePermission>;

const routes: RouteObject[] = [
  ...(DEMO ? [{ path: '/demo', element: <DemoPicker /> }] : []),
  { path: '/', element: <PublicSitePage /> },
  { path: '/ingresar', element: <LoginPage /> },
  { path: '/recuperar', element: <ForgotPasswordPage /> },
  { path: '/restablecer', element: <ResetPasswordPage /> },
  { path: '/aceptar-invitacion', element: <AcceptInvitationPage /> },
  { path: '/verificar-correo', element: <VerifyEmailPage /> },
  {
    path: '/app',
    element: (
      <RequireSession kind="member">
        <AppShell />
      </RequireSession>
    ),
    children: [
      { index: true, element: <DashboardPage /> },
      { path: 'clientes', element: guard('clients.read', <ClientsListPage />) },
      { path: 'clientes/nuevo', element: guard('clients.write', <ClientNewPage />) },
      { path: 'clientes/:id', element: guard('clients.read', <ClientDetailPage />) },
      { path: 'mensajes', element: guard('messages.manage', <MessagesPage />) },
      { path: 'plantillas', element: guard('nutrition.plans.read', <TemplatesPage />) },
      { path: 'alimentos', element: guard('nutrition.plans.read', <FoodsPage />) },
      { path: 'entrenamientos', element: guard('training.routines.read', <TrainingClientsPage />) },
      { path: 'rutinas', element: guard('training.routines.read', <RoutineTemplatesPage />) },
      { path: 'ejercicios', element: guard('training.routines.read', <ExercisesPage />) },
      { path: 'cuestionarios', element: guard('questionnaires.read', <QuestionnairesPage />) },
      { path: 'reportes', element: guard('clients.read', <ReportsPage />) },
      { path: 'agenda', element: guard('appointments.manage', <AgendaPage />) },
      { path: 'agenda/horario', element: guard('appointments.manage', <AvailabilityPage />) },
      { path: 'guias', element: <GuidesPage /> },
      { path: 'guias/nueva', element: guard('learning.manage', <GuideEditPage />) },
      { path: 'guias/:id', element: <GuideViewPage /> },
      { path: 'guias/:id/editar', element: guard('learning.manage', <GuideEditPage />) },
      { path: 'solicitudes', element: guard('privacy.manage', <DataRequestsPage />) },
      { path: 'interesados', element: guard('leads.manage', <LeadsPage />) },
      { path: 'equipo', element: guard('members.read', <TeamPage />) },
      { path: 'avisos', element: <NotificationsPage portal={false} /> },
      { path: 'cuenta', element: <AccountPage /> },
      {
        path: 'configuracion',
        element: <SettingsLayout />,
        children: [
          { index: true, element: <SettingsIndex /> },
          { path: 'marca', element: guard('organization.manage', <BrandingSettingsPage />) },
          { path: 'roles', element: guard('roles.manage', <RolesSettingsPage />) },
          { path: 'campos', element: guard('organization.manage', <CustomFieldsSettingsPage />) },
          { path: 'consentimientos', element: guard('organization.manage', <ConsentsSettingsPage />) },
          { path: 'servicios', element: guard('organization.manage', <ServicesSettingsPage />) },
          { path: 'sitio', element: guard('organization.manage', <SiteSettingsPage />) },
          { path: 'seguridad', element: guard('organization.manage', <SecuritySettingsPage />) },
        ],
      },
    ],
  },
  {
    path: '/imprimir',
    element: (
      <RequireSession kind="member">
        <Outlet />
      </RequireSession>
    ),
    children: [
      { path: 'clientes/:clientId/planes/:planId', element: guard('nutrition.plans.read', <PrintClientPlanPage />) },
      { path: 'plantillas/:id', element: guard('nutrition.plans.read', <PrintTemplatePage />) },
      { path: 'clientes/:clientId/avance', element: guard('clients.read', <PrintProgressReportPage />) },
    ],
  },
  {
    // PDF del cliente (D163): fuera del marco del portal para que la hoja salga limpia.
    path: '/portal-imprimir',
    element: (
      <RequireSession kind="client">
        <Outlet />
      </RequireSession>
    ),
    children: [
      { path: 'dieta', element: <PortalPrintPlanPage /> },
      { path: 'entrenamiento', element: <PortalPrintRoutinePage /> },
    ],
  },
  {
    path: '/portal',
    element: (
      <RequireSession kind="client">
        <PortalShell />
      </RequireSession>
    ),
    children: [
      { index: true, element: <PortalHomePage /> },
      { path: 'dieta', element: <PortalDietPage /> },
      { path: 'entrenamiento', element: <PortalTrainingPage /> },
      { path: 'cuestionario', element: <PortalQuestionnairePage /> },
      { path: 'avance', element: <PortalProgressPage /> },
      { path: 'mensajes', element: <PortalMessagesPage /> },
      { path: 'fotos', element: <PortalPhotosPage /> },
      { path: 'citas', element: <PortalAppointmentsPage /> },
      { path: 'guias', element: <PortalGuidesPage /> },
      { path: 'guias/:id', element: <PortalGuidePage /> },
      { path: 'datos', element: <PortalDataPage /> },
      { path: 'avisos', element: <NotificationsPage portal /> },
      { path: 'cuenta', element: <AccountPage /> },
      // «Más» pasó al inicio (D163).
      { path: 'mas', element: <Navigate to="/portal" replace /> },
    ],
  },
  { path: '*', element: <FullPageMessage title="Página no encontrada" description="Revisá la dirección." /> },
];

const demoStart = () => {
  const r = demoRole();
  return r === 'client' ? '/portal' : r ? '/app' : '/demo';
};
const router = DEMO ? createMemoryRouter(routes, { initialEntries: [demoStart()] }) : createBrowserRouter(routes);
if (DEMO) {
  connectDemo((to) => void router.navigate(to), queryClient, (path) => !!matchRoutes(routes, path));
  router.subscribe((state) => {
    document.body.dataset.demoPath = state.location.pathname;
    window.scrollTo(0, 0);
  });
  document.body.dataset.demoPath = router.state.location.pathname;
}

// El service worker muestra los avisos push; sin él, el push no llega.
if (!DEMO) void registerServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <OrganizationProvider>
        <RouterProvider router={router} />
        <CelebrationHost />
        <ConfirmHost />
        {DEMO && <DemoBar />}
      </OrganizationProvider>
    </QueryClientProvider>
  </StrictMode>,
);
