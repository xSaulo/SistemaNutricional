import { type ExerciseMedia, youTubeEmbedUrl } from '@sn/shared';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/cn';

/**
 * Video de YouTube que solo se carga al pedirlo: así la página no llama a
 * YouTube mientras nadie quiere verlo (D64).
 */
export function YouTubeVideo({ media }: { media: ExerciseMedia }) {
  const [open, setOpen] = useState(false);
  if (!media.youTubeId) return null;
  return (
    <figure className="space-y-1">
      {open ? (
        <div className="aspect-video overflow-hidden rounded-md border bg-black">
          <iframe
            className="size-full"
            src={`${youTubeEmbedUrl(media.youTubeId)}?autoplay=1&rel=0`}
            title={media.caption ?? 'Video del ejercicio'}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
        </div>
      ) : (
        <Button variant="outline" size="sm" onClick={() => setOpen(true)}>
          ▶ Ver video{media.caption ? `: ${media.caption}` : ''}
        </Button>
      )}
      {open && media.caption && <figcaption className="text-xs text-muted-foreground">{media.caption}</figcaption>}
    </figure>
  );
}

/** Imágenes y videos de un ejercicio. */
export function ExerciseMediaGallery({ media, className, onRemove }: { media: ExerciseMedia[]; className?: string; onRemove?: (m: ExerciseMedia) => void }) {
  if (media.length === 0) return null;
  const images = media.filter((m) => m.kind === 'image');
  const videos = media.filter((m) => m.kind === 'video');
  return (
    <div className={cn('space-y-3', className)}>
      {images.length > 0 && (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {images.map((m) => (
            <figure key={m.id} className="space-y-1">
              <img src={m.url} alt={m.caption ?? 'Imagen del ejercicio'} loading="lazy" className="aspect-square w-full rounded-md border object-cover" />
              {(m.caption || (onRemove && m.own)) && (
                <figcaption className="flex items-start justify-between gap-1 text-xs text-muted-foreground">
                  <span>{m.caption}</span>
                  {onRemove && m.own && (
                    <button type="button" className="text-destructive hover:underline" onClick={() => onRemove(m)}>
                      Quitar
                    </button>
                  )}
                </figcaption>
              )}
            </figure>
          ))}
        </div>
      )}
      {videos.map((m) => (
        <div key={m.id} className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1">
            <YouTubeVideo media={m} />
          </div>
          {onRemove && m.own && (
            <Button variant="ghost" size="sm" onClick={() => onRemove(m)}>
              Quitar
            </Button>
          )}
        </div>
      ))}
    </div>
  );
}
