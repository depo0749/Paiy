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
  build: {
    chunkSizeWarningLimit: 4000,
  },
});
