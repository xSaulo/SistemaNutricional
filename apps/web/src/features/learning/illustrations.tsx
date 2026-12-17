import { GUIDE_ILLUSTRATIONS, type GuideIllustration } from '@sn/shared';
import type { ReactNode } from 'react';

/*
 * Ilustraciones de las guías, dibujadas en SVG. Usan el color del texto y el
 * color principal de la marca de la organización (sin colores fijos).
 */

const line = 'stroke-current fill-none';
const soft = 'fill-primary/15 stroke-current';
const accent = 'fill-primary stroke-current';
const label = 'fill-current stroke-none';

const drawings: Record<GuideIllustration, ReactNode> = {
  balanza: (
    <>
      <rect x="40" y="80" width="120" height="40" rx="8" className={soft} />
      <rect x="62" y="90" width="44" height="20" rx="3" className="fill-background stroke-current" />
      <text x="84" y="105" textAnchor="middle" fontSize="12" className={label}>
        150 g
      </text>
      <circle cx="130" cy="100" r="7" className={accent} />
      <ellipse cx="100" cy="74" rx="62" ry="8" className={line} />
      <path d="M58 70 Q70 46 100 46 Q130 46 142 70" className={soft} />
      <path d="M86 52 q6 -10 14 -2 q8 -10 14 2" className={line} />
    </>
  ),
  tara: (
    <>
      <rect x="30" y="40" width="140" height="70" rx="10" className={soft} />
      <rect x="48" y="52" width="70" height="30" rx="4" className="fill-background stroke-current" />
      <text x="83" y="73" textAnchor="middle" fontSize="16" fontWeight="600" className={label}>
        0 g
      </text>
      <rect x="128" y="56" width="30" height="22" rx="11" className={accent} />
      <text x="143" y="71" textAnchor="middle" fontSize="8" className="fill-primary-foreground stroke-none">
        TARA
      </text>
      <path d="M150 96 l-8 -10 m8 10 l4 -12" className="stroke-primary fill-none" strokeWidth="3" strokeLinecap="round" />
    </>
  ),
  tazas: (
    <>
      <path d="M20 50 h56 l-6 50 h-44 z" className={soft} />
      <path d="M76 58 q16 2 10 22 q-4 10 -14 8" className={line} />
      <text x="48" y="82" textAnchor="middle" fontSize="10" className={label}>
        1
      </text>
      <path d="M98 64 h42 l-5 36 h-32 z" className={soft} />
      <text x="119" y="88" textAnchor="middle" fontSize="10" className={label}>
        ½
      </text>
      <path d="M150 76 h32 l-4 24 h-24 z" className={soft} />
      <text x="166" y="94" textAnchor="middle" fontSize="9" className={label}>
        ¼
      </text>
      <line x1="10" y1="104" x2="190" y2="104" className={line} />
    </>
  ),
  cucharas: (
    <>
      <ellipse cx="60" cy="70" rx="26" ry="16" className={soft} />
      <rect x="84" y="66" width="80" height="8" rx="4" className={line} />
      <text x="60" y="106" textAnchor="middle" fontSize="10" className={label}>
        1 cucharada
      </text>
      <ellipse cx="150" cy="40" rx="14" ry="9" className={soft} />
      <rect x="163" y="37" width="30" height="6" rx="3" className={line} />
      <text x="150" y="20" textAnchor="middle" fontSize="10" className={label}>
        1 cucharadita
      </text>
    </>
  ),
  'mano-palma': (
    <>
      <rect x="70" y="56" width="60" height="64" rx="18" className={soft} />
      <path d="M76 58 v-30 a6 6 0 0 1 12 0 v26 M90 54 v-38 a6 6 0 0 1 12 0 v36 M104 54 v-34 a6 6 0 0 1 12 0 v34 M118 58 v-26 a6 6 0 0 1 12 0 v32" className={line} />
      <path d="M70 84 q-20 -10 -24 -26 a6 6 0 0 1 10 -4 l14 18" className={line} />
      <rect x="80" y="70" width="40" height="34" rx="10" className="fill-primary/35 stroke-none" />
    </>
  ),
  'mano-puno': (
    <>
      <rect x="60" y="40" width="80" height="70" rx="22" className={soft} />
      <path d="M64 62 h72 M64 80 h72" className={line} />
      <path d="M84 40 v20 M104 40 v20 M122 42 v18" className={line} />
      <path d="M60 70 q-14 2 -12 18 q2 10 18 10" className={line} />
    </>
  ),
  'mano-ahuecada': (
    <>
      <path d="M40 60 q60 70 120 0" className={soft} />
      <path d="M40 60 q60 30 120 0" className={line} />
      <circle cx="84" cy="68" r="5" className={accent} />
      <circle cx="98" cy="72" r="5" className={accent} />
      <circle cx="112" cy="68" r="5" className={accent} />
      <circle cx="104" cy="62" r="5" className={accent} />
      <circle cx="90" cy="62" r="5" className={accent} />
    </>
  ),
  pulgar: (
    <>
      <rect x="64" y="66" width="72" height="54" rx="18" className={soft} />
      <path d="M68 84 h64 M68 100 h64" className={line} />
      <rect x="86" y="18" width="24" height="54" rx="12" className={soft} />
      <rect x="90" y="22" width="16" height="16" rx="6" className="fill-primary/40 stroke-none" />
      <path d="M86 46 h24" className="stroke-primary fill-none" strokeDasharray="3 3" />
    </>
  ),
  vaso: (
    <>
      <path d="M40 30 h50 l-6 84 h-38 z" className={line} />
      <path d="M43 62 h44 l-3.5 52 h-37 z" className="fill-primary/30 stroke-none" />
      <text x="65" y="128" textAnchor="middle" fontSize="10" className={label}>
        250 ml
      </text>
      <rect x="120" y="36" width="40" height="80" rx="10" className={soft} />
      <rect x="130" y="22" width="20" height="14" rx="3" className={line} />
      <text x="140" y="128" textAnchor="middle" fontSize="10" className={label}>
        500 ml
      </text>
    </>
  ),
  plato: (
    <>
      <circle cx="100" cy="70" r="56" className={line} />
      <circle cx="100" cy="70" r="46" className="fill-none stroke-current" />
      <path d="M100 24 v92" className={line} />
      <path d="M100 70 h46" className={line} />
      <path d="M100 24 a46 46 0 0 0 0 92 z" className="fill-primary/25 stroke-none" />
      <text x="76" y="74" textAnchor="middle" fontSize="9" className={label}>
        Verduras
      </text>
      <text x="124" y="54" textAnchor="middle" fontSize="9" className={label}>
        Proteína
      </text>
      <text x="124" y="92" textAnchor="middle" fontSize="8" className={label}>
        Harinas
      </text>
    </>
  ),
};

/** Una ilustración con su texto debajo. */
export function GuideFigure({ name, caption }: { name: GuideIllustration; caption?: string }) {
  const text = caption ?? GUIDE_ILLUSTRATIONS[name];
  return (
    <figure className="mx-auto max-w-xs text-center">
      <svg viewBox="0 0 200 140" role="img" aria-label={text} className="h-auto w-full text-foreground" strokeWidth="2" strokeLinejoin="round">
        {drawings[name]}
      </svg>
      <figcaption className="mt-1 text-sm text-muted-foreground">{text}</figcaption>
    </figure>
  );
}
