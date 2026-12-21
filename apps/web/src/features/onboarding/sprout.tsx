import { cn } from '@/lib/cn';

/**
 * Ilustración del arranque (D144, diseño «Brote»): una maceta cuya planta crece
 * con cada paso listo y florece cuando el plan queda en marcha. Colores del tema.
 */
export function Sprout({ done, total, className }: { done: number; total: number; className?: string }) {
  const ratio = total ? Math.min(1, done / total) : 0;
  const complete = total > 0 && done >= total;
  // Tallo: de la tierra (y=86) hacia arriba según el avance.
  const top = 86 - 14 - ratio * 46;
  const leaves = Math.max(0, Math.min(done, total));
  const leafAt = (i: number) => 82 - ((i + 1) / Math.max(total, 1)) * (82 - top - 4);
  return (
    <svg viewBox="0 0 120 120" role="img" aria-label={complete ? 'Planta florecida: plan en marcha' : `Planta creciendo: ${done} de ${total} pasos`} className={cn('overflow-visible', className)}>
      <circle cx="60" cy="58" r="54" className="fill-secondary" />
      <circle cx="60" cy="58" r="54" className="fill-none stroke-primary/15" strokeWidth="2" />
      {/* Tallo */}
      <path d={`M60 86 C 60 ${(86 + top) / 2 + 4}, 58 ${(86 + top) / 2 - 4}, 60 ${top}`} className="fill-none stroke-primary transition-all duration-700" strokeWidth="3.5" strokeLinecap="round" />
      {/* Hojas, una por paso listo, alternando lados */}
      {Array.from({ length: leaves }, (_, i) => {
        const y = leafAt(i);
        const left = i % 2 === 0;
        return (
          <path
            key={i}
            d={left ? `M60 ${y} C 50 ${y - 2}, 44 ${y - 10}, 42 ${y - 16} C 50 ${y - 16}, 58 ${y - 10}, 60 ${y}` : `M60 ${y} C 70 ${y - 2}, 76 ${y - 10}, 78 ${y - 16} C 70 ${y - 16}, 62 ${y - 10}, 60 ${y}`}
            className="animate-pop fill-primary/80 stroke-primary"
            strokeWidth="1"
            style={{ animationDelay: `${i * 60}ms` }}
          />
        );
      })}
      {/* Brote o flor en la punta */}
      {complete ? (
        <g className="animate-pop">
          {[0, 72, 144, 216, 288].map((a) => (
            <ellipse key={a} cx="60" cy={top - 7} rx="5" ry="8" transform={`rotate(${a} 60 ${top})`} className="fill-accent stroke-primary" strokeWidth="1" />
          ))}
          <circle cx="60" cy={top} r="4.5" className="fill-warning-soft stroke-primary" strokeWidth="1" />
        </g>
      ) : (
        <ellipse cx="60" cy={top - 3} rx="4" ry="6" className="fill-accent stroke-primary transition-all duration-700" strokeWidth="1" />
      )}
      {/* Maceta */}
      <path d="M38 86 h44 l-5 24 a4 4 0 0 1 -4 3 h-26 a4 4 0 0 1 -4 -3 z" className="fill-card stroke-primary" strokeWidth="2" strokeLinejoin="round" />
      <rect x="35" y="82" width="50" height="8" rx="3" className="fill-ink-2 stroke-primary" strokeWidth="2" />
    </svg>
  );
}
