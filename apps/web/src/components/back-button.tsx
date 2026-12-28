import { ArrowLeft } from 'lucide-react';
import { Link } from 'react-router';
import { cn } from '@/lib/cn';

/**
 * Botón para volver a la pantalla anterior (D152): siempre la flecha a la
 * izquierda y la palabra «Volver», con forma de botón para que se reconozca a
 * primera vista. `to` lleva a una dirección; `onClick` vuelve dentro de la misma
 * pantalla. `where` dice adónde se vuelve, para lectores de pantalla y al pasar
 * el puntero («Volver a la agenda»).
 */
type Props = {
  /** Adónde se vuelve, por ejemplo «a la agenda». */
  where?: string;
  className?: string;
} & ({ to: string; onClick?: never } | { onClick: () => void; to?: never });

export const backButtonClass = cn(
  'group inline-flex min-h-10 items-center gap-2 self-start rounded-full border border-input bg-card py-1 pl-1 pr-4 text-sm font-semibold text-foreground shadow-[0_1px_2px_rgb(16_24_40/0.04)] transition-[color,background-color,border-color,transform] hover:border-primary/40 hover:bg-secondary/60 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
);

function Inner() {
  return (
    <>
      <span className="grid size-8 place-items-center rounded-full bg-secondary text-primary transition-transform group-hover:-translate-x-0.5">
        <ArrowLeft aria-hidden className="size-4" />
      </span>
      Volver
    </>
  );
}

export function BackButton({ where, className, ...rest }: Props) {
  const label = where ? `Volver ${where}` : undefined;
  if (rest.to !== undefined) {
    return (
      <Link to={rest.to} aria-label={label} title={label} className={cn(backButtonClass, className)}>
        <Inner />
      </Link>
    );
  }
  return (
    <button type="button" onClick={rest.onClick} aria-label={label} title={label} className={cn(backButtonClass, className)}>
      <Inner />
    </button>
  );
}
