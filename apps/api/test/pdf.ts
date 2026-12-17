/**
 * Arma un PDF de una página con líneas de texto, para probar el lector de
 * InBody sin archivos reales. Cada línea es una lista de trozos que van a la
 * misma altura (como en las tablas de la hoja de resultados).
 */
export function textPdf(lines: Array<string | string[]>): Buffer {
  const esc = (s: string) => s.replace(/[()\\]/g, '\\$&');
  const ops: string[] = [];
  lines.forEach((line, i) => {
    const parts = Array.isArray(line) ? line : [line];
    parts.forEach((part, j) => ops.push(`BT /F1 9 Tf ${40 + j * 180} ${760 - i * 14} Td (${esc(part)}) Tj ET`));
  });
  const content = ops.join('\n');
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objs.forEach((o, i) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${i + 1} 0 obj\n${o}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  out += offsets.map((o) => `${String(o).padStart(10, '0')} 00000 n \n`).join('');
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** Una hoja de InBody en español, inventada (sin datos de nadie). */
export const INBODY_ES = [
  ['ID 0001', 'Estatura 165cm', 'Edad 36'],
  'Fecha / Hora de la prueba 2026.12.10. 09:15',
  'Análisis de composición corporal',
  ['Agua Corporal Total (L) 32.4', '(29.6 ~ 36.2)'],
  ['Peso (kg) 66.8', '(48.1 ~ 65.1)'],
  'Análisis músculo-grasa',
  ['Peso 66.8 kg'],
  ['Masa Músculo Esquelética 24.1 kg'],
  ['Masa Grasa Corporal 22.4 kg'],
  'Análisis de obesidad',
  ['IMC 24.5'],
  ['PGC 33.5 %'],
  ['Nivel de Grasa Visceral Nivel 9'],
  ['Área de grasa visceral 102.3'],
  ['Puntuación InBody 68/100'],
  ['Control de peso -3.2 kg'],
  ['Tasa Metabólica Basal 1,288 kcal'],
];
