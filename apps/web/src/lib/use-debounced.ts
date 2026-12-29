import { useEffect, useState } from 'react';

/** El valor, pero hasta que deja de cambiar por `ms` milisegundos (para búsquedas). */
export function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return settled;
}
