import {
  type ClientDocument,
  type DocumentCategory,
  DOCUMENT_CATEGORIES,
  DOCUMENT_MAX_BYTES,
  DOCUMENT_MIME_TYPES,
  documentUploadQuerySchema,
} from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { FormField } from '@/components/form-field';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select } from '@/components/ui/select';
import { api, fieldErrorsOf } from '@/lib/api';
import { formatBytes, formatDate } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { recordKeys, useDocuments } from './queries';
import { Loading } from '@/components/loading';

/** Exámenes, referencias y otros archivos del expediente. */
export function DocumentsSection({ clientId, canRead, canUpload, canRetire }: { clientId: string; canRead: boolean; canUpload: boolean; canRetire: boolean }) {
  const [uploading, setUploading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-semibold">Documentos</h2>
        {canUpload && !uploading && (
          <Button
            onClick={() => {
              setNotice(null);
              setUploading(true);
            }}
          >
            Subir documento
          </Button>
        )}
      </div>
      {notice && <Alert tone="info">{notice}</Alert>}
      {uploading && (
        <UploadForm
          clientId={clientId}
          onDone={(saved) => {
            setUploading(false);
            if (saved && !canRead) setNotice('Listo, el documento quedó en el expediente.');
          }}
        />
      )}
      {canRead ? (
        <DocumentList clientId={clientId} canRetire={canRetire} />
      ) : (
        !uploading && <p className="text-muted-foreground">Tu rol puede subir documentos, pero no verlos.</p>
      )}
    </div>
  );
}

function DocumentList({ clientId, canRetire }: { clientId: string; canRetire: boolean }) {
  const qc = useQueryClient();
  const list = useDocuments(clientId);
  const retire = useMutation({
    mutationFn: (id: string) => api<void>(`/clients/${clientId}/documents/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: recordKeys.documents(clientId) }),
  });

  if (list.isPending) return <Loading />;
  if (list.error) return <Alert>{list.error.message}</Alert>;
  if (list.data.length === 0) return <p className="text-muted-foreground">Todavía no hay documentos.</p>;

  const fileUrl = (d: ClientDocument, inline: boolean) => `/api/clients/${clientId}/documents/${d.id}/file${inline ? '?inline=true' : ''}`;
  return (
    <Card>
      <CardContent className="p-0">
        {retire.error && <Alert className="m-4">{retire.error.message}</Alert>}
        <ul className="divide-y">
          {list.data.map((d) => (
            <li key={d.id} className="flex flex-wrap items-center gap-3 p-4">
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-medium break-words">{d.title}</p>
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <Badge>{DOCUMENT_CATEGORIES[d.category]}</Badge>
                  {d.documentDate && <span>{formatDate(d.documentDate)}</span>}
                  <span>{formatBytes(d.sizeBytes)}</span>
                  {d.uploadedByName && <span>Subido por {d.uploadedByName}</span>}
                </div>
                {d.notes && <p className="text-sm">{d.notes}</p>}
              </div>
              <div className="flex gap-1">
                <a className="inline-flex h-9 items-center rounded-md px-3 text-sm hover:bg-muted" href={fileUrl(d, true)} target="_blank" rel="noreferrer">
                  Ver
                </a>
                <a className="inline-flex h-9 items-center rounded-md px-3 text-sm hover:bg-muted" href={fileUrl(d, false)}>
                  Descargar
                </a>
                {canRetire && (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={retire.isPending}
                    onClick={() => {
                      if (window.confirm(`¿Quitar «${d.title}» del expediente? Queda guardado en la bitácora.`)) retire.mutate(d.id);
                    }}
                  >
                    Quitar
                  </Button>
                )}
              </div>
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

const ACCEPT = DOCUMENT_MIME_TYPES.join(',');

function UploadForm({ clientId, onDone }: { clientId: string; onDone: (saved: boolean) => void }) {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [values, setValues] = useState({
    category: 'lab_result' as DocumentCategory,
    title: '',
    documentDate: '',
    notes: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const upload = useMutation({
    mutationFn: ({ query, blob }: { query: Record<string, string>; blob: File }) =>
      api<ClientDocument>(`/clients/${clientId}/documents?${new URLSearchParams(query).toString()}`, { method: 'POST', raw: blob }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: recordKeys.documents(clientId) });
      onDone(true);
    },
  });
  const all = { ...fieldErrorsOf(upload.error), ...errors };
  const field = (key: keyof typeof values) => ({
    id: `doc-${key}`,
    value: values[key],
    'aria-invalid': !!all[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setValues((v) => ({ ...v, [key]: e.target.value })),
  });

  function pick(f: File | null) {
    setFile(f);
    if (f && !values.title) setValues((v) => ({ ...v, title: f.name.replace(/\.[^.]+$/, '') }));
  }

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const next: Record<string, string> = {};
    if (!file) next.file = 'Elegí un archivo.';
    else if (!(DOCUMENT_MIME_TYPES as readonly string[]).includes(file.type)) next.file = 'Solo se aceptan PDF e imágenes PNG, JPG o WEBP.';
    else if (file.size > DOCUMENT_MAX_BYTES) next.file = 'El archivo pesa más de 10 MB.';
    const parsed = documentUploadQuerySchema.safeParse({
      ...values,
      fileName: file?.name ?? '',
    });
    if (!parsed.success) Object.assign(next, zodFieldErrors(parsed.error));
    setErrors(next);
    if (Object.keys(next).length || !parsed.success || !file) return;
    const query: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed.data)) if (v != null && v !== '') query[k] = String(v);
    upload.mutate({ query, blob: file });
  }

  return (
    <form noValidate onSubmit={submit}>
      <Card>
        <CardHeader>
          <CardTitle>Subir documento</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {upload.error && !fieldErrorsOf(upload.error).file && <Alert>{upload.error.message}</Alert>}
          <FormField id="doc-file" label="Archivo (PDF o imagen, hasta 10 MB) *" error={all.file}>
            <input
              ref={input}
              id="doc-file"
              type="file"
              accept={ACCEPT}
              aria-invalid={!!all.file}
              className="block w-full text-sm file:mr-3 file:rounded-md file:border file:bg-card file:px-3 file:py-2 file:text-sm"
              onChange={(e) => pick(e.target.files?.[0] ?? null)}
            />
          </FormField>
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField id="doc-title" label="Título *" error={all.title}>
              <Input {...field('title')} />
            </FormField>
            <FormField id="doc-category" label="Tipo" error={all.category}>
              <Select {...field('category')}>
                {Object.entries(DOCUMENT_CATEGORIES).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </Select>
            </FormField>
            <FormField id="doc-documentDate" label="Fecha del documento" error={all.documentDate}>
              <Input type="date" {...field('documentDate')} />
            </FormField>
            <FormField id="doc-notes" label="Nota" error={all.notes}>
              <Input {...field('notes')} />
            </FormField>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => onDone(false)}>
              Cancelar
            </Button>
            <Button type="submit" disabled={upload.isPending}>
              {upload.isPending ? 'Subiendo…' : 'Subir'}
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}
