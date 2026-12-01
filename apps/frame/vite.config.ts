import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The development build of the layout "frame" (the new frame); it ships in apps/studio.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: { outDir: 'dist', assetsInlineLimit: 0 },
  server: { port: 5197 },
});
