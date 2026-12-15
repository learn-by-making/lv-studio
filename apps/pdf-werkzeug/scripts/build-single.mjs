/**
 * The PDF tool as one HTML file: `npm run build:single --workspace @lv-studio/pdf-werkzeug` builds `pdf-werkzeug.html`
 * (without the text recognition; every build stops if anything of it is in the page).
 *
 * With `--mit-texterkennung` (root: `npm run build:texterkennung`) it then also builds `pdf-werkzeug-texterkennung.html`
 * („PDF-Werkzeug mit Texterkennung“, PW15: the same app with the recognition and the German data, about 3.8 MB more).
 * Since 14 Dec 2026 only on request: that file changes only when someone works on the recognition, and before a release
 * `npm run pruefen:texterkennung` builds and checks it in full. Without the flag an OCR file left from an earlier build is
 * removed, so `dist-single/` never holds one older than the normal file. `--nur-normal` is the default and still
 * accepted (no effect).
 */
import { rm } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as daten from '../../../packages/texterkennung/bundling/vite-daten.mjs';
import { einzeldatei } from '../../../scripts/layout-einzeldatei.mjs';

const appRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const OCR = 'pdf-werkzeug-texterkennung.html';
const spuren = daten.texterkennungSpuren();
console.log(`  Spuren der Texterkennung: ${daten.datenModulHerkunft === 'cache' ? 'aus dem Cache' : 'neu gepackt'} (${daten.CACHE_DIR})`);
await einzeldatei({ appRoot, datei: 'pdf-werkzeug.html', nie: spuren });
if (process.argv.includes('--mit-texterkennung')) {
  await einzeldatei({ appRoot, datei: OCR, eingang: 'texterkennung.html' });
} else {
  await rm(join(appRoot, 'dist-single', OCR), { force: true });
  console.log(`  ${OCR} nicht gebaut (nur auf Wunsch: npm run build:texterkennung)\n`);
}
