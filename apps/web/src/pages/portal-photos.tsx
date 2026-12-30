import { PhotoGallery } from '@/features/photos/photo-gallery';
import { PortalHeader } from '@/components/portal-header';
import { Camera } from 'lucide-react';

/** Mis fotos: las fotos de progreso del cliente. */
export function PortalPhotosPage() {
  return (
    <div className="space-y-4">
      <PortalHeader icon={Camera} tone="bg-attention-soft text-attention-soft-foreground" title="Mis fotos" description="Fotos de tu progreso, para comparar cómo vas." />
      <PhotoGallery owner={{ kind: 'portal' }} canUpload />
    </div>
  );
}
