export type SniffedMime = 'image/png' | 'image/jpeg' | 'image/webp' | 'application/pdf';

/** Reconoce el formato por los primeros bytes; no se confía en el tipo que manda el navegador. */
export function sniffFile(buf: Buffer): SniffedMime | null {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  if (buf.length >= 5 && buf.subarray(0, 5).toString('ascii') === '%PDF-') return 'application/pdf';
  return null;
}

/** Solo imágenes (logo). */
export function sniffImage(buf: Buffer): Exclude<SniffedMime, 'application/pdf'> | null {
  const mime = sniffFile(buf);
  return mime === 'application/pdf' ? null : mime;
}
