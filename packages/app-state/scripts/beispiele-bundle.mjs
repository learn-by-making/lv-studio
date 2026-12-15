/**
 * Fold the demo files of `beispiele/` into one generated TypeScript module,
 * for `ladeBeispiel()` in `@lv-studio/app-state`.
 *
 * Why: the single-file build runs from `file://`, where a page may not read the
 * files next to it, and Vite inlines neither xlsx nor IFC nor X83. So the bytes
 * go in as base64 strings, keyed `ordner/datei` (the Sonnenhof files, which sit
 * at the top of `beispiele/`, under `sonnenhof/`).
 *
 * How an app uses it (one shared layout for every app):
 *
 *   1. package.json of the app:
 *        "beispiele": "node ../../packages/app-state/scripts/beispiele-bundle.mjs src/lib/beispiele-daten.gen.ts",
 *        "build:single": "npm run beispiele && <the existing single-file build>"
 *      (paths are relative to the app folder, where npm runs the script)
 *   2. in the app:
 *        import { beispielDateienAusBase64, ladeBeispiel } from '@lv-studio/app-state';
 *        import { BEISPIEL_DATEIEN } from './lib/beispiele-daten.gen.js';
 *        const bericht = await ladeBeispiel('weidengrund', beispielDateienAusBase64(BEISPIEL_DATEIEN));
 *   3. show `bericht` (what was loaded per Gewerk, what was not and why).
 *
 * Usage: node packages/app-state/scripts/beispiele-bundle.mjs [<out.ts> …] [--nur ordner1,ordner2]
 * `--nur` limits the bundle to some demo folders (a smaller page): the studio's
 * `build:single` and `build:demo` take only `kita-lerchenbuehl` (KA3) and `realschule-kiebitzhang` (NE4),
 * the examples the release build shows, and `preisdatenbank`, the fictional prices behind „Beispiel ansehen“ of the
 * Preisdatenbank (NB4.1; without them that button finds nothing in the release). Without an output path it writes the files of all apps that are
 * there (the studio, the frame, and the older layouts where present).
 * What is not there is not an error: a missing `beispiele/` or demo folder gives
 * fewer files, and `loadExample` reports a missing file; an example whose folder
 * is not bundled is not offered (`examplesOffered`).
 *
 * The generated files are not committed (1.6 MB each, see .gitignore). The root
 * `npm run beispiele` writes all of them; it runs after `npm install`
 * (postinstall), before `npm run typecheck` and as vitest globalSetup, and every
 * app's dev/build script writes its own. A file whose content is already
 * current is not rewritten, so a running dev server does not reload.
 */
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../../beispiele');
const apps = resolve(here, '../../../apps');
const args = process.argv.slice(2);
const nurIndex = args.indexOf('--nur');
const given = args.filter((a, i) => !a.startsWith('--') && !(nurIndex >= 0 && i === nurIndex + 1));
const outArgs =
  given.length > 0
    ? given
    : [
        ['studio', 'src/beispiele-daten.gen.ts'],
        ['frame', 'src/lib/beispiele-daten.gen.ts'],
        ['stapel', 'src/lib/beispiele-daten.gen.ts'],
        ['reiter', 'src/lib/beispiele-daten.gen.ts'],
      ]
        // An app that is not in this copy of the repository (the public one has only the studio and the frame) gets nothing.
        .filter(([app]) => existsSync(join(apps, app, 'package.json')))
        .map(([app, file]) => join(apps, app, file));
const nur = nurIndex >= 0 ? new Set((args[nurIndex + 1] ?? '').split(',').filter(Boolean)) : null;
const EXT = /\.(xlsx|x8[1-6]|ifc|ids|csv|txt|md|pdf|json|eml|msg)$/i;

const entries = [];
const folders = existsSync(root) ? (await readdir(root)).sort() : [];
for (const dir of folders) {
  if (dir.startsWith('_')) continue;
  if (nur && !nur.has(dir)) continue;
  const full = join(root, dir);
  if (!(await stat(full)).isDirectory()) continue;
  for (const name of (await readdir(full)).sort()) {
    // One level of subfolders (the Kranhafen post folder).
    if ((await stat(join(full, name))).isDirectory()) {
      for (const sub of (await readdir(join(full, name))).sort()) {
        if (!EXT.test(sub) || /^LIESMICH/i.test(sub)) continue;
        const b = await readFile(join(full, name, sub));
        entries.push(`  ${JSON.stringify(`${dir}/${name}/${sub}`)}: ${JSON.stringify(b.toString('base64'))},`);
      }
      continue;
    }
    if (!EXT.test(name) || /^LIESMICH/i.test(name)) continue;
    const bytes = await readFile(join(full, name));
    entries.push(`  ${JSON.stringify(`${dir}/${name}`)}: ${JSON.stringify(bytes.toString('base64'))},`);
  }
}
if (!nur || nur.has('sonnenhof')) {
  for (const name of ['Raumliste_Sonnenhof.csv', 'Tuerliste_Sonnenhof_EG.csv', 'Einbauten_Sonnenhof_EG.csv']) {
    try {
      const bytes = await readFile(join(root, name));
      entries.push(`  ${JSON.stringify(`sonnenhof/${name}`)}: ${JSON.stringify(bytes.toString('base64'))},`);
    } catch {
      /* not there: ladeBeispiel reports the missing file */
    }
  }
}
// The example KG rule file both layouts offer as „Beispielregeln laden".
if (!nur || nur.has('kg-regeln')) {
  const name = 'KG-Regeln_Beispiel_bauablauf-4d.kgregeln.json';
  try {
    const bytes = await readFile(join(root, name));
    entries.push(`  ${JSON.stringify(`kg-regeln/${name}`)}: ${JSON.stringify(bytes.toString('base64'))},`);
  } catch {
    /* not there: the layouts say the example is not included */
  }
}
const inhalt =
  `/* Generated by packages/app-state/scripts/beispiele-bundle.mjs from beispiele/. Do not edit. Fictional data only. */\n` +
  `export const BEISPIEL_DATEIEN: Record<string, string> = {\n${entries.join('\n')}\n};\n`;
for (const outArg of outArgs) {
  const out = resolve(process.cwd(), outArg);
  const alt = await readFile(out, 'utf8').catch(() => null);
  if (alt === inhalt) {
    console.log(`  ${relative(process.cwd(), out)}: ${entries.length} Dateien (aktuell)`);
    continue;
  }
  await mkdir(dirname(out), { recursive: true });
  await writeFile(out, inhalt, 'utf8');
  console.log(`  ${relative(process.cwd(), out)}: ${entries.length} Dateien`);
}
