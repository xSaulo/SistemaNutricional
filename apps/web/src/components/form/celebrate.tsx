import { PartyPopper } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';

/**
 * Celebración al guardar (D147): un aviso con un visto que se dibuja y, cuando
 * algo queda completo, confeti. Vive fuera del formulario para verse aunque el
 * formulario se cierre. Con «menos movimiento» solo queda el aviso.
 */
type Celebration = { id: number; title: string; description?: string; big?: boolean; dismissed?: boolean };

let current: Celebration | null = null;
let seq = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function celebrate(c: Omit<Celebration, 'id'>) {
  current = { ...c, id: ++seq };
  emit();
}

/** Quita el aviso que se esté mostrando (por ejemplo, si lo que se celebró se deshizo). */
export function dismissCelebration() {
  if (!current) return;
  current = { ...current, id: ++seq, dismissed: true };
  emit();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

const COLORS = ['var(--primary)', 'var(--accent)', 'var(--info-soft-foreground)', 'var(--violet-soft-foreground)', 'var(--warning-soft-foreground)', 'var(--attention)'];

export function CelebrationHost() {
  const c = useSyncExternalStore(subscribe, () => current);
  const [shown, setShown] = useState<Celebration | null>(null);

  useEffect(() => {
    if (!c) return;
    if (c.dismissed) {
      setShown(null);
      return;
    }
    setShown(c);
    const t = setTimeout(() => setShown((s) => (s?.id === c.id ? null : s)), c.big ? 3600 : 2600);
    return () => clearTimeout(t);
  }, [c]);

  return (
    <div aria-live="polite" role="status" className="pointer-events-none fixed inset-0 z-[60]">
      {shown && (
        <>
          {shown.big && <Confetti key={`c${shown.id}`} />}
          <div
            key={shown.id}
            className="toast-in absolute bottom-24 left-1/2 flex w-[min(92vw,24rem)] -translate-x-1/2 items-center gap-3 rounded-2xl border bg-card p-3 pr-5 shadow-[0_12px_40px_-8px_rgb(47_58_74/0.25)] md:bottom-8"
          >
            <span className="grid size-11 shrink-0 place-items-center rounded-full bg-primary text-primary-foreground animate-ring">
              {shown.big ? (
                <PartyPopper aria-hidden className="animate-check size-5" />
              ) : (
                <svg viewBox="0 0 24 24" className="size-6" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path className="draw-check" d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              )}
            </span>
            <span className="min-w-0">
              <span className="block font-semibold">{shown.title}</span>
              {shown.description && <span className="block text-sm text-muted-foreground">{shown.description}</span>}
            </span>
          </div>
        </>
      )}
    </div>
  );
}

function Confetti() {
  const pieces = Array.from({ length: 36 }, (_, i) => {
    const angle = (i / 36) * Math.PI * 2 + (i % 3) * 0.2;
    const dist = 140 + ((i * 37) % 120);
    return {
      i,
      dx: `${Math.cos(angle) * dist}px`,
      dy: `${Math.sin(angle) * dist - 120}px`,
      rot: `${(i * 67) % 540}deg`,
      color: COLORS[i % COLORS.length],
      delay: `${(i % 6) * 25}ms`,
      round: i % 4 === 0,
    };
  });
  return (
    <div aria-hidden className="absolute bottom-40 left-1/2 md:bottom-24">
      {pieces.map((p) => (
        <span
          key={p.i}
          className="confetti-piece absolute block"
          style={
            {
              '--dx': p.dx,
              '--dy': p.dy,
              '--rot': p.rot,
              background: p.color,
              width: p.round ? 8 : 6,
              height: p.round ? 8 : 12,
              borderRadius: p.round ? 999 : 2,
              animationDelay: p.delay,
            } as React.CSSProperties
          }
        />
      ))}
    </div>
  );
}
