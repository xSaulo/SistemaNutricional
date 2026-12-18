import { PHOTO_POSES, type PhotoPose, photoUploadQuerySchema, type ProgressPhoto } from '@sn/shared';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { fieldErrorsOf } from '@/lib/api';
import { cn } from '@/lib/cn';
import { formatDate } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { preparePhoto } from './prepare';
import { type PhotoOwner, photoUrl, usePhotos, useRetirePhoto, useUploadPhoto } from './queries';
import { Loading } from '@/components/loading';

const todayLocal = () => new Date().toLocaleDateString('sv-SE');

/**
 * Fotos de progreso: subir, ver por pose y comparar dos fechas lado a lado.
 * La usan la ficha del cliente (equipo) y «Mis fotos» en el portal.
 */
export function PhotoGallery({ owner, canUpload, archived = false }: { owner: PhotoOwner; canUpload: boolean; archived?: boolean }) {
  const [pose, setPose] = useState<PhotoPose | undefined>(undefined);
  const [uploading, setUploading] = useState(false);
  const [viewing, setViewing] = useState<ProgressPhoto | null>(null);
  const [comparing, setComparing] = useState(false);
  const [picked, setPicked] = useState<string[]>([]);
  const photos = usePhotos(owner, pose);
  const portal = owner.kind === 'portal';

  const items = useMemo(() => photos.data?.pages.flatMap((p) => p.items) ?? [], [photos.data]);
  const consent = photos.data?.pages[0]?.consent ?? true;
  const pair = picked
    .map((id) => items.find((p) => p.id === id))
    .filter((p): p is ProgressPhoto => !!p)
    .sort((a, b) => a.takenOn.localeCompare(b.takenOn));

  if (photos.isPending) return <Loading />;
  if (photos.error) return <Alert>{photos.error.message}</Alert>;

  if (!consent && !portal) {
    return (
      <Alert tone="warning">
        El cliente no ha dado su consentimiento para fotos de progreso, así que no se pueden ver ni subir.{' '}
        <Link className="underline" to="?seccion=consentimientos">
          Registrá el consentimiento
        </Link>{' '}
        si lo firma.
      </Alert>
    );
  }

  const mayUpload = canUpload && consent && !archived;

  function togglePick(id: string) {
    setPicked((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur.slice(-1), id]));
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Fotos de progreso</h2>
        <div className="flex gap-2">
          {items.length >= 2 && (
            <Button
              variant="outline"
              onClick={() => {
                setComparing((v) => !v);
                setPicked([]);
              }}
            >
              {comparing ? 'Terminar comparación' : 'Comparar'}
            </Button>
          )}
          {mayUpload && !uploading && <Button onClick={() => setUploading(true)}>Subir foto</Button>}
        </div>
      </div>

      {portal && !consent && (
        <Alert tone="info">Para subir fotos nuevas hace falta tu consentimiento. Pedíselo a tu nutricionista en tu próxima consulta.</Alert>
      )}
      {portal && consent && (
        <p className="text-sm text-muted-foreground">
          Las fotos las ve solo tu equipo de atención. Tomalas con la misma luz, ropa y distancia para que se puedan comparar.
        </p>
      )}

      {uploading && <UploadForm owner={owner} onDone={() => setUploading(false)} />}

      <div className="flex flex-wrap gap-1" role="group" aria-label="Pose">
        {[undefined, ...(Object.keys(PHOTO_POSES) as PhotoPose[])].map((p) => (
          <Button key={p ?? 'all'} size="sm" variant={pose === p ? 'default' : 'outline'} aria-pressed={pose === p} onClick={() => setPose(p)}>
            {p ? PHOTO_POSES[p] : 'Todas'}
          </Button>
        ))}
      </div>

      {comparing && (
        <Card>
          <CardContent className="p-4">
            {pair.length < 2 ? (
              <p className="text-sm text-muted-foreground">Elegí dos fotos para verlas lado a lado ({pair.length} de 2).</p>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {pair.map((p) => (
                  <figure key={p.id} className="space-y-1">
                    <img src={photoUrl(owner, p.id)} alt={`${PHOTO_POSES[p.pose]}, ${formatDate(p.takenOn)}`} className="max-h-[70vh] w-full rounded-md bg-muted object-contain" />
                    <figcaption className="text-center text-sm">
                      {formatDate(p.takenOn)} · {PHOTO_POSES[p.pose]}
                    </figcaption>
                  </figure>
                ))}
                <p className="col-span-2 text-center text-sm text-muted-foreground">{daysBetween(pair[0]!.takenOn, pair[1]!.takenOn)} entre una y otra.</p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {items.length === 0 ? (
        <p className="text-muted-foreground">{pose ? 'No hay fotos con esa pose.' : 'Todavía no hay fotos.'}</p>
      ) : (
        <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {items.map((p) => {
            const isPicked = picked.includes(p.id);
            return (
              <li key={p.id}>
                <button
                  type="button"
                  className={cn('block w-full overflow-hidden rounded-md border text-left', isPicked && 'ring-2 ring-primary')}
                  aria-pressed={comparing ? isPicked : undefined}
                  onClick={() => (comparing ? togglePick(p.id) : setViewing(p))}
                >
                  <img src={photoUrl(owner, p.id)} alt={`${PHOTO_POSES[p.pose]}, ${formatDate(p.takenOn)}`} loading="lazy" className="aspect-[3/4] w-full bg-muted object-cover" />
                  <span className="block px-2 py-1 text-sm">
                    {formatDate(p.takenOn)} · {PHOTO_POSES[p.pose]}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {photos.hasNextPage && (
        <Button variant="outline" disabled={photos.isFetchingNextPage} onClick={() => photos.fetchNextPage()}>
          {photos.isFetchingNextPage ? 'Cargando…' : 'Ver fotos anteriores'}
        </Button>
      )}

      {viewing && <PhotoViewer owner={owner} photo={viewing} archived={archived} onClose={() => setViewing(null)} />}
    </div>
  );
}

function daysBetween(a: string, b: string): string {
  const days = Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
  if (days === 0) return 'Son del mismo día';
  if (days === 1) return '1 día';
  if (days < 60) return `${days} días`;
  return `${Math.round(days / 7)} semanas`;
}

function PhotoViewer({ owner, photo, archived, onClose }: { owner: PhotoOwner; photo: ProgressPhoto; archived: boolean; onClose: () => void }) {
  const retire = useRetirePhoto(owner);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const who = photo.uploadedByClient ? (owner.kind === 'portal' ? 'vos' : 'el cliente') : (photo.uploadedByName ?? 'el equipo');
  return (
    <div role="dialog" aria-modal="true" aria-label="Foto de progreso" className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4" onClick={onClose}>
      <div className="max-h-full w-full max-w-3xl space-y-3 overflow-auto rounded-lg bg-card p-4" onClick={(e) => e.stopPropagation()}>
        <img src={photoUrl(owner, photo.id)} alt={`${PHOTO_POSES[photo.pose]}, ${formatDate(photo.takenOn)}`} className="max-h-[70vh] w-full rounded-md bg-muted object-contain" />
        <div className="text-sm">
          <p className="font-medium">
            {formatDate(photo.takenOn)} · {PHOTO_POSES[photo.pose]}
          </p>
          {photo.notes && <p>{photo.notes}</p>}
          <p className="text-muted-foreground">Subida por {who}</p>
        </div>
        {retire.error && <Alert>{retire.error.message}</Alert>}
        <div className="flex justify-end gap-2">
          {photo.canRetire && !archived && (
            <Button
              variant="ghost"
              disabled={retire.isPending}
              onClick={() => {
                if (window.confirm('¿Quitar esta foto? Deja de verse aquí, pero queda guardada en el expediente.')) {
                  retire.mutate(photo.id, { onSuccess: onClose });
                }
              }}
            >
              Quitar
            </Button>
          )}
          <Button variant="outline" onClick={onClose}>
            Cerrar
          </Button>
        </div>
      </div>
    </div>
  );
}

function UploadForm({ owner, onDone }: { owner: PhotoOwner; onDone: () => void }) {
  const upload = useUploadPhoto(owner);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [values, setValues] = useState({ takenOn: todayLocal(), pose: 'front' as PhotoPose, notes: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [preparing, setPreparing] = useState(false);
  const all = { ...fieldErrorsOf(upload.error), ...errors };

  useEffect(() => {
    if (!file) return setPreview(null);
    const url = URL.createObjectURL(file);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [file]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!file) next.file = 'Elegí una foto.';
    const parsed = photoUploadQuerySchema.safeParse(values);
    if (!parsed.success) Object.assign(next, zodFieldErrors(parsed.error));
    else if (parsed.data.takenOn > todayLocal()) next.takenOn = 'La fecha de la foto no puede ser futura.';
    setErrors(next);
    if (Object.keys(next).length || !parsed.success || !file) return;
    setPreparing(true);
    let blob: Blob;
    try {
      blob = await preparePhoto(file);
    } catch (err) {
      setErrors({ file: err instanceof Error ? err.message : 'No pudimos leer esa foto.' });
      return;
    } finally {
      setPreparing(false);
    }
    const query: Record<string, string> = { takenOn: parsed.data.takenOn, pose: parsed.data.pose };
    if (parsed.data.notes) query.notes = parsed.data.notes;
    upload.mutate({ query, blob }, { onSuccess: onDone });
  }

  const busy = preparing || upload.isPending;
  return (
    <form noValidate onSubmit={submit}>
      <Card>
        <CardHeader>
          <CardTitle>Subir foto</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {upload.error && !fieldErrorsOf(upload.error).takenOn && <Alert>{upload.error.message}</Alert>}
          <FormField id="photo-file" label="Foto *" error={all.file}>
            <input
              id="photo-file"
              type="file"
              accept="image/*"
              aria-invalid={!!all.file}
              className="block w-full text-sm file:mr-3 file:rounded-md file:border file:bg-card file:px-3 file:py-2 file:text-sm"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </FormField>
          {preview && <img src={preview} alt="Vista previa" className="max-h-64 rounded-md object-contain" />}
          <div className="grid gap-4 sm:grid-cols-3">
            <FormField id="photo-takenOn" label="Fecha *" error={all.takenOn}>
              <Input
                id="photo-takenOn"
                type="date"
                max={todayLocal()}
                value={values.takenOn}
                aria-invalid={!!all.takenOn}
                onChange={(e) => setValues((v) => ({ ...v, takenOn: e.target.value }))}
              />
            </FormField>
            <FormField id="photo-pose" label="Pose" error={all.pose}>
              <Select id="photo-pose" value={values.pose} onChange={(e) => setValues((v) => ({ ...v, pose: e.target.value as PhotoPose }))}>
                {Object.entries(PHOTO_POSES).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="photo-notes" label="Nota" error={all.notes}>
              <Input id="photo-notes" value={values.notes} maxLength={500} onChange={(e) => setValues((v) => ({ ...v, notes: e.target.value }))} />
            </FormField>
          </div>
          <p className="text-xs text-muted-foreground">Antes de subirla se achica y se le quitan la ubicación y los datos del teléfono.</p>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={onDone}>
              Cancelar
            </Button>
            <Button type="submit" disabled={busy}>
              {preparing ? 'Preparando…' : upload.isPending ? 'Subiendo…' : 'Subir'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
