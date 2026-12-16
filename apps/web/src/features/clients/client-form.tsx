import { type ClientCreateInput, clientCreateSchema, type ClientDetail, type ClientStatus, CLIENT_STATUS_LABELS, validateCustomFields } from '@sn/shared';
import { useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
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

  return (
    <form className="space-y-6" noValidate onSubmit={submit}>
      {serverError && <Alert>{serverError}</Alert>}
      <Card>
        <CardHeader>
          <CardTitle>Datos personales</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField id="firstName" label="Nombre *" error={allErrors.firstName}>
            <Input autoComplete="off" {...text('firstName')} />
          </FormField>
          <FormField id="lastName" label="Apellidos *" error={allErrors.lastName}>
            <Input autoComplete="off" {...text('lastName')} />
          </FormField>
          <FormField id="nationalId" label="Cédula o identificación" error={allErrors.nationalId}>
            <Input autoComplete="off" {...text('nationalId')} />
          </FormField>
          <FormField id="birthDate" label="Fecha de nacimiento" error={allErrors.birthDate}>
            <Input type="date" {...text('birthDate')} />
          </FormField>
          <FormField id="sex" label="Sexo biológico" error={allErrors.sex}>
            <Select id="sex" value={values.sex} onChange={(e) => set('sex', e.target.value as Values['sex'])}>
              <option value="">Sin indicar</option>
              <option value="female">Femenino</option>
              <option value="male">Masculino</option>
            </Select>
          </FormField>
          <FormField id="genderIdentity" label="Identidad de género (opcional)" error={allErrors.genderIdentity}>
            <Input {...text('genderIdentity')} />
          </FormField>
          <FormField id="occupation" label="Ocupación" error={allErrors.occupation}>
            <Input {...text('occupation')} />
          </FormField>
          <FormField id="email" label="Correo" error={allErrors.email}>
            <Input type="email" inputMode="email" disabled={portalLocked} {...text('email')} />
            {portalLocked && <p className="text-xs text-muted-foreground">Tiene acceso al portal: el correo lo cambia el cliente.</p>}
          </FormField>
          <FormField id="phone" label="Teléfono" error={allErrors.phone}>
            <Input type="tel" inputMode="tel" {...text('phone')} />
          </FormField>
          <FormField id="city" label="Ciudad" error={allErrors.city}>
            <Input {...text('city')} />
          </FormField>
          <FormField id="tags" label="Etiquetas (separadas por coma)" error={allErrors.tags}>
            <Input {...text('tags')} />
          </FormField>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Seguimiento</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-2">
          <FormField id="status" label="Estado" error={allErrors.status}>
            <Select id="status" value={values.status} onChange={(e) => set('status', e.target.value as Values['status'])}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {CLIENT_STATUS_LABELS[s]}
                </option>
              ))}
            </Select>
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
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Contacto de emergencia</CardTitle>
        </CardHeader>
        <CardContent className="grid gap-4 sm:grid-cols-3">
          <FormField id="ecName" label="Nombre" error={allErrors['emergencyContact.name']}>
            <Input {...text('ecName')} />
          </FormField>
          <FormField id="ecPhone" label="Teléfono" error={allErrors['emergencyContact.phone']}>
            <Input type="tel" inputMode="tel" {...text('ecPhone')} />
          </FormField>
          <FormField id="ecRelationship" label="Parentesco" error={allErrors['emergencyContact.relationship']}>
            <Input {...text('ecRelationship')} />
          </FormField>
        </CardContent>
      </Card>

      {!!fields.data?.length && (
        <Card>
          <CardHeader>
            <CardTitle>Datos adicionales</CardTitle>
          </CardHeader>
          <CardContent>
            <CustomFieldInputs
              definitions={fields.data}
              values={values.customFields}
              errors={allErrors}
              onChange={(key, value) => setValues((v) => ({ ...v, customFields: { ...v.customFields, [key]: value } }))}
            />
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap justify-end gap-2">
        {onCancel && (
          <Button type="button" variant="outline" onClick={onCancel}>
            Cancelar
          </Button>
        )}
        <Button type="submit" disabled={pending}>
          {pending ? 'Guardando…' : submitLabel}
        </Button>
      </div>
    </form>
  );
}
