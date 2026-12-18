import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { Link, useSearchParams } from 'react-router';
import { Alert } from '@/components/ui/alert';
import { AuthLayout } from '@/layouts/auth-layout';
import { api } from '@/lib/api';

/** Confirma el correo con el enlace que mandamos al registrarse. */
export function VerifyEmailPage() {
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const verify = useMutation({ mutationFn: () => api<void>('/auth/verify-email', { method: 'POST', body: { token } }) });
  const { mutate } = verify;
  // El token sirve una sola vez: en desarrollo React corre el efecto dos veces y
  // la segunda llamada fallaba, así que la pantalla decía que no se pudo aunque sí.
  const sent = useRef<string | null>(null);

  useEffect(() => {
    if (!token || sent.current === token) return;
    sent.current = token;
    mutate();
  }, [token, mutate]);

  const title = verify.isSuccess ? 'Correo confirmado' : verify.isError || !token ? 'No pudimos confirmar el correo' : 'Confirmando…';
  return (
    <AuthLayout title={title}>
      <div className="space-y-4 text-sm">
        {verify.isError && <Alert>{verify.error.message}</Alert>}
        {!token && <Alert>Al enlace le falta información.</Alert>}
        {verify.isSuccess && <p>Listo, ya confirmamos tu dirección de correo.</p>}
        <Link to="/ingresar" className="text-primary hover:underline">
          Ir a ingresar
        </Link>
      </div>
    </AuthLayout>
  );
}
