import { FileText, ImageIcon, type LucideIcon, UploadCloud, X } from 'lucide-react';
import { useRef, useState } from 'react';
import { cn } from '@/lib/cn';
import { formatBytes } from '@/lib/format';

/**
 * Zona para soltar o elegir un archivo (D147). Por dentro es un `<input
 * type="file">` normal; se puede tocar, usar con teclado o soltar el archivo.
 */
export function FileDrop({
  id,
  accept,
  file,
  onPick,
  invalid,
  title = 'Soltá el archivo aquí o tocá para elegirlo',
  hint,
  icon: Icon = UploadCloud,
}: {
  id: string;
  accept: string;
  file: File | null;
  onPick: (file: File | null) => void;
  invalid?: boolean;
  title?: string;
  hint?: string;
  icon?: LucideIcon;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const FileIcon = file?.type.startsWith('image/') ? ImageIcon : FileText;

  return (
    <div data-choice-filled={String(!!file)}>
      <input
        ref={input}
        id={id}
        type="file"
        accept={accept}
        aria-invalid={invalid || undefined}
        className="peer sr-only"
        onChange={(e) => onPick(e.target.files?.[0] ?? null)}
      />
      {file ? (
        <div className="animate-pop flex items-center gap-3 rounded-xl border border-primary/40 bg-secondary/60 p-3">
          <span className="grid size-11 shrink-0 place-items-center rounded-lg bg-card text-primary shadow-sm">
            <FileIcon aria-hidden className="size-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold">{file.name}</p>
            <p className="text-xs text-muted-foreground">{formatBytes(file.size)}</p>
          </div>
          <label htmlFor={id} className="cursor-pointer rounded-md px-2 py-1 text-sm font-semibold text-primary hover:bg-card">
            Cambiar
          </label>
          <button
            type="button"
            aria-label="Quitar el archivo"
            className="grid size-8 place-items-center rounded-full text-muted-foreground hover:bg-card hover:text-foreground"
            onClick={() => {
              if (input.current) input.current.value = '';
              onPick(null);
            }}
          >
            <X className="size-4" aria-hidden />
          </button>
        </div>
      ) : (
        <label
          htmlFor={id}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={(e) => {
            e.preventDefault();
            setOver(false);
            onPick(e.dataTransfer.files?.[0] ?? null);
          }}
          className={cn(
            'flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed px-4 py-7 text-center transition-colors',
            'peer-focus-visible:ring-4 peer-focus-visible:ring-primary/20',
            over ? 'border-primary bg-secondary' : invalid ? 'border-destructive/60 bg-destructive/5' : 'border-input bg-muted/30 hover:border-primary/50 hover:bg-secondary/40',
          )}
        >
          <span className={cn('grid size-12 place-items-center rounded-2xl bg-card text-primary shadow-sm transition-transform duration-300', over && '-translate-y-1 scale-110')}>
            <Icon aria-hidden className="size-6" />
          </span>
          <span className="text-sm font-semibold">{title}</span>
          {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
        </label>
      )}
    </div>
  );
}
