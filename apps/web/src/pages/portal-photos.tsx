import { PhotoGallery } from '@/features/photos/photo-gallery';

/** Mis fotos: las fotos de progreso del cliente. */
export function PortalPhotosPage() {
  return (
    <div className="space-y-4">
      <h1 className="text-3xl font-extrabold tracking-tight">Mis fotos</h1>
      <PhotoGallery owner={{ kind: 'portal' }} canUpload />
    </div>
  );
}
