import { describe, expect, it } from 'vitest';
import { pdfLines } from '../src/modules/device-reports/pdf-text';
import { findDateTime, looksLikeCsv, readInbodyLines, readLookinBodyCsv, ReaderError } from '../src/modules/device-reports/readers';
import { INBODY_ES, textPdf } from './pdf';

describe('Lector de la hoja de InBody', () => {
  it('saca las líneas del PDF juntando lo que está a la misma altura', async () => {
    const lines = await pdfLines(textPdf([['Peso (kg) 70.1', '(55 ~ 75)'], 'Otra línea']));
    expect(lines).toEqual(['Peso (kg) 70.1 (55 ~ 75)', 'Otra línea']);
  });

  it('lee los valores de una hoja en español', async () => {
    const r = readInbodyLines(await pdfLines(textPdf(INBODY_ES)));
    expect(r.values).toEqual({
      weight: 66.8,
      height: 165,
      muscle_mass_kg: 24.1,
      body_fat_pct: 33.5,
      total_body_water_l: 32.4,
      visceral_fat_level: 9,
      bmr_device: 1288,
      inbody_score: 68,
    });
    expect(r.measuredAtLocal).toBe('2026-12-10T09:15');
    expect(r.warnings).toEqual([]);
  });

  it('lee una hoja en inglés y pasa las libras a kilos', () => {
    const r = readInbodyLines([
      'Test Date / Time 2026.11.02 18:40',
      'Weight (lbs) 154.3',
      'SMM 68.0 lbs',
      'PBF 21.0 %',
      'Total Body Water 92.6 lbs',
      'Visceral Fat Level 6',
      'Basal Metabolic Rate 1,601 kcal',
      'InBody Score 79',
      'Weight Control -5.1 lbs',
    ]);
    expect(r.values).toMatchObject({ weight: 70, muscle_mass_kg: 30.8, body_fat_pct: 21, total_body_water_l: 42, visceral_fat_level: 6, bmr_device: 1601, inbody_score: 79 });
    expect(r.warnings.some((w) => w.includes('libras'))).toBe(true);
  });

  it('un PDF sin texto pide anotar a mano', () => {
    const r = readInbodyLines([]);
    expect(r.values).toEqual({});
    expect(r.warnings[0]).toMatch(/imagen escaneada/);
  });

  it('un PDF dañado no se abre', async () => {
    await expect(pdfLines(Buffer.from('%PDF-1.4\nbasura'))).rejects.toBeInstanceOf(ReaderError);
  });

  it('entiende varias formas de fecha', () => {
    expect(findDateTime('2026-03-05 7:05', [])).toBe('2026-03-05T07:05');
    expect(findDateTime('25/03/2026 10:00', [])).toBe('2026-03-25T10:00');
    expect(findDateTime('20260305101500', [])).toBe('2026-03-05T10:15');
    expect(findDateTime('2026.02.31', [])).toBeNull();
    const warnings: string[] = [];
    expect(findDateTime('05/03/2026', warnings)).toBe('2026-03-05T12:00');
    expect(warnings).toHaveLength(1);
  });
});

describe('Lector del CSV de LookinBody', () => {
  const header = 'Name,Test Date / Time,Height(cm),Weight(kg),Skeletal Muscle Mass(kg),Percent Body Fat(%),Total Body Water(L),Visceral Fat Level,Basal Metabolic Rate(kcal),InBody Score';

  it('lee una medición', () => {
    const csv = `${header}\n"Prueba, Uno",20261210091500,165.0,66.8,24.1,33.5,32.4,9,1288,68\n`;
    expect(looksLikeCsv(Buffer.from(csv))).toBe(true);
    const r = readLookinBodyCsv(csv);
    expect(r.values).toEqual({
      height: 165,
      weight: 66.8,
      muscle_mass_kg: 24.1,
      body_fat_pct: 33.5,
      total_body_water_l: 32.4,
      visceral_fat_level: 9,
      bmr_device: 1288,
      inbody_score: 68,
    });
    expect(r.measuredAtLocal).toBe('2026-12-10T09:15');
  });

  it('acepta punto y coma y coma decimal', () => {
    const r = readLookinBodyCsv('Fecha;Peso (kg);PGC (%)\n10/12/2026 08:00;66,8;33,5\n');
    expect(r.values).toEqual({ weight: 66.8, body_fat_pct: 33.5 });
  });

  it('rechaza un archivo con varias personas', () => {
    expect(() => readLookinBodyCsv(`${header}\nA,20261210091500,165,66,24,33,32,9,1288,68\nB,20261210101500,170,80,30,25,40,8,1500,75\n`)).toThrow(/2 mediciones/);
  });

  it('un texto cualquiera no parece un CSV de InBody', () => {
    expect(looksLikeCsv(Buffer.from('hola,mundo\n1,2\n'))).toBe(false);
  });
});
