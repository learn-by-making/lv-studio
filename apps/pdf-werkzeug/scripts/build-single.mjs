/** Das PDF-Werkzeug als eine HTML-Datei: `npm run build:single --workspace @lv-studio/pdf-werkzeug`. */
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { einzeldatei } from '../../../scripts/layout-einzeldatei.mjs';

await einzeldatei({ appRoot: resolve(dirname(fileURLToPath(import.meta.url)), '..'), datei: 'lv-studio-pdf.html' });
