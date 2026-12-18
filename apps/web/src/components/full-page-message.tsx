import type { ReactNode } from 'react';

export function FullPageMessage({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return (
    <main className="grid min-h-dvh place-items-center p-6 text-center">
      <div className="max-w-sm space-y-2">
        <h1 className="font-display text-2xl font-extrabold tracking-tight">{title}</h1>
        {description && <p className="text-muted-foreground">{description}</p>}
        {children}
      </div>
    </main>
  );
}
