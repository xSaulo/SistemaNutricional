import { PhotoPage, PhotoPose, ProgressPhoto } from '@sn/shared';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';

/** De quién son las fotos: un cliente desde su ficha o el propio cliente en el portal. */
export type PhotoOwner = { kind: 'portal' } | { kind: 'client'; clientId: string };

export const photoBase = (owner: PhotoOwner) => (owner.kind === 'portal' ? '/portal/photos' : `/clients/${owner.clientId}/photos`);
const key = (owner: PhotoOwner, pose?: PhotoPose) => ['photos', owner.kind === 'portal' ? 'portal' : owner.clientId, pose ?? 'all'] as const;

export function usePhotos(owner: PhotoOwner, pose?: PhotoPose) {
  return useInfiniteQuery({
    queryKey: key(owner, pose),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam }) => {
      const q = new URLSearchParams();
      if (pose) q.set('pose', pose);
      if (pageParam) q.set('cursor', pageParam);
      const s = q.toString();
      return api<PhotoPage>(`${photoBase(owner)}${s ? `?${s}` : ''}`);
    },
    getNextPageParam: (last) => last.nextCursor,
  });
}

export function useUploadPhoto(owner: PhotoOwner) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ query, blob }: { query: Record<string, string>; blob: Blob }) =>
      api<ProgressPhoto>(`${photoBase(owner)}?${new URLSearchParams(query).toString()}`, { method: 'POST', raw: blob }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['photos', owner.kind === 'portal' ? 'portal' : owner.clientId] }),
  });
}

export function useRetirePhoto(owner: PhotoOwner) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => api<void>(`${photoBase(owner)}/${id}`, { method: 'DELETE' }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['photos', owner.kind === 'portal' ? 'portal' : owner.clientId] }),
  });
}

export const photoUrl = (owner: PhotoOwner, id: string) => `/api${photoBase(owner)}/${id}/file`;
