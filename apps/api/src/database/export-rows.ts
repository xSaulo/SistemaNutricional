/**
 * Exportación de los datos de un cliente (módulo privacy): cada módulo arma
 * su parte con sus propias tablas y la pasa por aquí para quitar lo que no
 * es del cliente (la organización y los valores binarios, como sumas de
 * verificación o datos cifrados).
 */
export type ExportRow = Record<string, unknown>;

export function forExport(rows: readonly object[], drop: readonly string[] = []): ExportRow[] {
  return rows.map((row) => {
    const out: ExportRow = {};
    for (const [key, value] of Object.entries(row)) {
      if (key === 'organizationId' || drop.includes(key) || Buffer.isBuffer(value) || value instanceof Uint8Array) continue;
      out[key] = value;
    }
    return out;
  });
}

/** Agrupa filas exportadas por una columna (para anidar los hijos bajo su padre). */
export function groupRows(rows: readonly ExportRow[], key: string): Map<string, ExportRow[]> {
  const out = new Map<string, ExportRow[]>();
  for (const row of rows) {
    const k = row[key] as string;
    const list = out.get(k) ?? [];
    list.push(row);
    out.set(k, list);
  }
  return out;
}
