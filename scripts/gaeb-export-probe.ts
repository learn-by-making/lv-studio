/**
 * Writes X81, X82 and X83 of every X83 in `beispiele/` through the exporter, for
 * the XSD check in docs/was-geprueft-ist.md:
 *
 *     npx vite-node scripts/gaeb-export-probe.ts <ausgabe-ordner>
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { exportGaeb, importGaeb } from '@lv-studio/gaeb';

const ziel = process.argv[2];
if (!ziel) {
  console.error('Aufruf: npx vite-node scripts/gaeb-export-probe.ts <ausgabe-ordner>');
  process.exit(2);
}
mkdirSync(ziel, { recursive: true });
const wurzel = join(import.meta.dirname, '..', 'beispiele');
let n = 0;
for (const ordner of readdirSync(wurzel)) {
  const pfad = join(wurzel, ordner);
  if (!statSync(pfad).isDirectory()) continue;
  for (const datei of readdirSync(pfad).filter((f) => /\.X83$/i.test(f))) {
    const lv = importGaeb(readFileSync(join(pfad, datei), 'utf8'), datei);
    for (const phase of ['81', '82', '83'] as const) {
      const r = exportGaeb(lv.positions, lv.titles, {
        projectName: lv.projectName || ordner,
        phase,
        version: '3.3',
      });
      writeFileSync(join(ziel, `${ordner}__${datei.replace(/\.X83$/i, '')}.X${phase}`), r.xml);
      n++;
    }
  }
}
console.log(`${n} Dateien in ${ziel} geschrieben.`);
