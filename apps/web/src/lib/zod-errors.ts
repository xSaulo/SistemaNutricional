import type { z } from 'zod';

/** Primer error de cada campo de un resultado de safeParse, con rutas como "emergencyContact.name". */
export function zodFieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.join('.');
    if (key && !(key in out)) out[key] = issue.message;
  }
  return out;
}
