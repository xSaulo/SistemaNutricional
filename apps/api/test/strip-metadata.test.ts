import { describe, expect, it } from 'vitest';
import { MalformedImageError, stripImageMetadata } from '../src/modules/storage/strip-metadata';
import { jpegWithExif, pngWithText } from './images';

function webpChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32LE(data.length);
  return Buffer.concat([Buffer.from(type, 'latin1'), len, data, data.length % 2 ? Buffer.alloc(1) : Buffer.alloc(0)]);
}

function webpWithExif(): Buffer {
  const body = Buffer.concat([
    webpChunk('VP8X', Buffer.from([0x0c, 0, 0, 0, 1, 0, 0, 1, 0, 0])),
    webpChunk('VP8 ', Buffer.from([9, 9, 9])),
    webpChunk('EXIF', Buffer.from('GPS lugar', 'latin1')),
    webpChunk('XMP ', Buffer.from('<x/>', 'latin1')),
  ]);
  const head = Buffer.alloc(12);
  head.write('RIFF', 0, 'latin1');
  head.writeUInt32LE(4 + body.length, 4);
  head.write('WEBP', 8, 'latin1');
  return Buffer.concat([head, body]);
}

describe('Quitar los metadatos de las fotos', () => {
  it('JPEG: quita EXIF, XMP y comentarios; deja JFIF, ICC y la imagen', () => {
    const out = stripImageMetadata(jpegWithExif(), 'image/jpeg');
    const text = out.toString('latin1');
    expect(text).not.toContain('Exif');
    expect(text).not.toContain('GPS');
    expect(text).not.toContain('xmpmeta');
    expect(text).not.toContain('Tomada en casa');
    expect(text).toContain('JFIF');
    expect(text).toContain('ICC_PROFILE');
    expect(out.subarray(0, 2)).toEqual(Buffer.from([0xff, 0xd8]));
    expect(out.subarray(-7)).toEqual(Buffer.from([0x12, 0x34, 0xff, 0x00, 0x56, 0xff, 0xd9]));
  });

  it('PNG: quita los bloques de texto y EXIF', () => {
    const out = stripImageMetadata(pngWithText(), 'image/png');
    const text = out.toString('latin1');
    expect(text).not.toContain('tEXt');
    expect(text).not.toContain('eXIf');
    expect(text).toContain('IHDR');
    expect(text).toContain('IDAT');
    expect(text.endsWith('IEND\0\0\0\0')).toBe(true);
  });

  it('WEBP: quita EXIF y XMP y apaga sus banderas', () => {
    const out = stripImageMetadata(webpWithExif(), 'image/webp');
    const text = out.toString('latin1');
    expect(text).not.toContain('EXIF');
    expect(text).not.toContain('XMP ');
    expect(out.readUInt32LE(4)).toBe(out.length - 8);
    expect(out[20]! & 0x0c).toBe(0);
    expect(text).toContain('VP8 ');
  });

  it('rechaza archivos cortados o dañados', () => {
    const jpeg = jpegWithExif();
    expect(() => stripImageMetadata(jpeg.subarray(0, 30), 'image/jpeg')).toThrow(MalformedImageError);
    expect(() => stripImageMetadata(Buffer.from([0xff, 0xd8, 0xff, 0xd9]), 'image/jpeg')).toThrow(MalformedImageError);
    const png = pngWithText();
    expect(() => stripImageMetadata(png.subarray(0, png.length - 12), 'image/png')).toThrow(MalformedImageError);
  });
});
