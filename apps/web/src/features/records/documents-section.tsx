import {
  type ClientDocument,
  type DocumentCategory,
  DOCUMENT_CATEGORIES,
  DOCUMENT_MAX_BYTES,
  DOCUMENT_MIME_TYPES,
  documentUploadQuerySchema,
} from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Activity, FileSignature, FileText, FileUp, FlaskConical, type LucideIcon, Stethoscope } from 'lucide-react';
import { useState } from 'react';
import { FormField } from '@/components/form-field';
import { celebrate } from '@/components/form/celebrate';
import { ChoiceTiles } from '@/components/form/choices';
import { FileDrop } from '@/components/form/file-drop';
import { FormSheet } from '@/components/form/form-sheet';
import { filledShare } from '@/components/form/progress';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { api, fieldErrorsOf } from '@/lib/api';
import { formatBytes, formatDate } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { recordKeys, useDocuments } from './queries';
import { Loading } from '@/components/loading';
import { confirmDialog } from '@/components/confirm-dialog';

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
                    onClick={async () => {
                      const ok = await confirmDialog({
                        title: `¿Quitar «${d.title}» del expediente?`,
                        description: 'Queda guardado en la bitácora.',
                        confirmLabel: 'Quitar',
                        tone: 'danger',
                      });
                      if (ok) retire.mutate(d.id);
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

const CATEGORY_LOOK: Record<DocumentCategory, { icon: LucideIcon; tone: string }> = {
  lab_result: { icon: FlaskConical, tone: 'bg-info-soft text-info-soft-foreground' },
  medical_report: { icon: Stethoscope, tone: 'bg-secondary text-secondary-foreground' },
  consent: { icon: FileSignature, tone: 'bg-violet-soft text-violet-soft-foreground' },
  device_report: { icon: Activity, tone: 'bg-warning-soft text-warning-soft-foreground' },
  other: { icon: FileText, tone: 'bg-muted text-muted-foreground' },
};

function UploadForm({ clientId, onDone }: { clientId: string; onDone: (saved: boolean) => void }) {
  const qc = useQueryClient();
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
      celebrate({ title: 'Documento subido', description: 'Quedó guardado en el expediente.' });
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
    <FormSheet
      onClose={() => onDone(false)}
      onSubmit={submit}
      icon={FileUp}
      tone="bg-info-soft text-info-soft-foreground"
      eyebrow="Expediente"
      title="Subir documento"
      description="Exámenes, referencias y otros archivos. Solo lo ve el equipo."
      progress={filledShare([file, values.title, values.documentDate, values.notes])}
      pending={upload.isPending}
      error={upload.error && !fieldErrorsOf(upload.error).file ? upload.error.message : null}
      submitLabel="Subir"
    >
      <FormField id="doc-file" label="Archivo *" error={all.file}>
        <FileDrop id="doc-file" accept={ACCEPT} file={file} onPick={pick} invalid={!!all.file} hint="PDF o imagen, hasta 10 MB" />
      </FormField>
      <FormField id="doc-title" label="Título *" error={all.title}>
        <Input {...field('title')} />
      </FormField>
      <FormField id="doc-category" label="Tipo" group error={all.category}>
        <ChoiceTiles
          name="doc-category"
          size="sm"
          columns="sm:grid-cols-2"
          options={(Object.keys(DOCUMENT_CATEGORIES) as DocumentCategory[]).map((k) => ({ value: k, label: DOCUMENT_CATEGORIES[k], ...CATEGORY_LOOK[k] }))}
          value={values.category}
          onChange={(k) => setValues((v) => ({ ...v, category: k }))}
        />
      </FormField>
      <div className="grid gap-4 sm:grid-cols-2">
        <FormField id="doc-documentDate" label="Fecha del documento" error={all.documentDate}>
          <Input type="date" {...field('documentDate')} />
        </FormField>
        <FormField id="doc-notes" label="Nota" error={all.notes}>
          <Input {...field('notes')} />
        </FormField>
      </div>
    </FormSheet>
  );
}
