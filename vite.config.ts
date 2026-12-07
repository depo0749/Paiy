import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  optimizeDeps: {
    exclude: ['monaco-editor'],
  },
  worker: {
    format: 'es',
  },
  // Monaco is intentionally lazy-loaded; CI enforces the 4 MB editor-bundle ceiling.
  preview: {
    // Railway's health checker calls the service through an internal host header.
    // This is a static asset server, so accept the platform-generated host.
    allowedHosts: true, // Includes Railway's internal health-check host header.
  },
  build: {
    chunkSizeWarningLimit: 4000,
  },
});
