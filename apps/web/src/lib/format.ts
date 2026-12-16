const dateFmt = new Intl.DateTimeFormat('es-CR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
});
const dateTimeFmt = new Intl.DateTimeFormat('es-CR', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
});

/** "2026-12-16" → "16 dic 2026", sin correr el día por la zona horaria. */
export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '';
  return dateFmt.format(new Date(iso.length === 10 ? `${iso}T12:00:00` : iso));
}

export function formatDateTime(iso: string | null | undefined): string {
  return iso ? dateTimeFmt.format(new Date(iso)) : '';
}

/** Valor para un <input type="datetime-local"> en la hora local. */
export function toLocalInput(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** Del <input type="datetime-local"> a ISO con zona, o '' si está vacío. */
export function fromLocalInput(value: string): string {
  if (!value) return '';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toISOString();
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

const numberFmts = new Map<number, Intl.NumberFormat>();
/** Número con los decimales indicados, en formato de Costa Rica (coma decimal). */
export function formatNumber(value: number, decimals = 1): string {
  let fmt = numberFmts.get(decimals);
  if (!fmt) {
    fmt = new Intl.NumberFormat('es-CR', { minimumFractionDigits: 0, maximumFractionDigits: decimals });
    numberFmts.set(decimals, fmt);
  }
  return fmt.format(value);
}
