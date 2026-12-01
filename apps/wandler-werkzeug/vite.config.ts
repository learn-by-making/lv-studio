import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Der Wandler von LV-Studio als eigenständige App.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { outDir: 'dist', assetsInlineLimit: 0 },
  server: { port: 5197 },
});
