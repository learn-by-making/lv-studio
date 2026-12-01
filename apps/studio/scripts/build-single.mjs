/**
 * Build LV-Studio (both layouts, decision 0030) as ONE self-contained HTML file.
 *
 * Why: the normal build is a folder of files that needs a web server, because
 * a browser refuses to load a module script from `file://`. Inlined into a
 * single document there is nothing left to load, so the file can be
 * double-clicked, mailed, or dropped on a USB stick — which suits an app whose
 * whole promise is that data never leaves the machine.
 *
 * How: Vite inlines every asset (fonts included) as a data URI, then this
 * script folds the one stylesheet and the one script into the HTML. The
 * resulting file makes no network request of any kind, which the check at the
 * end of this script enforces rather than assumes.
 *
 * One file, everything in it (decision 0065, 06.11.2026: no Plus build any more):
 * lv-studio.html.
 *
 * With `--demo` it writes the same app with the demo note as dist-demo/index.html
 * for GitHub Pages (.github/workflows/demo.yml).
 *
 * Run with: npm run build:single  ·  npm run build:demo
 */

import { readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const here = dirname(fileURLToPath(import.meta.url));
const appRoot = resolve(here, '..');
const demo = process.argv.includes('--demo');
const outDir = join(appRoot, demo ? 'dist-demo' : 'dist-single');
const DATEI = demo ? 'index.html' : 'lv-studio.html';

/**
 * Drop the legacy WOFF fallback from a font `src`.
 *
 * Every browser that can run this app supports WOFF2, so the fallback is never
 * downloaded in the normal build — but inlined it would still be carried in
 * the file, roughly doubling the font payload for nothing.
 */
function dropWoffFallback(css) {
  return css.replace(
    /,\s*url\(\s*(['"]?)data:[^)]*?\1\s*\)\s*format\(\s*(['"])woff\2\s*\)/g,
    '',
  );
}

function escapeForScriptTag(code) {
  // A literal `</script>` inside the code would end the tag early. The only
  // place this can occur is a string, where the escaped form is equivalent.
  return code.replace(/<\/script>/gi, '<\\/script>');
}

await rm(outDir, { recursive: true, force: true });

async function bauen(outName) {
  process.env.LV_DEMO = demo ? '1' : '';

  await build({
    root: appRoot,
    // vite.config.ts carries the plugins that make two layouts one page: each
    // layout's stylesheet scoped to its layout, and the demo files bundled once.
    configFile: join(appRoot, 'vite.config.ts'),
    base: './',
    logLevel: 'warn',
    build: {
      outDir,
      emptyOutDir: false,
      // Inline every asset as a data URI. 100 MB is simply "no limit".
      assetsInlineLimit: 100 * 1024 * 1024,
      cssCodeSplit: false,
      rollupOptions: {
        output: {
          // One chunk, so there is exactly one script to fold in.
          inlineDynamicImports: true,
          entryFileNames: 'app.js',
          assetFileNames: 'app[extname]',
        },
      },
    },
  });

  const produced = (await readdir(outDir)).filter((name) => !name.endsWith('.html') || name === 'index.html');
  const jsName = produced.find((name) => name.endsWith('.js'));
  const cssName = produced.find((name) => name.endsWith('.css'));
  if (!jsName) throw new Error('build-single: no JS chunk was produced');

  const js = await readFile(join(outDir, jsName), 'utf8');
  const css = cssName ? dropWoffFallback(await readFile(join(outDir, cssName), 'utf8')) : '';

  const template = await readFile(join(outDir, 'index.html'), 'utf8');

  // Replacer *functions*, not replacement strings: minified JS and base64 CSS
  // are full of `$&`, "$'" and backtick-dollar sequences, which String.replace
  // would expand as substitution patterns and splice the document into itself.
  const html = template
    .replace(/\s*<script type="module"[^>]*><\/script>/, '')
    .replace(/\s*<link rel="stylesheet"[^>]*>/, '')
    .replace('</head>', () => `    <style>\n${css}\n    </style>\n  </head>`)
    .replace(
      '</body>',
      () => `    <script type="module">\n${escapeForScriptTag(js)}\n    </script>\n  </body>`,
    );

  // The promise this build makes is "no network request". Verify it instead of
  // trusting it.
  //
  // Scan a copy with the data URIs removed first: base64 contains `//` and could
  // by chance contain anything else, so scanning the raw file produces noise
  // rather than findings.
  const withoutDataUris = html.replace(/data:[a-z/+-]+;base64,[A-Za-z0-9+/=]+/g, 'data:…');

  // XML namespaces and the links libraries put in their error messages are
  // strings, not requests. Anything else is a request waiting to happen.
  const allowed = [
    /^http:\/\/www\.w3\.org\//,
    /^http:\/\/www\.gaeb\.de\//,
    // XML namespaces the XLSX writer (packages/datei) and the BCF/IDS readers
    // put into the documents they write or compare against. Strings, not requests.
    /^http:\/\/schemas\.openxmlformats\.org\//,
    /^http:\/\/purl\.org\/dc\//,
    /^https?:\/\/standards\.buildingsmart\.org\//,
    /^https?:\/\/(json-schema\.org|react\.dev|www\.i18next\.com|locize\.com)/,
    // Zod's IPv6 check wraps the candidate address in a URL and hands it to
    // `new URL()` to parse. Local syntax checking, never fetched. The variable
    // name is minified, hence the pattern rather than the literal.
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
  const absolute = [...withoutDataUris.matchAll(/https?:\/\/[^\s"'`)\\]{4,}/g)].map((m) => m[0]);
  // Protocol-relative references, which only make sense as a fetch.
  const protocolRelative = [
    ...withoutDataUris.matchAll(/(?:src|href)\s*=\s*["']\/\/[^"']+/g),
    ...withoutDataUris.matchAll(/url\(\s*["']?\/\/[^)]+/g),
  ].map((m) => m[0]);

  const offenders = [
    ...new Set([
      ...absolute.filter((url) => !allowed.some((pattern) => pattern.test(url))),
      ...protocolRelative,
    ]),
  ];
  if (offenders.length > 0) {
    throw new Error(
      `build-single: the page would reach out to the network:\n  ${offenders.join('\n  ')}`,
    );
  }

  for (const name of produced) {
    await rm(join(outDir, name), { recursive: true, force: true });
  }
  await writeFile(join(outDir, outName), html, 'utf8');

  const size = (Buffer.byteLength(html) / 1024 / 1024).toFixed(2);
  console.log(`  ${outName}  ${size} MB  →  apps/studio/${demo ? 'dist-demo' : 'dist-single'}/`);
}

await bauen(DATEI);
if (demo) {
  // Pages would run the file through Jekyll otherwise; nothing here needs it.
  await writeFile(join(outDir, '.nojekyll'), '', 'utf8');
  console.log('  Demo for GitHub Pages.\n');
} else {
  console.log('  Open it by double-clicking. No server, no install, no network.\n');
}
