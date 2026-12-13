import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';

export default defineConfig({
  root: 'client',
  plugins: [react()],
  resolve: { alias: { '@shared': path.resolve(__dirname, 'shared') } },
  build: { outDir: '../dist/client', emptyOutDir: true },
  server: {
    host: '0.0.0.0',
    proxy: { '/ws': { target: 'ws://localhost:3000', ws: true } },
  },
});
