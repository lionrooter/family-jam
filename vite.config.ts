import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 5173,
    proxy: {
      '/ws': {
        target: 'ws://127.0.0.1:4173',
        ws: true,
      },
      '/healthz': {
        target: 'http://127.0.0.1:4173',
      },
    },
  },
  build: {
    target: 'es2022',
    sourcemap: true,
  },
});
