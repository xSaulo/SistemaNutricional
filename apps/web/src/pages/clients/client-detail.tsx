import { type CareTeamMember, type ClientDetail, type ClientUpdateInput, CLIENT_STATUS_LABELS, maskNationalId } from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Pencil } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { PageHeader } from '@/components/page-header';
import { Alert } from '@/components/ui/alert';
import { Initials } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Select } from '@/components/ui/select';
import { useCan } from '@/features/auth/permissions';
import { useCurrentSession } from '@/features/auth/require-session';
import { ClientForm } from '@/features/clients/client-form';
import { celebrate } from '@/components/form/celebrate';
import { clientKey, memberName, useActiveMembers, useClient, useClientCustomFields } from '@/features/clients/queries';
import { ConditionsSection, FoodAlerts, MedicationsSection } from '@/features/records/conditions-section';
import { ConsentsSection, RecordAlerts } from '@/features/records/consents-section';
import { ConsultationsSection } from '@/features/records/consultations-section';
import { DocumentsSection } from '@/features/records/documents-section';
import { IntakeSection } from '@/features/records/intake-section';
import { MeasurementsSection } from '@/features/measurements/measurements-section';
import { AdherenceSection } from '@/features/checklist/adherence-section';
import { MealPlansSection } from '@/features/nutrition/meal-plans-section';
import { RoutinesSection } from '@/features/training/routines-section';
import { QuestionnaireSection } from '@/features/questionnaires/questionnaire-section';
import { api, fieldErrorsOf } from '@/lib/api';
import { cn } from '@/lib/cn';
import { RemindersCard } from '@/features/reminders/reminders-card';
import { ProgressSection } from '@/features/reports/progress-section';
import { ClientAppointmentsSection } from '@/features/appointments/client-appointments-section';
import { ExportsCard, RequestsCard } from '@/features/privacy/privacy-parts';
import { PhotoGallery } from '@/features/photos/photo-gallery';
import { ClientChat } from '@/features/messaging/client-chat';
import { AiSection } from '@/features/ai/ai-section';
import { statusTone } from './clients-list';
import { Loading } from '@/components/loading';
import { OnboardingGuide, OnboardingStrip } from '@/features/onboarding/onboarding-guide';
import { useClientOnboarding } from '@/features/onboarding/queries';
import { ONBOARDING_STEPS } from '@sn/shared';

function age(birthDate: string | null): string | null {
  if (!birthDate) return null;
  const b = new Date(`${birthDate}T00:00:00`);
  const now = new Date();
  let years = now.getFullYear() - b.getFullYear();
  if (now.getMonth() < b.getMonth() || (now.getMonth() === b.getMonth() && now.getDate() < b.getDate())) years--;
  return `${years} años`;
}

function formatValue(value: unknown): string {
  if (value === true) return 'Sí';
  if (value === false) return 'No';
  if (Array.isArray(value)) return value.join(', ');
  return String(value);
}

/** Ficha del cliente: datos, equipo de atención, acceso al portal y archivo. */
export function ClientDetailPage() {
  const { id = '' } = useParams();
  const can = useCan();
  const session = useCurrentSession();
  const qc = useQueryClient();
  const client = useClient(id);
  const fields = useClientCustomFields();
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [params, setParams] = useSearchParams();
  const showGuide = client.data ? !['archived', 'discharged'].includes(client.data.status) : false;
  const onboarding = useClientOnboarding(id, showGuide);
  // Al cambiar de pestaña se vuelve a pedir: lo que se hizo en la anterior ya cuenta.
  const seccion = params.get('seccion');
  const refetchOnboarding = onboarding.refetch;
  useEffect(() => {
    if (showGuide) void refetchOnboarding();
  }, [seccion, showGuide, refetchOnboarding]);

  const onSaved = (c: ClientDetail) => {
    qc.setQueryData(clientKey(id), c);
    qc.invalidateQueries({ queryKey: ['clients'] });
  };
  const update = useMutation({
    mutationFn: (input: ClientUpdateInput) => api<ClientDetail>(`/clients/${id}`, { method: 'PATCH', body: input }),
    onSuccess: (c) => {
      onSaved(c);
      celebrate({ title: 'Datos guardados' });
      setEditing(false);
    },
  });
  const archive = useMutation({
    mutationFn: (action: 'archive' | 'restore') => api<ClientDetail>(`/clients/${id}/${action}`, { method: 'POST' }),
    onSuccess: onSaved,
  });
  const invite = useMutation({
    mutationFn: () => api<void>(`/clients/${id}/portal-invitation`, { method: 'POST' }),
    onSuccess: () => setNotice('Le enviamos la invitación a su correo. El enlace vence en 7 días.'),
  });

  if (client.isPending) return <Loading />;
  if (client.error) {
    return (
      <div className="space-y-4">
        <Alert>{client.error.message}</Alert>
        <Link to="/app/clientes" className="text-primary hover:underline">
          Volver a clientes
        </Link>
      </div>
    );
  }
  const c = client.data;
  const archived = c.status === 'archived';
  const recordsEditable = can('records.write') && !archived;
  const tabs = [
    { key: 'resumen', label: 'Resumen' },
    can('records.read') && { key: 'expediente', label: 'Expediente' },
    can('records.read') && { key: 'consultas', label: 'Consultas' },
    can('measurements.read') && { key: 'mediciones', label: 'Mediciones' },
    can('nutrition.plans.read') && { key: 'plan', label: 'Plan alimenticio' },
    can('training.routines.read') && {
      key: 'entrenamiento',
      label: 'Entrenamiento',
    },
    can('adherence.read') && { key: 'cumplimiento', label: 'Cumplimiento' },
    can('questionnaires.read') && {
      key: 'cuestionario',
      label: 'Cuestionario',
    },
    (can('measurements.read') || can('adherence.read') || can('questionnaires.read')) && { key: 'avance', label: 'Avance' },
    can('photos.read') && { key: 'fotos', label: 'Fotos' },
    session.features.ai && can('ai.use') && { key: 'ia', label: 'Apoyo IA' },
    can('reminders.manage') && { key: 'recordatorios', label: 'Recordatorios' },
    can('appointments.manage') && { key: 'citas', label: 'Citas' },
    can('messages.manage') && { key: 'mensajes', label: 'Mensajes' },
    (can('records.read') || can('files.upload')) && {
      key: 'documentos',
      label: 'Documentos',
    },
    { key: 'consentimientos', label: 'Consentimientos' },
    can('privacy.manage') && { key: 'privacidad', label: 'Privacidad' },
  ].filter(Boolean) as Array<{ key: string; label: string }>;
  const tab = tabs.find((t) => t.key === params.get('seccion'))?.key ?? 'resumen';
  const guide = showGuide ? onboarding.data : undefined;
  const nextSection = guide && !guide.complete && guide.next ? ONBOARDING_STEPS[guide.next].section : null;
  const goTo = (section: string) => {
    setParams(section === 'resumen' ? {} : { seccion: section }, { replace: true });
    requestAnimationFrame(() => document.getElementById('secciones-cliente')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };

  if (editing) {
    return (
      <div className="space-y-6">
        <PageHeader title={`Editar a ${c.firstName}`} />
        <ClientForm
          client={c}
          submitLabel="Guardar cambios"
          pending={update.isPending}
          serverError={update.error?.message}
          serverFields={fieldErrorsOf(update.error)}
          onSubmit={(input) => update.mutate(input)}
          onCancel={() => setEditing(false)}
        />
      </div>
    );
  }

  const details: Array<[string, string | null]> = [
    ['Identificación', c.nationalId ? maskNationalId(c.nationalId) : null],
    ['Edad', age(c.birthDate)],
    ['Sexo biológico', c.sex === 'female' ? 'Femenino' : c.sex === 'male' ? 'Masculino' : null],
    ['Identidad de género', c.genderIdentity],
    ['Correo', c.email],
    ['Teléfono', c.phone],
    ['Ciudad', c.city],
    ['Ocupación', c.occupation],
    [
      'Contacto de emergencia',
      c.emergencyContact ? [c.emergencyContact.name, c.emergencyContact.relationship, c.emergencyContact.phone].filter(Boolean).join(' · ') : null,
    ],
    ['Etiquetas', c.tags.length ? c.tags.join(', ') : null],
  ];
  const customDetails = (fields.data ?? [])
    .filter((f) => c.customFields[f.key] !== undefined)
    .map((f) => [f.label, `${formatValue(c.customFields[f.key])}${f.unit ? ` ${f.unit}` : ''}`] as [string, string]);

  return (
    <div className="space-y-6">
      <Link to="/app/clientes" className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft aria-hidden className="size-4" />
        Volver a Clientes
      </Link>
      <section className="rounded-xl border bg-card p-5 shadow-[0_1px_2px_rgb(16_24_40/0.04)] sm:p-6">
        <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
          <Initials name={`${c.firstName} ${c.lastName}`} className="size-16 text-2xl ring-4 ring-secondary sm:size-20 sm:text-3xl" />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-bold sm:text-3xl">
                {c.firstName} {c.lastName}
              </h1>
              <Badge tone={statusTone(c.status)}>{CLIENT_STATUS_LABELS[c.status]}</Badge>
            </div>
            <p className="mt-1 text-sm text-muted-foreground">{[`Expediente N.º ${c.code}`, age(c.birthDate), c.city].filter(Boolean).join(' · ')}</p>
          </div>
          {can('clients.write') && !archived && (
            <Button variant="outline" className="self-start sm:self-center" onClick={() => setEditing(true)}>
              <Pencil aria-hidden className="size-4" />
              Editar
            </Button>
          )}
        </div>
      </section>
      {can('records.read') && <FoodAlerts clientId={id} />}
      {!archived && <RecordAlerts clientId={id} />}
      {notice && <Alert tone="info">{notice}</Alert>}
      {(archive.error ?? invite.error) && <Alert>{(archive.error ?? invite.error)?.message}</Alert>}

      {guide && tab === 'resumen' && (
        <OnboardingGuide
          onboarding={guide}
          firstName={c.firstName}
          actions={{
            goTo,
            invite: can('clients.write') && !archived ? { run: () => invite.mutate(), pending: invite.isPending } : undefined,
            edit: can('clients.write') && !archived ? () => setEditing(true) : undefined,
          }}
        />
      )}
      {guide && tab !== 'resumen' && !guide.complete && (
        <OnboardingStrip onboarding={guide} onOpen={() => goTo('resumen')} onNext={goTo} current={tab} />
      )}
      <nav id="secciones-cliente" className="flex scroll-mt-24 gap-1.5 overflow-x-auto pb-1 sm:flex-wrap sm:overflow-visible" aria-label="Secciones del expediente">
        {tabs.map((t) => (
          <button
            key={t.key}
            type="button"
            aria-current={tab === t.key ? 'page' : undefined}
            onClick={() =>
              setParams(t.key === 'resumen' ? {} : { seccion: t.key }, {
                replace: true,
              })
            }
            className={cn(
              'min-h-10 whitespace-nowrap rounded-full px-4 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
              tab === t.key
                ? 'bg-secondary text-secondary-foreground ring-1 ring-primary/30'
                : 'bg-card text-muted-foreground ring-1 ring-border hover:text-foreground hover:ring-primary/40',
            )}
          >
            {t.label}
            {t.key === nextSection && tab !== t.key && (
              <span className="relative ml-1.5 inline-flex size-2 align-middle" title="Paso que sigue">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary/60" />
                <span className="relative inline-flex size-2 rounded-full bg-primary" />
              </span>
            )}
          </button>
        ))}
      </nav>

      {tab === 'expediente' && (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="lg:col-span-2">
            <IntakeSection clientId={id} editable={recordsEditable} />
          </div>
          <div className="lg:col-span-2">
            <ConditionsSection clientId={id} editable={recordsEditable} />
          </div>
        </div>
      )}
      {tab === 'consultas' && <ConsultationsSection clientId={id} editable={recordsEditable} />}
      {tab === 'mediciones' && (
        <MeasurementsSection clientId={id} editable={can('measurements.write') && !archived} profile={{ sex: c.sex ?? null, birthDate: c.birthDate ?? null }} />
      )}
      {tab === 'cumplimiento' && <AdherenceSection clientId={id} />}
      {tab === 'cuestionario' && <QuestionnaireSection clientId={id} editable={can('questionnaires.manage') && !archived} />}
      {tab === 'avance' && <ProgressSection clientId={id} />}
      {tab === 'recordatorios' && <RemindersCard clientId={id} editable={!archived} />}
      {tab === 'citas' && <ClientAppointmentsSection client={{ id, name: `${c.firstName} ${c.lastName}` }} editable={!archived && c.status !== 'discharged'} />}
      {tab === 'plan' && (
        <div className="space-y-6">
          <MealPlansSection clientId={id} editable={can('nutrition.plans.write') && !archived} />
          {/* Medicamentos y suplementos van con la dieta (Saul, 28 dic). */}
          {can('records.read') && <MedicationsSection clientId={id} editable={recordsEditable} />}
        </div>
      )}
      {tab === 'entrenamiento' && <RoutinesSection clientId={id} editable={can('training.routines.write') && !archived} />}
      {tab === 'documentos' && (
        <DocumentsSection clientId={id} canRead={can('records.read')} canUpload={can('files.upload') && !archived} canRetire={recordsEditable} />
      )}
      {tab === 'mensajes' && <ClientChat clientId={id} />}
      {tab === 'fotos' && <PhotoGallery owner={{ kind: 'client', clientId: id }} canUpload={can('photos.manage')} archived={archived} />}
      {tab === 'ia' && <AiSection clientId={id} editable={!archived} />}
      {tab === 'consentimientos' && <ConsentsSection clientId={id} editable={!archived} />}
      {tab === 'privacidad' && (
        <div className="space-y-4">
          <ExportsCard owner={{ kind: 'client', clientId: id }} />
          <RequestsCard owner={{ kind: 'client', clientId: id }} />
        </div>
      )}

      {tab === 'resumen' && (
        <div className="grid items-start gap-6 lg:grid-cols-3">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Datos</CardTitle>
            </CardHeader>
            <CardContent>
              <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                {[...details, ...customDetails]
                  .filter(([, v]) => v)
                  .map(([label, value]) => (
                    <div key={label}>
                      <dt className="text-sm text-muted-foreground">{label}</dt>
                      <dd className="break-words">{value}</dd>
                    </div>
                  ))}
              </dl>
            </CardContent>
          </Card>

          <div className="space-y-6">
            <CareTeamCard client={c} onSaved={onSaved} />

            <Card>
              <CardHeader>
                <CardTitle>Portal del cliente</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3 text-sm">
                {c.hasPortalAccess ? (
                  <p>Ya tiene acceso a su portal con {c.email}.</p>
                ) : !c.email ? (
                  <p className="text-muted-foreground">Agregale un correo para invitarlo a su portal.</p>
                ) : (
                  <>
                    <p className="text-muted-foreground">Desde el portal verá su plan y su rutina, y marcará lo que cumple cada día.</p>
                    {can('clients.write') && !archived && (
                      <Button variant="outline" className="w-full" disabled={invite.isPending} onClick={() => invite.mutate()}>
                        {invite.isPending ? 'Enviando…' : 'Enviar invitación'}
                      </Button>
                    )}
                  </>
                )}
              </CardContent>
            </Card>

            {can('clients.archive') && (
              <Card>
                <CardHeader>
                  <CardTitle>{archived ? 'Cliente archivado' : 'Archivar'}</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 text-sm">
                  <p className="text-muted-foreground">
                    {archived
                      ? 'Se conserva todo su expediente. Al restaurarlo vuelve a contar en los clientes activos del plan.'
                      : 'Los expedientes no se borran: se archivan. Deja de contar en los clientes activos del plan.'}
                  </p>
                  <Button
                    variant="outline"
                    className="w-full"
                    disabled={archive.isPending}
                    onClick={() => {
                      if (archived || window.confirm(`¿Archivar a ${c.firstName} ${c.lastName}?`)) archive.mutate(archived ? 'restore' : 'archive');
                    }}
                  >
                    {archived ? 'Restaurar' : 'Archivar cliente'}
                  </Button>
                </CardContent>
              </Card>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function CareTeamCard({ client, onSaved }: { client: ClientDetail; onSaved: (c: ClientDetail) => void }) {
  const can = useCan();
  const editable = can('clients.write') && client.status !== 'archived';
  const members = useActiveMembers(editable && can('members.read'));
  const [choice, setChoice] = useState('');
  const add = useMutation({
    mutationFn: (membershipId: string) =>
      api<CareTeamMember[]>(`/clients/${client.id}/care-team`, {
        method: 'POST',
        body: { membershipId },
      }),
    onSuccess: (careTeam) => {
      onSaved({ ...client, careTeam });
      setChoice('');
    },
  });
  const remove = useMutation({
    mutationFn: (membershipId: string) =>
      api<CareTeamMember[]>(`/clients/${client.id}/care-team/${membershipId}`, {
        method: 'DELETE',
      }),
    onSuccess: (careTeam) => onSaved({ ...client, careTeam }),
  });
  const inTeam = new Set(client.careTeam.map((m) => m.membershipId));
  const candidates = (members.data ?? []).filter((m) => !inTeam.has(m.id));

  return (
    <Card>
      <CardHeader>
        <CardTitle>Equipo de atención</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        {(add.error ?? remove.error) && <Alert>{(add.error ?? remove.error)?.message}</Alert>}
        {client.careTeam.length === 0 && <p className="text-muted-foreground">Nadie asignado todavía.</p>}
        <ul className="space-y-2">
          {client.careTeam.map((m) => (
            <li key={m.membershipId} className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate">
                {memberName(m)} <span className="text-muted-foreground">· {m.role === 'primary' ? 'principal' : 'apoyo'}</span>
              </span>
              {editable && m.role !== 'primary' && (
                <Button size="sm" variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate(m.membershipId)}>
                  Quitar
                </Button>
              )}
            </li>
          ))}
        </ul>
        {editable && candidates.length > 0 && (
          <div className="flex gap-2">
            <Select aria-label="Agregar al equipo" value={choice} onChange={(e) => setChoice(e.target.value)}>
              <option value="">Agregar a alguien…</option>
              {candidates.map((m) => (
                <option key={m.id} value={m.id}>
                  {memberName(m)} · {m.role.name}
                </option>
              ))}
            </Select>
            <Button variant="outline" disabled={!choice || add.isPending} onClick={() => add.mutate(choice)}>
              Agregar
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
