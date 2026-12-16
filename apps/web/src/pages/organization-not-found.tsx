import { FullPageMessage } from '@/components/full-page-message';

export function OrganizationNotFound() {
  return (
    <FullPageMessage
      title="No encontramos esta clínica"
      description="Revisá la dirección. Cada organización entra por su propio enlace, por ejemplo clinica.tudominio.com."
    />
  );
}
