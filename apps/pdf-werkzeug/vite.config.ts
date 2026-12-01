import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { quelleKlick, quelleReact } from '../../scripts/dev/quelle-klick.mjs';

// Das PDF-Werkzeug von LV-Studio als eigenständige App.
export default defineConfig(({ command }) => ({
  plugins: [react(quelleReact(command)), quelleKlick()],
  base: './',
  build: { outDir: 'dist', assetsInlineLimit: 0 },
  server: { port: 5196 },
}));
