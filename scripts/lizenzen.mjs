#!/usr/bin/env node
/**
 * Regenerate THIRD-PARTY-LICENSES.md from node_modules: every package that ends
 * up in the app build, with version and licence; and THIRD-PARTY-NOTICES.txt, the full
 * licence text of each of them (shipped in every release ZIP and shown in „Über“,
 * apps/gemeinsam/src/controls/about.tsx).
 *
 *   node scripts/lizenzen.mjs            write both files
 *   node scripts/lizenzen.mjs --pruefen  only check: exit 1 if a file is out of date,
 *                                        a licence is not on the list below or a
 *                                        package's licence text is missing
 *
 * What counts: the `dependencies` (not `devDependencies`) of every workspace, minus
 * the workspaces themselves, and everything those depend on in turn — the tree that
 * Vite folds into `lv-studio.html`. Build tools (Vite, TypeScript, Biome, vitest) are
 * devDependencies and ship nothing. Run `npm install` first. No dependencies, Node ≥ 20.
 *
 * `lizenzDateien()` gives both texts without writing; the export of the public repository
 * writes them anew for the workspaces it exports.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const AUSGABE = join(ROOT, 'THIRD-PARTY-LICENSES.md');
const TEXTE = join(ROOT, 'THIRD-PARTY-NOTICES.txt');

/** The licence file of a package: LICENSE, LICENCE, LICENSE.md, LICENSE-MIT, COPYING … */
const LIZENZDATEI = /^(licen[cs]e(-mit)?|copying)(\.(md|txt))?$/i;

/**
 * Packages that ship no licence text of their own. Their package.json names the licence and
 * the author; the text below is the standard SPDX wording of that licence with that author,
 * and the file says so — never a text that pretends to come from the package.
 */
const OHNE_TEXT = new Map([
  ['@nodable/entities', { lizenz: 'MIT', inhaber: 'Amit Gupta' }],
  ['@tesseract.js-data/deu', { lizenz: 'MIT', inhaber: 'Balearica' }],
  ['tr46', { lizenz: 'MIT', inhaber: 'Sebastian Mayr' }],
]);

/**
 * What a package carries inside without its notice (PW15, the text recognition): the libraries compiled into
 * tesseract.js-core's WebAssembly core, the modules bundled into tesseract.js's worker script, and where the German
 * language data comes from. The texts are kept in the repository (`packages/texterkennung/lizenzen/`, taken from the
 * upstream sources named there) and follow the package's own text.
 */
const ZUSAETZE = new Map([
  ['tesseract.js', 'packages/texterkennung/lizenzen/im-worker.txt'],
  ['tesseract.js-core', 'packages/texterkennung/lizenzen/im-kern.txt'],
  ['@tesseract.js-data/deu', 'packages/texterkennung/lizenzen/sprachdaten.txt'],
]);

const MIT_TEXT = (inhaber) => `MIT License

Copyright (c) ${inhaber}

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

/**
 * Licences that may be combined with LV-Studio's licence, AGPL-3.0-or-later,
 * and shipped in one file. Apache-2.0, MIT, BSD and ISC are compatible with (A)GPL-3.0. Anything
 * else is listed as „prüfen" and makes --pruefen fail: a new dependency under an unknown or
 * other copyleft licence (GPL-2.0-only, for one, is not compatible) needs a person's look,
 * not a default.
 */
const PROJEKTLIZENZ = 'AGPL-3.0-or-later';
const VERTRAEGLICH = new Map([
  ['AGPL-3.0-or-later', 'gleiche Lizenz'],
  ['AGPL-3.0-only', 'gleiche Lizenz, Version 3'],
  ['GPL-3.0-or-later', 'mit AGPL-3.0 kombinierbar (Abschnitt 13)'],
  ['GPL-3.0-only', 'mit AGPL-3.0 kombinierbar (Abschnitt 13)'],
  ['LGPL-3.0-or-later', 'mit (A)GPL-3.0 verträglich'],
  ['Apache-2.0', 'permissiv, mit (A)GPL-3.0 verträglich'],
  ['MIT', 'permissiv'],
  ['ISC', 'permissiv'],
  ['BSD-2-Clause', 'permissiv'],
  ['BSD-3-Clause', 'permissiv'],
  ['0BSD', 'permissiv'],
  ['CC0-1.0', 'gemeinfrei'],
  ['Unlicense', 'gemeinfrei'],
  ['BlueOak-1.0.0', 'permissiv'],
  ['OFL-1.1', 'Schriftlizenz; Mitliefern in Software erlaubt, Schrift nicht allein verkaufen'],
]);

function lies(datei) {
  return JSON.parse(readFileSync(datei, 'utf8'));
}

function workspaces() {
  const root = lies(join(ROOT, 'package.json'));
  const muster = root.workspaces ?? [];
  const ordner = [];
  for (const m of muster) {
    const basis = m.replace(/\/\*$/, '');
    const voll = join(ROOT, basis);
    if (!existsSync(voll)) continue;
    for (const name of readdirSync(voll)) {
      const pj = join(voll, name, 'package.json');
      if (existsSync(pj)) ordner.push(join(voll, name));
    }
  }
  return ordner;
}

/** Node's lookup: <von>/node_modules/<name>, then each parent up to the root. */
function finde(name, von) {
  let dir = von;
  for (;;) {
    const kandidat = join(dir, 'node_modules', ...name.split('/'));
    if (existsSync(join(kandidat, 'package.json'))) return kandidat;
    if (dir === ROOT || dirname(dir) === dir) return null;
    dir = dirname(dir);
  }
}

function lizenzVon(pj) {
  if (typeof pj.license === 'string') return pj.license;
  if (pj.license && typeof pj.license.type === 'string') return pj.license.type;
  if (Array.isArray(pj.licenses)) return pj.licenses.map((l) => l.type ?? l).join(' OR ');
  return 'UNBEKANNT';
}

function vertraeglich(lizenz) {
  // „MIT OR Apache-2.0" is fine when one side is; „(MIT AND X)" needs both.
  const teile = lizenz.replace(/[()]/g, '').split(/\s+OR\s+/);
  return teile.some((teil) => teil.split(/\s+AND\s+/).every((t) => VERTRAEGLICH.has(t.trim())));
}

/**
 * Both files as text, from node_modules: the `dependencies` of every workspace but those
 * `ohne(<folder relative to the root, with „/“>)` leaves out, and what they depend on in turn.
 */
export function lizenzDateien({ ohne = () => false } = {}) {
  const eigene = new Set();
  const start = [];
  for (const ws of workspaces()) {
    const pj = lies(join(ws, 'package.json'));
    // A workspace left out is still one of ours, never a third-party package.
    eigene.add(pj.name);
    if (ohne(relative(ROOT, ws).split('\\').join('/'))) continue;
    for (const name of Object.keys(pj.dependencies ?? {})) start.push({ name, von: ws, fuer: pj.name });
  }

  const gefunden = new Map();
  const fehlt = [];
  const offen = start.filter((s) => !eigene.has(s.name));
  while (offen.length > 0) {
    const { name, von, fuer } = offen.shift();
    const dir = finde(name, von);
    if (!dir) {
      fehlt.push(`${name} (gebraucht von ${fuer})`);
      continue;
    }
    const pj = lies(join(dir, 'package.json'));
    const schluessel = `${pj.name}@${pj.version}`;
    const eintrag = gefunden.get(schluessel);
    if (eintrag) {
      eintrag.fuer.add(fuer);
      continue;
    }
    gefunden.set(schluessel, { name: pj.name, version: pj.version, lizenz: lizenzVon(pj), dir, fuer: new Set([fuer]) });
    for (const kind of Object.keys(pj.dependencies ?? {})) offen.push({ name: kind, von: dir, fuer: pj.name });
  }

  const liste = [...gefunden.values()].sort((a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version));
  const problem = liste.filter((p) => !vertraeglich(p.lizenz));

  const zeilen = [
    '# Lizenzen der Abhängigkeiten',
    '',
    `LV-Studio steht unter der GNU Affero General Public License, Version 3 oder später (${PROJEKTLIZENZ};`,
    'siehe `LICENSE` und `NOTICE`). In die App-Dateien (`lv-studio.html`, `lv-studio-texterkennung.html`,',
    '`wandler.html`, `pdf-werkzeug.html`, `pdf-werkzeug-texterkennung.html`) gehen außerdem diese Pakete ein — die',
    'Laufzeit-Abhängigkeiten aller Workspaces und deren Abhängigkeiten. Werkzeuge, die nur zum',
    'Bauen und Testen dienen (Vite, TypeScript, Biome, vitest, Testing Library), sind nicht dabei;',
    'sie liefern nichts aus.',
    '',
    'Erzeugt mit `node scripts/lizenzen.mjs` aus `node_modules`; nicht von Hand ändern.',
    '',
    `| Paket | Version | Lizenz | mit ${PROJEKTLIZENZ} verträglich | gebraucht von |`,
    '|---|---|---|---|---|',
    ...liste.map((p) => {
      const ok = vertraeglich(p.lizenz);
      const art = ok
        ? p.lizenz
            .replace(/[()]/g, '')
            .split(/\s+OR\s+/)
            .map((t) => VERTRAEGLICH.get(t.trim()))
            .find(Boolean)
        : '';
      return `| ${p.name} | ${p.version} | ${p.lizenz} | ${ok ? `ja (${art})` : '**prüfen**'} | ${[...p.fuer].sort().join(', ')} |`;
    }),
    '',
    problem.length === 0
      ? `${liste.length} Pakete, alle mit einer Lizenz, die mit ${PROJEKTLIZENZ} verträglich ist.`
      : `${liste.length} Pakete; **${problem.length} mit einer Lizenz, die eine Person prüfen muss**: ${problem.map((p) => p.name).join(', ')}.`,
    '',
    'Die Schriften Inter, IBM Plex Sans Condensed und IBM Plex Mono (`@fontsource/inter`,',
    '`@fontsource/ibm-plex-sans-condensed`, `@fontsource/ibm-plex-mono`) stehen',
    'unter der SIL Open Font License 1.1. Sie werden in die App-Datei eingebettet; die OFL erlaubt das,',
    'solange die Schriften nicht allein verkauft werden und Copyright-Hinweis und Lizenztext jeder',
    'Kopie beiliegen.',
    '',
    'MIT und Apache-2.0 verlangen ebenso, dass Copyright-Hinweis und Lizenztext mit dem Programm',
    'weitergegeben werden. Die vollständigen Texte aller Pakete stehen in `THIRD-PARTY-NOTICES.txt`;',
    'die Datei liegt in jedem Release-ZIP und steht in der App unter „Über“.',
    '',
  ];
  if (fehlt.length > 0) zeilen.push(`Nicht in node_modules gefunden (erst \`npm install\`): ${fehlt.join(', ')}.`, '');
  const text = zeilen.join('\n');

  /** The licence text of one package, line ends as LF, or null when it has none. */
  function lizenztext(p) {
    const datei = readdirSync(p.dir).find((n) => LIZENZDATEI.test(n));
    if (datei) return { text: readFileSync(join(p.dir, datei), 'utf8').replace(/\r\n/g, '\n').trim(), hinweis: '' };
    const ersatz = OHNE_TEXT.get(p.name);
    if (ersatz && ersatz.lizenz === p.lizenz && ersatz.lizenz === 'MIT')
      return {
        text: MIT_TEXT(ersatz.inhaber).trim(),
        hinweis: `Das Paket liefert keinen Lizenztext mit; package.json nennt ${ersatz.lizenz} und ${ersatz.inhaber}. Unten der Standardwortlaut dieser Lizenz.`,
      };
    return null;
  }

  const ohneText = [];
  const strich = '='.repeat(72);
  const texte = [
    'Lizenztexte der Drittanbieter-Pakete in LV-Studio',
    '',
    'LV-Studio selbst steht unter der GNU Affero General Public License (Datei LICENSE). In die',
    'App-Dateien gehen diese freien Pakete ein. Danke an alle, die sie bauen und pflegen.',
    'Hier steht jedes mit seinem vollständigen Lizenztext, wie die Lizenzen es verlangen.',
    '',
    'Erzeugt mit node scripts/lizenzen.mjs aus node_modules; nicht von Hand ändern.',
    '',
  ];
  for (const p of liste) {
    const t = lizenztext(p);
    if (!t) ohneText.push(`${p.name}@${p.version}`);
    texte.push(strich, `${p.name} ${p.version} (${p.lizenz})`, strich, '');
    if (t?.hinweis) texte.push(t.hinweis, '');
    texte.push(t ? t.text : 'KEIN LIZENZTEXT GEFUNDEN', '');
    const zusatz = ZUSAETZE.get(p.name);
    if (zusatz) {
      const datei = join(ROOT, zusatz);
      if (existsSync(datei)) texte.push(`--- ${p.name}: enthalten, ohne eigenen Hinweis im Paket ---`, '', readFileSync(datei, 'utf8').replace(/\r\n/g, '\n').trim(), '');
      else ohneText.push(`${p.name}@${p.version} (Zusatz ${zusatz} fehlt)`);
    }
  }
  const textDatei = texte.join('\n');
  return { text, textDatei, liste, problem, fehlt, ohneText };
}

/** Run as a script: write both files, or with --pruefen only check them. Imported: nothing runs. */
function hauptprogramm() {
  const { text, textDatei, liste, problem, fehlt, ohneText } = lizenzDateien();
  if (process.argv.includes('--pruefen')) {
    const alt = existsSync(AUSGABE) ? readFileSync(AUSGABE, 'utf8').replace(/\r\n/g, '\n') : '';
    const fehler = [];
    if (alt !== text) fehler.push('THIRD-PARTY-LICENSES.md ist nicht aktuell — node scripts/lizenzen.mjs ausführen.');
    const altTexte = existsSync(TEXTE) ? readFileSync(TEXTE, 'utf8').replace(/\r\n/g, '\n') : '';
    if (altTexte !== textDatei) fehler.push('THIRD-PARTY-NOTICES.txt ist nicht aktuell — node scripts/lizenzen.mjs ausführen.');
    if (ohneText.length > 0) fehler.push(`Kein Lizenztext: ${ohneText.join(', ')}`);
    if (problem.length > 0) fehler.push(`Lizenz prüfen: ${problem.map((p) => `${p.name}@${p.version} (${p.lizenz})`).join(', ')}`);
    if (fehlt.length > 0) fehler.push(`Nicht gefunden: ${fehlt.join(', ')}`);
    if (fehler.length > 0) {
      console.error(fehler.join('\n'));
      process.exit(1);
    }
    console.log(`${liste.length} Pakete, Lizenzen in Ordnung, Datei aktuell.`);
  } else {
    writeFileSync(AUSGABE, text);
    writeFileSync(TEXTE, textDatei);
    console.log(`${AUSGABE}: ${liste.length} Pakete, ${problem.length} zu prüfen${fehlt.length ? `, ${fehlt.length} nicht gefunden` : ''}.`);
    console.log(`${TEXTE}: ${liste.length - ohneText.length} Lizenztexte${ohneText.length ? `, ohne Text: ${ohneText.join(', ')}` : ''}.`);
  }
}

if (process.argv[1] !== undefined && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) hauptprogramm();
