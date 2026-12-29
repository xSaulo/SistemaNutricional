import { type ConsentDocument, consentDocumentInputSchema, type ConsentKind, CONSENT_KINDS, RECORD_CONSENT_KINDS } from '@sn/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { FileSignature, Scale } from 'lucide-react';
import { FormField } from '@/components/form-field';
import { celebrate } from '@/components/form/celebrate';
import { FormSheet } from '@/components/form/form-sheet';
import { filledShare } from '@/components/form/progress';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { recordKeys, useConsentDocuments } from '@/features/records/queries';
import { api, fieldErrorsOf } from '@/lib/api';
import { formatDate } from '@/lib/format';
import { zodFieldErrors } from '@/lib/zod-errors';
import { Loading } from '@/components/loading';
import { confirmDialog } from '@/components/confirm-dialog';

const today = () => new Date().toLocaleDateString('en-CA');

/**
 * Textos de consentimiento que el cliente autoriza (Ley 8968). Un texto
 * publicado no se edita: se redacta una versión nueva.
 */
export function ConsentsSettingsPage() {
  const docs = useConsentDocuments();
  const [editing, setEditing] = useState<ConsentDocument | { kind: ConsentKind } | null>(null);

  if (docs.isPending) return <Loading />;
  if (docs.error) return <Alert>{docs.error.message}</Alert>;

  const byKind = new Map<ConsentKind, ConsentDocument[]>();
  for (const d of docs.data) byKind.set(d.kind, [...(byKind.get(d.kind) ?? []), d]);

  return (
    <div className="space-y-4">
      <p className="text-sm text-muted-foreground">
        Cada cliente autoriza estos textos en la pestaña Consentimientos de su ficha. Para llevar el expediente hacen falta el de datos personales y el de datos
        de salud. Un texto publicado ya no se cambia: si hay que corregirlo, se redacta una versión nueva y los clientes la vuelven a autorizar.
      </p>
      {editing && (
        <ConsentForm
          doc={'id' in editing ? editing : undefined}
          kind={editing.kind}
          nextVersion={Math.max(0, ...(byKind.get(editing.kind) ?? []).filter((d) => !d.isPlatformTemplate).map((d) => d.version)) + 1}
          onDone={() => setEditing(null)}
        />
      )}
      {(Object.keys(CONSENT_KINDS) as ConsentKind[]).map((kind) => {
        const list = (byKind.get(kind) ?? []).sort((a, b) => b.version - a.version);
        const draft = list.find((d) => !d.publishedAt && !d.isPlatformTemplate);
        return (
          <Card key={kind}>
            <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0">
              <CardTitle className="text-base">
                {CONSENT_KINDS[kind]} {RECORD_CONSENT_KINDS.includes(kind) && <Badge tone="accent">Necesario</Badge>}
              </CardTitle>
              {!draft && !editing && (
                <Button size="sm" variant="outline" onClick={() => setEditing({ kind })}>
                  {list.length ? 'Nueva versión' : 'Redactar'}
                </Button>
              )}
            </CardHeader>
            <CardContent>
              {list.length === 0 ? (
                <p className="text-sm text-muted-foreground">Sin texto todavía.</p>
              ) : (
                <ul className="divide-y">
                  {list.map((d) => (
                    <ConsentRow key={d.id} doc={d} onEdit={() => setEditing(d)} editingSomething={!!editing} />
                  ))}
                </ul>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

function ConsentRow({ doc, onEdit, editingSomething }: { doc: ConsentDocument; onEdit: () => void; editingSomething: boolean }) {
  const qc = useQueryClient();
  const publish = useMutation({
    mutationFn: () => api<ConsentDocument>(`/consent-documents/${doc.id}/publish`, { method: 'POST' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: recordKeys.consentDocuments }),
  });
  return (
    <li className="space-y-2 py-3">
      {publish.error && <Alert>{publish.error.message}</Alert>}
      <div className="flex flex-wrap items-center gap-2">
        <span className="min-w-0 flex-1">
          <span className="font-medium">{doc.title}</span> <span className="text-sm text-muted-foreground">· versión {doc.version}</span>
        </span>
        {doc.isPlatformTemplate ? <Badge>Plantilla</Badge> : doc.publishedAt ? <Badge tone="primary">Publicado</Badge> : <Badge tone="accent">Borrador</Badge>}
        <span className="text-sm text-muted-foreground">rige desde {formatDate(doc.effectiveFrom)}</span>
        {!doc.publishedAt && !doc.isPlatformTemplate && !editingSomething && (
          <>
            <Button size="sm" variant="ghost" onClick={onEdit}>
              Editar
            </Button>
            <Button
              size="sm"
              disabled={publish.isPending}
              onClick={async () => {
                const ok = await confirmDialog({
                  title: '¿Publicar el texto?',
                  description: 'Una vez publicado, el texto ya no se puede cambiar.',
                  confirmLabel: 'Publicar',
                });
                if (ok) publish.mutate();
              }}
            >
              Publicar
            </Button>
          </>
        )}
      </div>
      <details className="text-sm">
        <summary className="cursor-pointer text-primary">Ver el texto</summary>
        <div className="mt-2 max-h-72 overflow-y-auto whitespace-pre-line rounded-md bg-muted p-3">{doc.bodyMd}</div>
      </details>
    </li>
  );
}

function ConsentForm({ doc, kind, nextVersion, onDone }: { doc?: ConsentDocument; kind: ConsentKind; nextVersion: number; onDone: () => void }) {
  const qc = useQueryClient();
  const [values, setValues] = useState({
    kind,
    title: doc?.title ?? CONSENT_KINDS[kind],
    bodyMd: doc?.bodyMd ?? '',
    effectiveFrom: doc?.effectiveFrom ?? today(),
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const save = useMutation({
    mutationFn: (body: unknown) =>
      doc
        ? api<ConsentDocument>(`/consent-documents/${doc.id}`, { method: 'PATCH', body })
        : api<ConsentDocument>('/consent-documents', { method: 'POST', body }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: recordKeys.consentDocuments });
      celebrate({ title: 'Borrador guardado', description: 'Publicalo cuando esté listo para usarlo con los clientes.' });
      onDone();
    },
  });
  const all = { ...fieldErrorsOf(save.error), ...errors };
  const field = (key: 'title' | 'bodyMd' | 'effectiveFrom') => ({
    id: `consent-${key}`,
    value: values[key],
    'aria-invalid': !!all[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setValues((v) => ({ ...v, [key]: e.target.value })),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const parsed = consentDocumentInputSchema.safeParse(values);
    setErrors(parsed.success ? {} : zodFieldErrors(parsed.error));
    if (!parsed.success) return;
    const { kind: _kind, ...rest } = parsed.data;
    save.mutate(doc ? rest : parsed.data);
  }

  const words = values.bodyMd.trim() ? values.bodyMd.trim().split(/\s+/).length : 0;
  return (
    <FormSheet
      onClose={onDone}
      onSubmit={submit}
      icon={FileSignature}
      tone="bg-violet-soft text-violet-soft-foreground"
      eyebrow={CONSENT_KINDS[kind]}
      title={doc ? `Editar borrador (versión ${doc.version})` : `Nuevo texto (versión ${nextVersion})`}
      description="Se guarda como borrador; lo publicás cuando esté listo."
      progress={filledShare([values.title, values.effectiveFrom, values.bodyMd])}
      pending={save.isPending}
      error={save.error?.message}
      submitLabel="Guardar borrador"
      wide
    >
      <div className="grid gap-4 sm:grid-cols-[1fr_auto]">
        <FormField id="consent-title" label="Título *" error={all.title}>
          <Input {...field('title')} />
        </FormField>
        <FormField id="consent-effectiveFrom" label="Rige desde *" error={all.effectiveFrom}>
          <Input type="date" {...field('effectiveFrom')} />
        </FormField>
      </div>
      <FormField id="consent-bodyMd" label="Texto que el cliente autoriza *" hint={`${words} ${words === 1 ? 'palabra' : 'palabras'}`} error={all.bodyMd}>
        <Textarea className="min-h-72" {...field('bodyMd')} />
      </FormField>
      <div className="flex gap-3 rounded-xl bg-warning-soft p-3 text-sm text-warning-soft-foreground">
        <Scale aria-hidden className="mt-0.5 size-4 shrink-0" />
        <p>
          Conviene que el texto lo revise un abogado: qué datos se recogen, para qué, quién los ve, cuánto tiempo se guardan y cómo pedir acceso, corrección o eliminación.
        </p>
      </div>
    </FormSheet>
  );
}
