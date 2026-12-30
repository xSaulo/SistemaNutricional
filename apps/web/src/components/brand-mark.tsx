import { useId } from 'react';
import { cn } from '@/lib/cn';

/**
 * Logo provisional del sistema (D173): un tazón con una hoja que brota y una
 * fruta, sobre un cuadro con degradado pastel. Es propio, no viene de otra
 * marca. Se usa cuando la organización no subió su logo, y en el ícono de la app.
 * Los colores son los del tema: el degradado va de la menta al cielo y al lila.
 */
export function BrandMark({ className, title }: { className?: string; title?: string }) {
  const id = useId().replace(/:/g, '');
  return (
    <svg
      viewBox="0 0 48 48"
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      className={cn('size-10 shrink-0', className)}
    >
      <defs>
        <linearGradient id={`bm-bg-${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--accent)" />
          <stop offset="0.55" stopColor="#9cc4ff" />
          <stop offset="1" stopColor="#c4b2ff" />
        </linearGradient>
      </defs>
      <rect width="48" height="48" rx="14" fill={`url(#bm-bg-${id})`} />
      {/* Hoja que brota del tazón. */}
      <path d="M21.6 28.4C15.2 24.4 14.6 13.4 24.8 7.2c3.4 8.9 2.2 17.1-3.2 21.2Z" fill="var(--primary)" />
      <path d="M21.8 27.6c.5-5.8 1.4-11.2 3.2-16.6" fill="none" stroke="#e6f6f3" strokeWidth="1.4" strokeLinecap="round" />
      {/* Fruta. */}
      <circle cx="31.5" cy="20.5" r="6.4" fill="#ffb38a" />
      <path d="M31.6 14.3c.6-1.8 1.9-3 3.6-3.4" fill="none" stroke="var(--primary)" strokeWidth="1.6" strokeLinecap="round" />
      {/* Tazón. */}
      <path d="M6.5 27h35c0 8.4-7.8 13.8-17.5 13.8S6.5 35.4 6.5 27Z" fill="#ffffff" />
      <path d="M10.6 31.4c2.4 3.9 7.3 6.2 13.4 6.2" fill="none" stroke="var(--accent)" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}
