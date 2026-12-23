import { type ClientCreateInput, clientCreateSchema, type ClientDetail, type ClientStatus, CLIENT_STATUS_LABELS, validateCustomFields } from '@sn/shared';
import { Activity, Award, CircleCheck, Mars, NotebookPen, Pause, Phone, Siren, Sparkles, UserPlus, UserRound, Venus } from 'lucide-react';
import { useState } from 'react';
import { FormField } from '@/components/form-field';
import { ChoiceTiles } from '@/components/form/choices';
import { FormBlock, FormPage, type SheetStep } from '@/components/form/form-sheet';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { useCan } from '@/features/auth/permissions';
import { zodFieldErrors } from '@/lib/zod-errors';
import { CustomFieldInputs } from './custom-field-inputs';
import { memberName, useActiveMembers, useClientCustomFields } from './queries';

interface Values {
  firstName: string;
  lastName: string;
  birthDate: string;
  nationalId: string;
  sex: '' | 'female' | 'male';
  genderIdentity: string;
  email: string;
  phone: string;
  city: string;
  occupation: string;
  status: Exclude<ClientStatus, 'archived'>;
  primaryMembershipId: string;
  tags: string;
  ecName: string;
  ecPhone: string;
  ecRelationship: string;
  customFields: Record<string, unknown>;
}

function initialValues(client?: ClientDetail): Values {
  return {
    firstName: client?.firstName ?? '',
    lastName: client?.lastName ?? '',
    birthDate: client?.birthDate ?? '',
    nationalId: client?.nationalId ?? '',
    sex: client?.sex ?? '',
    genderIdentity: client?.genderIdentity ?? '',
    email: client?.email ?? '',
    phone: client?.phone ?? '',
    city: client?.city ?? '',
    occupation: client?.occupation ?? '',
    status: client && client.status !== 'archived' ? client.status : 'active',
    primaryMembershipId: client?.primaryMembershipId ?? '',
    tags: client?.tags.join(', ') ?? '',
    ecName: client?.emergencyContact?.name ?? '',
    ecPhone: client?.emergencyContact?.phone ?? '',
    ecRelationship: client?.emergencyContact?.relationship ?? '',
    customFields: { ...(client?.customFields ?? {}) },
  };
}

const STATUSES: Array<Exclude<ClientStatus, 'archived'>> = ['prospect', 'active', 'paused', 'discharged'];

const STATUS_LOOK = {
  prospect: { icon: Sparkles, tone: 'bg-violet-soft text-violet-soft-foreground', description: 'Todavía no empieza' },
  active: { icon: CircleCheck, tone: 'bg-accent-soft text-accent-soft-foreground', description: 'En seguimiento' },
  paused: { icon: Pause, tone: 'bg-warning-soft text-warning-soft-foreground', description: 'Lo retoma después' },
  discharged: { icon: Award, tone: 'bg-info-soft text-info-soft-foreground', description: 'Terminó su proceso' },
};

/**
 * Datos personales del cliente, para crearlo o editarlo. Valida con las mismas
 * reglas que la API; la API vuelve a validar y es la que decide.
 */
export function ClientForm({
  client,
  submitLabel,
  pending,
  serverError,
  serverFields,
  onSubmit,
  onCancel,
}: {
  client?: ClientDetail;
  submitLabel: string;
  pending: boolean;
  serverError?: string | null;
  serverFields?: Record<string, string>;
  onSubmit: (input: ClientCreateInput) => void;
  onCancel?: () => void;
}) {
  const can = useCan();
  const [values, setValues] = useState<Values>(() => initialValues(client));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const fields = useClientCustomFields();
  const members = useActiveMembers(can('clients.all') && can('members.read'));
  const allErrors = { ...serverFields, ...errors };
  const portalLocked = !!client?.hasPortalAccess;

  const set = <K extends keyof Values>(key: K, value: Values[K]) => setValues((v) => ({ ...v, [key]: value }));
  const text = (key: keyof Values) => ({
    id: key,
    value: values[key] as string,
    'aria-invalid': !!allErrors[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => set(key, e.target.value as never),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const payload = {
      firstName: values.firstName,
      lastName: values.lastName,
      birthDate: values.birthDate,
      nationalId: values.nationalId,
      sex: values.sex || null,
      genderIdentity: values.genderIdentity,
      email: values.email,
      phone: values.phone,
      city: values.city,
      occupation: values.occupation,
      status: values.status,
      primaryMembershipId: can('clients.all') ? values.primaryMembershipId || null : undefined,
      tags: values.tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      emergencyContact: { name: values.ecName, phone: values.ecPhone, relationship: values.ecRelationship },
      customFields: values.customFields,
    };
    const parsed = clientCreateSchema.safeParse(payload);
    const next: Record<string, string> = parsed.success ? {} : zodFieldErrors(parsed.error);
    const custom = validateCustomFields(fields.data ?? [], values.customFields, { partial: false });
    if (!custom.ok) for (const [k, m] of Object.entries(custom.errors)) next[`customFields.${k}`] = m;
    setErrors(next);
    if (parsed.success && custom.ok) onSubmit(parsed.data);
  }

  const tags = values.tags
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  const has = (...keys: string[]) => keys.some((k) => allErrors[k]);
  const steps: SheetStep[] = [
    {
      key: 'personal',
      title: 'Quién es',
      icon: UserRound,
      done: !!values.firstName.trim() && !!values.lastName.trim() && !!values.birthDate && !!values.sex,
      hasError: has('firstName', 'lastName', 'nationalId', 'birthDate', 'sex', 'genderIdentity'),
      content: (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="firstName" label="Nombre *" error={allErrors.firstName}>
              <Input autoComplete="off" autoFocus={!client} {...text('firstName')} />
            </FormField>
            <FormField id="lastName" label="Apellidos *" error={allErrors.lastName}>
              <Input autoComplete="off" {...text('lastName')} />
            </FormField>
            <FormField id="nationalId" label="Cédula o identificación" hint="Se guarda cifrada." error={allErrors.nationalId}>
              <Input autoComplete="off" {...text('nationalId')} />
            </FormField>
            <FormField id="birthDate" label="Fecha de nacimiento" error={allErrors.birthDate}>
              <Input type="date" {...text('birthDate')} />
            </FormField>
          </div>
          <FormField id="sex" label="Sexo biológico" group hint="Se usa en las fórmulas de las mediciones." error={allErrors.sex}>
            <ChoiceTiles<'female' | 'male'>
              name="sex"
              size="sm"
              columns="grid-cols-2 sm:grid-cols-2"
              options={[
                { value: 'female', label: 'Femenino', icon: Venus, tone: 'bg-violet-soft text-violet-soft-foreground' },
                { value: 'male', label: 'Masculino', icon: Mars, tone: 'bg-info-soft text-info-soft-foreground' },
              ]}
              value={values.sex}
              onChange={(x) => set('sex', x)}
            />
          </FormField>
          {values.sex && (
            <Button type="button" variant="link" className="-mt-3 h-auto p-0" onClick={() => set('sex', '')}>
              Dejar sin indicar
            </Button>
          )}
          <FormField id="genderIdentity" label="Identidad de género (opcional)" error={allErrors.genderIdentity}>
            <Input {...text('genderIdentity')} />
          </FormField>
        </>
      ),
    },
    {
      key: 'contact',
      title: 'Contacto',
      icon: Phone,
      done: !!values.email.trim() || !!values.phone.trim(),
      hasError: has('email', 'phone', 'city', 'occupation'),
      content: (
        <>
          <FormField id="email" label="Correo" hint={portalLocked ? undefined : 'Con el correo se le puede invitar al portal.'} error={allErrors.email}>
            <Input type="email" inputMode="email" disabled={portalLocked} {...text('email')} />
            {portalLocked && <p className="mt-1.5 text-xs text-muted-foreground">Tiene acceso al portal: el correo lo cambia el cliente.</p>}
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="phone" label="Teléfono" error={allErrors.phone}>
              <Input type="tel" inputMode="tel" {...text('phone')} />
            </FormField>
            <FormField id="city" label="Ciudad" error={allErrors.city}>
              <Input {...text('city')} />
            </FormField>
          </div>
          <FormField id="occupation" label="Ocupación" error={allErrors.occupation}>
            <Input {...text('occupation')} />
          </FormField>
        </>
      ),
    },
    {
      key: 'follow',
      title: 'Seguimiento',
      icon: Activity,
      done: !!values.status,
      hasError: has('status', 'primaryMembershipId', 'tags'),
      content: (
        <>
          <FormField id="status" label="Estado" group error={allErrors.status}>
            <ChoiceTiles
              name="status"
              size="sm"
              columns="sm:grid-cols-2"
              options={STATUSES.map((st) => ({ value: st, label: CLIENT_STATUS_LABELS[st], ...STATUS_LOOK[st] }))}
              value={values.status}
              onChange={(x) => set('status', x)}
            />
          </FormField>
          {can('clients.all') && members.data && (
            <FormField id="primaryMembershipId" label="Profesional principal" error={allErrors.primaryMembershipId}>
              <Select id="primaryMembershipId" value={values.primaryMembershipId} onChange={(e) => set('primaryMembershipId', e.target.value)}>
                <option value="">Sin asignar</option>
                {members.data.map((m) => (
                  <option key={m.id} value={m.id}>
                    {memberName(m)} · {m.role.name}
                  </option>
                ))}
              </Select>
            </FormField>
          )}
          <FormField id="tags" label="Etiquetas" hint="Separadas por coma." error={allErrors.tags}>
            <Input {...text('tags')} placeholder="Por ejemplo: deportista, vegetariano" />
            {tags.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {tags.map((t, i) => (
                  <Badge key={`${t}-${i}`} tone="primary" className="animate-pop">
                    {t}
                  </Badge>
                ))}
              </div>
            )}
          </FormField>
        </>
      ),
    },
    {
      key: 'emergency',
      title: fields.data?.length ? 'Emergencia y más' : 'Emergencia',
      icon: Siren,
      done: !!values.ecName.trim() && !!values.ecPhone.trim(),
      hasError: has('emergencyContact.name', 'emergencyContact.phone', 'emergencyContact.relationship') || Object.keys(allErrors).some((k) => k.startsWith('customFields.')),
      content: (
        <>
          <FormBlock title="Contacto de emergencia" icon={Siren} description="A quién llamar si algo pasa en una consulta.">
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="ecName" label="Nombre" error={allErrors['emergencyContact.name']}>
                <Input {...text('ecName')} />
              </FormField>
              <FormField id="ecPhone" label="Teléfono" error={allErrors['emergencyContact.phone']}>
                <Input type="tel" inputMode="tel" {...text('ecPhone')} />
              </FormField>
            </div>
            <FormField id="ecRelationship" label="Parentesco" error={allErrors['emergencyContact.relationship']}>
              <Input {...text('ecRelationship')} placeholder="Por ejemplo: hermana" />
            </FormField>
          </FormBlock>
          {!!fields.data?.length && (
            <FormBlock title="Datos adicionales" icon={NotebookPen}>
              <CustomFieldInputs
                definitions={fields.data}
                values={values.customFields}
                errors={allErrors}
                onChange={(key, value) => setValues((v) => ({ ...v, customFields: { ...v.customFields, [key]: value } }))}
              />
            </FormBlock>
          )}
        </>
      ),
    },
  ];

  return (
    <FormPage
      onClose={onCancel}
      onSubmit={submit}
      icon={client ? UserRound : UserPlus}
      eyebrow={client ? 'Ficha del cliente' : 'Nuevo cliente'}
      title={values.firstName.trim() ? `${values.firstName.trim()} ${values.lastName.trim()}`.trim() : client ? 'Datos del cliente' : 'Contanos de tu cliente'}
      description={client ? 'Cambiá lo que haga falta y guardá.' : 'Solo el nombre y los apellidos son obligatorios; lo demás se puede completar después.'}
      steps={steps}
      pending={pending}
      error={serverError}
      submitLabel={submitLabel}
    />
  );
}
