/** "AAAA-MM-DD" que existe en el calendario (rechaza el 30 de febrero). */
export function isRealDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

const longDateFmt = new Intl.DateTimeFormat('es-CR', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });

/** "2027-01-31" → "31 de enero de 2027", sin correr el día por la zona horaria. */
export function formatLongDate(date: string): string {
  return longDateFmt.format(new Date(`${date.slice(0, 10)}T12:00:00Z`));
}

/**
 * Cierra una oración con un punto, sin duplicarlo cuando el texto ya termina en
 * punto (por ejemplo una hora como «9:00 a. m.»).
 */
export function sentence(text: string): string {
  return text.endsWith('.') ? text : `${text}.`;
}
