import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig(({ mode }) => ({
  // «demo»: sitio estático sin servidor, con las respuestas grabadas (src/demo).
  base: mode === 'demo' ? './' : '/',
  build: mode === 'demo' ? { outDir: 'dist-demo' } : undefined,
  define: mode === 'demo' ? { 'import.meta.env.VITE_DEMO': JSON.stringify('1') } : undefined,
  plugins: [
    react(),
    tailwindcss(),
    {
      name: 'demo-entry',
      transformIndexHtml: {
        order: 'pre',
        handler: (html: string) => (mode === 'demo' ? html.replace('/src/main.tsx', '/src/demo/entry.ts') : html),
      },
    },
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    port: 5173,
    // Cada organización entra por su subdominio: demo.localhost:5173
    allowedHosts: ['.localhost'],
    proxy: {
      // Sin changeOrigin: la API recibe el Host original y sabe de qué organización es.
      '/api': { target: 'http://localhost:3000', changeOrigin: false },
    },
  },
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts'],
  },
}));
