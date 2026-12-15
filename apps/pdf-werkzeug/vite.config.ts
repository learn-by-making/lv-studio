import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { texterkennungDaten } from '../../packages/texterkennung/bundling/vite-daten.mjs';
import { quelleKlick, quelleReact } from '../../scripts/dev/quelle-klick.mjs';

// Das PDF-Werkzeug von LV-Studio als eigenständige App. `texterkennungDaten` liefert die Daten der Texterkennung
// (PW15) nur, wenn ein Eingang sie anfordert: `texterkennung.html` (die zweite Datei); `index.html` nie.
export default defineConfig(({ command }) => ({
  plugins: [react(quelleReact(command)), quelleKlick(), texterkennungDaten()],
  base: './',
  build: { outDir: 'dist', assetsInlineLimit: 0 },
  server: { port: 5196 },
}));
