import type { SniffedMime } from './sniff';

/**
 * Quita de una imagen los datos que no son la imagen: EXIF (fecha, modelo del
 * teléfono y, sobre todo, la ubicación GPS), XMP y comentarios. Se queda con lo
 * necesario para verla bien (JFIF, perfil de color ICC, Adobe).
 *
 * No vuelve a comprimir la imagen. Si el archivo está mal formado, lanza un
 * error y la foto no se guarda.
 */
export function stripImageMetadata(buf: Buffer, mime: Exclude<SniffedMime, 'application/pdf'>): Buffer {
  switch (mime) {
    case 'image/jpeg':
      return stripJpeg(buf);
    case 'image/png':
      return stripPng(buf);
    case 'image/webp':
      return stripWebp(buf);
  }
}

export class MalformedImageError extends Error {
  constructor() {
    super('La imagen está dañada o incompleta.');
  }
}

// JPEG: segmentos FF xx con largo de 2 bytes hasta el inicio de la imagen (SOS).
const JPEG_KEEP_APP = new Set([0xe0, 0xe2, 0xee]); // JFIF, ICC, Adobe

function stripJpeg(buf: Buffer): Buffer {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) throw new MalformedImageError();
  const parts: Buffer[] = [buf.subarray(0, 2)];
  let i = 2;
  for (;;) {
    if (i >= buf.length || buf[i] !== 0xff) throw new MalformedImageError();
    while (i < buf.length && buf[i] === 0xff) i++; // bytes de relleno
    if (i >= buf.length) throw new MalformedImageError();
    const marker = buf[i]!;
    i++;
    // Marcadores sin largo.
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      parts.push(Buffer.from([0xff, marker]));
      continue;
    }
    if (marker === 0xd9) throw new MalformedImageError(); // fin antes de la imagen
    if (i + 2 > buf.length) throw new MalformedImageError();
    const len = buf.readUInt16BE(i);
    if (len < 2 || i + len > buf.length) throw new MalformedImageError();
    const end = i + len;
    if (marker === 0xda) {
      // Desde aquí es la imagen comprimida: se copia todo lo que sigue.
      parts.push(Buffer.from([0xff, marker]), buf.subarray(i));
      return Buffer.concat(parts);
    }
    const isApp = marker >= 0xe0 && marker <= 0xef;
    const drop = (isApp && !JPEG_KEEP_APP.has(marker)) || marker === 0xfe;
    if (!drop) parts.push(Buffer.from([0xff, marker]), buf.subarray(i, end));
    i = end;
  }
}

// PNG: firma de 8 bytes y bloques (largo, tipo, datos, CRC).
const PNG_DROP = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME']);

function stripPng(buf: Buffer): Buffer {
  if (buf.length < 8) throw new MalformedImageError();
  const parts: Buffer[] = [buf.subarray(0, 8)];
  let i = 8;
  let sawEnd = false;
  while (i < buf.length) {
    if (i + 12 > buf.length) throw new MalformedImageError();
    const len = buf.readUInt32BE(i);
    const type = buf.subarray(i + 4, i + 8).toString('latin1');
    const end = i + 12 + len;
    if (end > buf.length) throw new MalformedImageError();
    if (!PNG_DROP.has(type)) parts.push(buf.subarray(i, end));
    i = end;
    if (type === 'IEND') {
      sawEnd = true;
      break;
    }
  }
  if (!sawEnd) throw new MalformedImageError();
  return Buffer.concat(parts);
}

// WEBP: RIFF con bloques (tipo, largo little-endian, datos con relleno par).
function stripWebp(buf: Buffer): Buffer {
  if (buf.length < 12) throw new MalformedImageError();
  const riffEnd = Math.min(buf.length, 8 + buf.readUInt32LE(4));
  const chunks: Buffer[] = [];
  let i = 12;
  while (i < riffEnd) {
    if (i + 8 > riffEnd) throw new MalformedImageError();
    const type = buf.subarray(i, i + 4).toString('latin1');
    const len = buf.readUInt32LE(i + 4);
    const end = i + 8 + len + (len % 2);
    if (i + 8 + len > riffEnd) throw new MalformedImageError();
    if (type !== 'EXIF' && type !== 'XMP ') {
      let chunk = buf.subarray(i, Math.min(end, riffEnd));
      if (type === 'VP8X' && len >= 1) {
        chunk = Buffer.from(chunk);
        chunk[8] = chunk[8]! & ~0x0c; // sin las banderas de EXIF (0x08) ni XMP (0x04)
      }
      chunks.push(chunk);
    }
    i = end;
  }
  const body = Buffer.concat(chunks);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(4 + body.length, 4);
  head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, body]);
}
