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

const timeFmt = new Intl.DateTimeFormat('es-CR', { hour: 'numeric', minute: '2-digit' });
const weekdayFmt = new Intl.DateTimeFormat('es-CR', { weekday: 'long', day: 'numeric' });
const shortDateFmt = new Intl.DateTimeFormat('es-CR', { day: 'numeric', month: 'short' });

/**
 * Una fecha y hora cercana como se dice: «Hoy, 5:00 p. m.», «Mañana, 9:30 a. m.»,
 * «Viernes 2, 7:00 a. m.» en la semana, y «15 ene, 8:00 a. m.» más adelante
 * (con el año solo si es otro).
 */
export function formatWhenNear(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return '';
  const at = new Date(iso);
  const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((dayStart(at) - dayStart(now)) / 86_400_000);
  const time = timeFmt.format(at);
  const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
  if (days === 0) return `Hoy, ${time}`;
  if (days === 1) return `Mañana, ${time}`;
  if (days === -1) return `Ayer, ${time}`;
  if (days > 1 && days < 7) return `${cap(weekdayFmt.format(at))}, ${time}`;
  if (at.getFullYear() === now.getFullYear()) return `${shortDateFmt.format(at)}, ${time}`;
  return formatDateTime(iso);
}

/**
 * Cuándo fue algo, corto, para listas como la bandeja de mensajes: la hora si
 * fue hoy, «Ayer», el día de la semana si fue esta semana, y si no «16 dic»
 * (con el año solo si es otro).
 */
export function formatWhenShort(iso: string | null | undefined, now: Date = new Date()): string {
  if (!iso) return '';
  const at = new Date(iso);
  const dayStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const days = Math.round((dayStart(now) - dayStart(at)) / 86_400_000);
  if (days <= 0) return timeFmt.format(at);
  if (days === 1) return 'Ayer';
  if (days < 7) {
    const w = new Intl.DateTimeFormat('es-CR', { weekday: 'long' }).format(at);
    return w.charAt(0).toUpperCase() + w.slice(1);
  }
  return at.getFullYear() === now.getFullYear() ? shortDateFmt.format(at) : dateFmt.format(at);
}
