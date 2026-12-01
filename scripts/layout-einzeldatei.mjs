/**
 * Ein schlankes Layout (Tabelle, Klassisch — C½ Schritt 11) als eine HTML-Datei für die
 * Entwicklung: Vite legt alles als data-URI hinein, dieses Skript faltet Stil und Skript in die
 * Seite und bricht ab, wenn die Seite eine äußere Adresse enthielte. Ausgeliefert wird nur
 * `apps/studio/dist-single/lv-studio.html`; diese Dateien sind zum Ansehen eines Layouts allein.
 *
 * Aufruf aus `apps/<layout>/scripts/build-single.mjs`:
 *   await einzeldatei({ appRoot, datei: 'lv-studio-tabelle.html' });
 */
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { build } from 'vite';

/** Namensräume und Fehlerlinks von Bibliotheken: Zeichenketten, nie abgerufen. */
const ERLAUBT = [
  /^http:\/\/www\.w3\.org\//,
  /^http:\/\/www\.gaeb\.de\//,
  /^http:\/\/schemas\.openxmlformats\.org\//,
  /^http:\/\/purl\.org\/dc\//,
  /^https?:\/\/standards\.buildingsmart\.org\//,
  /^https?:\/\/(json-schema\.org|react\.dev|www\.i18next\.com|locize\.com)/,
  /^http:\/\/\[\$\{\w+\}\]$/,
  // pdf.js (Mozilla, Apache-2.0): XML namespaces of XFA forms and XMP metadata, its licence link,
  // the dummy bases it parses URLs against, and `http://${…}` put before a link *inside* a PDF —
  // opened only when someone clicks that link. pdf.js gets the file as bytes and fetches nothing.
  /^http:\/\/www\.xfa\.org\/schema\//,
  /^http:\/\/ns\.adobe\.com\/(xdp|xfdf|xmpmeta)\//,
  /^http:\/\/www\.apache\.org\/licenses\/LICENSE-2\.0$/,
  // The third-party licence texts shown in „Über“ (THIRD-PARTY-NOTICES.txt): addresses inside the
  // licence wording, text in a <pre>, never a link and never fetched.
  /^(http:\/\/www\.apache\.org\/licenses\/|http:\/\/scripts\.sil\.org\/OFL|https:\/\/github\.com\/rsms\/inter(-tight)?)$/,
  /^(http:\/\/example\.com|https:\/\/foo\.bar)$/,
  /^http:\/\/\$\{\w+\}$/,
];

/** Die WOFF-Rückfallschrift fliegt raus: jeder Browser, der die App kann, liest WOFF2. */
const ohneWoff = (css) => css.replace(/,\s*url\(\s*(['"]?)data:[^)]*?\1\s*\)\s*format\(\s*(['"])woff\2\s*\)/g, '');

/** Ein `</script>` in einer Zeichenkette würde das Skript beenden. */
const sicherImSkript = (js) => js.replace(/<\/script>/gi, '<\\/script>');

export function aeussereAdressen(html) {
  const ohneDaten = html.replace(/data:[a-z/+-]+;base64,[A-Za-z0-9+/=]+/g, 'data:…');
  const absolut = [...ohneDaten.matchAll(/https?:\/\/[^\s"'`)\\]{4,}/g)].map((m) => m[0]).filter((u) => !ERLAUBT.some((e) => e.test(u)));
  const relativ = [...ohneDaten.matchAll(/(?:src|href)\s*=\s*["']\/\/[^"']+/g), ...ohneDaten.matchAll(/url\(\s*["']?\/\/[^)]+/g)].map((m) => m[0]);
  return [...new Set([...absolut, ...relativ])];
}

export async function einzeldatei({ appRoot, datei }) {
  const ziel = join(appRoot, 'dist-single');
  await rm(ziel, { recursive: true, force: true });
  await build({
    root: appRoot,
    configFile: join(appRoot, 'vite.config.ts'),
    base: './',
    logLevel: 'warn',
    build: {
      outDir: ziel,
      emptyOutDir: true,
      assetsInlineLimit: 100 * 1024 * 1024,
      cssCodeSplit: false,
      modulePreload: false,
      rollupOptions: { output: { inlineDynamicImports: true, entryFileNames: 'app.js', assetFileNames: 'app[extname]' } },
    },
  });
  const teile = await readdir(ziel);
  const jsName = teile.find((n) => n.endsWith('.js'));
  const cssName = teile.find((n) => n.endsWith('.css'));
  if (!jsName) throw new Error('einzeldatei: kein Skript erzeugt');
  const js = await readFile(join(ziel, jsName), 'utf8');
  const css = cssName ? ohneWoff(await readFile(join(ziel, cssName), 'utf8')) : '';
  const vorlage = await readFile(join(ziel, 'index.html'), 'utf8');
  const html = vorlage
    .replace(/\s*<script type="module"[^>]*><\/script>/, '')
    .replace(/\s*<link rel="stylesheet"[^>]*>/, '')
    .replace('</head>', () => `    <style>\n${css}\n    </style>\n  </head>`)
    .replace('</body>', () => `    <script type="module">\n${sicherImSkript(js)}\n    </script>\n  </body>`);
  const fremd = aeussereAdressen(html);
  if (fremd.length > 0) throw new Error(`einzeldatei: die Seite würde ins Netz greifen:\n  ${fremd.join('\n  ')}`);
  for (const n of teile) await rm(join(ziel, n), { recursive: true, force: true });
  await writeFile(join(ziel, datei), html, 'utf8');
  const mb = (Buffer.byteLength(html) / 1024 / 1024).toFixed(2);
  console.log(`\n  ${datei}  ${mb} MB  →  ${ziel}`);
  console.log('  Ohne Server, ohne Installation, ohne Netz.\n');
}
