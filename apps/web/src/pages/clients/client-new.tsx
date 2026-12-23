import type { ClientCreateInput, ClientDetail } from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { celebrate } from '@/components/form/celebrate';
import { PageHeader } from '@/components/page-header';
import { ClientForm } from '@/features/clients/client-form';
import { clientKey } from '@/features/clients/queries';
import { api, fieldErrorsOf } from '@/lib/api';

export function ClientNewPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const create = useMutation({
    mutationFn: (input: ClientCreateInput) => api<ClientDetail>('/clients', { method: 'POST', body: input }),
    onSuccess: (client) => {
      qc.setQueryData(clientKey(client.id), client);
      qc.invalidateQueries({ queryKey: ['clients'] });
      celebrate({ title: `¡${client.firstName} ya está en la clínica!`, description: 'Seguí la guía de arranque para dejar su plan en marcha.', big: true });
      navigate(`/app/clientes/${client.id}`, { replace: true });
    },
  });
  return (
    <div className="space-y-6">
      <PageHeader title="Nuevo cliente" description="El número de expediente se asigna solo." />
      <ClientForm
        submitLabel="Crear cliente"
        pending={create.isPending}
        serverError={create.error?.message}
        serverFields={fieldErrorsOf(create.error)}
        onSubmit={(input) => create.mutate(input)}
        onCancel={() => navigate('/app/clientes')}
      />
    </div>
  );
}
