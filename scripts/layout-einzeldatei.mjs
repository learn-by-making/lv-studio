/**
 * A tool app (PDF-Werkzeug, Wandler) as one HTML file: Vite puts everything in as data URIs,
 * this script folds style and script into the page and stops if the page would contain an
 * external address.
 *
 * Called from `apps/<app>/scripts/build-single.mjs`:
 *   await einzeldatei({ appRoot, datei: 'pdf-werkzeug.html' });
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
  // @cantoo/pdf-lib (MIT, the PDF tool's writer, PW8): the XML namespaces of its XMP and PDF/A metadata and its
  // default „Producer“ text (written only with `updateMetadata`, which the tool turns off); strings, never fetched.
  /^http:\/\/ns\.adobe\.com\/(xap\/1\.0|pdf\/1\.3)\/$/,
  /^http:\/\/www\.aiim\.org\/pdfa\/ns\//,
  /^https:\/\/github\.com\/Hopding\/pdf-lib$/,
  // The licence texts of the text recognition's parts (PW15) in THIRD-PARTY-NOTICES.txt, shown in „Über“ of every file:
  // zlib.js's licence header and OpenLibm's copyright line. Text in a <pre>, never a link, never fetched.
  /^https:\/\/github\.com\/(imaya\/zlib\.js|JuliaMath\/openlibm\/graphs\/contributors)$/,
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

/**
 * `eingang`: the app's HTML entry (default `index.html`; the PDF tool's second file „mit Texterkennung“ is built from
 * `texterkennung.html`, PW15). Vite builds into a folder of its own inside `dist-single` that is removed afterwards, so
 * the files of an app's two entries stand side by side. `nie`: texts the page must never contain (the normal PDF tool:
 * the recognition's data); one of them in it stops the build.
 */
export async function einzeldatei({ appRoot, datei, eingang = 'index.html', nie = [] }) {
  const ziel = join(appRoot, 'dist-single');
  const bau = join(ziel, `.bau-${datei}`);
  await rm(bau, { recursive: true, force: true });
  await rm(join(ziel, datei), { force: true });
  await build({
    root: appRoot,
    configFile: join(appRoot, 'vite.config.ts'),
    base: './',
    logLevel: 'warn',
    build: {
      outDir: bau,
      emptyOutDir: true,
      assetsInlineLimit: 100 * 1024 * 1024,
      cssCodeSplit: false,
      modulePreload: false,
      rollupOptions: { input: join(appRoot, eingang), output: { inlineDynamicImports: true, entryFileNames: 'app.js', assetFileNames: 'app[extname]' } },
    },
  });
  const teile = await readdir(bau);
  const jsName = teile.find((n) => n.endsWith('.js'));
  const cssName = teile.find((n) => n.endsWith('.css'));
  if (!jsName) throw new Error('einzeldatei: kein Skript erzeugt');
  const js = await readFile(join(bau, jsName), 'utf8');
  const css = cssName ? ohneWoff(await readFile(join(bau, cssName), 'utf8')) : '';
  const vorlage = await readFile(join(bau, eingang), 'utf8');
  const html = vorlage
    .replace(/\s*<script type="module"[^>]*><\/script>/, '')
    .replace(/\s*<link rel="stylesheet"[^>]*>/, '')
    .replace('</head>', () => `    <style>\n${css}\n    </style>\n  </head>`)
    .replace('</body>', () => `    <script type="module">\n${sicherImSkript(js)}\n    </script>\n  </body>`);
  const fremd = aeussereAdressen(html);
  if (fremd.length > 0) throw new Error(`einzeldatei: die Seite würde ins Netz greifen:\n  ${fremd.join('\n  ')}`);
  const verboten = nie.filter((s) => html.includes(s));
  if (verboten.length > 0) throw new Error(`einzeldatei: ${datei} enthält, was nie hinein darf:\n  ${verboten.map((s) => s.slice(0, 60)).join('\n  ')}`);
  await rm(bau, { recursive: true, force: true });
  await writeFile(join(ziel, datei), html, 'utf8');
  const mb = (Buffer.byteLength(html) / 1024 / 1024).toFixed(2);
  console.log(`\n  ${datei}  ${mb} MB  →  ${ziel}`);
  console.log('  Ohne Server, ohne Installation, ohne Netz.\n');
}
