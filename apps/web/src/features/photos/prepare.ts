import { PHOTO_RULES } from '@sn/shared';

/**
 * Prepara la foto en el navegador antes de subirla: la endereza según el
 * teléfono, la achica a 1600 px de lado y la vuelve a guardar en JPEG. Al
 * volver a guardarla se pierden la ubicación y los demás datos del teléfono
 * (la API igual los quita).
 */
export async function preparePhoto(file: File): Promise<Blob> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new Error('No pudimos leer esa foto. Probá con una en JPG o PNG.');
  }
  const scale = Math.min(1, PHOTO_RULES.maxSidePx / Math.max(bitmap.width, bitmap.height));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Tu navegador no pudo preparar la foto.');
  ctx.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', PHOTO_RULES.jpegQuality));
  if (!blob) throw new Error('Tu navegador no pudo preparar la foto.');
  if (blob.size > PHOTO_RULES.maxBytes) throw new Error('La foto quedó demasiado pesada. Probá con otra.');
  return blob;
}
