import { DEVICE_REPORT_RULES } from '@sn/shared';
import { ReaderError } from './readers';

interface TextItem {
  str: string;
  transform: number[];
}
interface PdfJs {
  getDocument(src: Record<string, unknown>): { promise: Promise<PdfDoc>; destroy(): Promise<void> };
}
interface PdfDoc {
  numPages: number;
  getPage(n: number): Promise<{ getTextContent(): Promise<{ items: Array<TextItem | { type: string }> }> }>;
}

let pdfjs: PdfJs | null = null;

/** pdfjs es un módulo ES; Node 22 lo carga con require. Se carga al primer uso. */
function load(): PdfJs {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  pdfjs ??= require('pdfjs-dist/legacy/build/pdf.mjs') as PdfJs;
  return pdfjs;
}

const TIMEOUT_MS = 10_000;

/**
 * Saca las líneas de texto de un PDF: junta los trozos que están a la misma
 * altura y los ordena de izquierda a derecha. Sin scripts, sin fuentes del
 * sistema y solo las primeras páginas.
 */
export async function pdfLines(body: Buffer): Promise<string[]> {
  const task = load().getDocument({
    data: new Uint8Array(body),
    isEvalSupported: false,
    disableFontFace: true,
    useSystemFonts: false,
    stopAtErrors: false,
    verbosity: 0,
  });
  let timer: NodeJS.Timeout | undefined;
  try {
    const doc = await Promise.race([
      task.promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ReaderError('El PDF tardó demasiado en abrir.')), TIMEOUT_MS);
      }),
    ]);
    const lines: string[] = [];
    for (let p = 1; p <= Math.min(doc.numPages, DEVICE_REPORT_RULES.maxPages); p++) {
      const page = await doc.getPage(p);
      const content = await page.getTextContent();
      const rows: Array<{ y: number; parts: Array<{ x: number; s: string }> }> = [];
      for (const item of content.items) {
        if (!('str' in item) || !item.str.trim()) continue;
        const x = item.transform[4] ?? 0;
        const y = item.transform[5] ?? 0;
        let row = rows.find((r) => Math.abs(r.y - y) <= 2);
        if (!row) rows.push((row = { y, parts: [] }));
        row.parts.push({ x, s: item.str });
      }
      rows.sort((a, b) => b.y - a.y);
      for (const r of rows) lines.push(r.parts.sort((a, b) => a.x - b.x).map((p) => p.s.trim()).join(' '));
    }
    return lines;
  } catch (e) {
    if (e instanceof ReaderError) throw e;
    const name = (e as { name?: string })?.name;
    if (name === 'PasswordException') throw new ReaderError('El PDF tiene contraseña. Exportalo de nuevo sin contraseña.');
    throw new ReaderError('No pudimos abrir el PDF. Puede estar dañado; exportalo de nuevo.');
  } finally {
    clearTimeout(timer);
    await task.destroy().catch(() => undefined);
  }
}
