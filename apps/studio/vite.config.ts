import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import postcss, { type AcceptedPlugin } from 'postcss';
import { defineConfig, type Plugin } from 'vite';
import { texterkennungDaten } from '../../packages/texterkennung/bundling/vite-daten.mjs';
import { quelleKlick, quelleReact } from '../../scripts/dev/quelle-klick.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const norm = (p: string) => p.replace(/\\/g, '/');

/**
 * The layout the studio hosts and the folder its global stylesheet lives in. That is the frame
 * alone; the other layouts build on their own.
 */
const LAYOUT_DIRS: { key: 'frame'; dir: string }[] = [{ key: 'frame', dir: `${norm(resolve(here, '../frame/src'))}/` }];

/** Index where the first compound selector of `s` ends (whitespace or combinator outside brackets). */
function compoundEnd(s: string): number {
  let depth = 0;
  for (let i = 0; i < s.length; i += 1) {
    const c = s[i];
    if (c === '(' || c === '[') depth += 1;
    else if (c === ')' || c === ']') depth -= 1;
    else if (
      depth === 0 &&
      (c === ' ' || c === '>' || c === '+' || c === '~' || c === '\n' || c === '\t')
    )
      return i;
  }
  return s.length;
}

/**
 * One selector of a layout's stylesheet, made to match only while that layout
 * is shown (`<html data-layout="…">`). `:where()` adds no specificity, so every
 * rule wins and loses exactly as it did in the layout's own build.
 *
 *   :root[data-theme="dark"]  →  :root[data-theme="dark"]:where([data-layout="stapel"])
 *   html, body, #root         →  html:where(…), :where(:root[data-layout="stapel"]) body, …
 *   .sheet td                 →  :where(:root[data-layout="stapel"]) .sheet td
 */
export function scopeSelector(selector: string, key: string): string {
  const attr = `[data-layout="${key}"]`;
  const s = selector.trim();
  const root = /^(:root|html)(?![\w-])/.exec(s);
  if (root) {
    const end = compoundEnd(s);
    return `${s.slice(0, end)}:where(${attr})${s.slice(end)}`;
  }
  if (s === '*') return `:root:where(${attr}), :where(:root${attr}) *`;
  return `:where(:root${attr}) ${s}`;
}

function scopePlugin(key: string): AcceptedPlugin {
  return {
    postcssPlugin: 'lv-studio-scope-layout',
    Once(root) {
      root.walkRules((rule) => {
        const parent = rule.parent;
        if (
          parent &&
          parent.type === 'atrule' &&
          /keyframes$/i.test((parent as { name: string }).name)
        )
          return;
        rule.selectors = rule.selectors.map((sel) => scopeSelector(sel, key));
      });
    },
  };
}

/**
 * Every layout ships a global stylesheet (`:root` tokens, `body`, `*`). Hosted
 * side by side, each must apply only while its layout is shown, or one leaks
 * into the other. Runs before Vite's own CSS handling, on the raw source.
 */
export function scopeLayouts(): Plugin {
  return {
    name: 'lv-studio:scope-layouts',
    enforce: 'pre',
    async transform(code, id) {
      const file = norm(id.split('?')[0] ?? id);
      if (!file.endsWith('.css')) return null;
      const layout = LAYOUT_DIRS.find((l) => file.startsWith(l.dir));
      if (!layout) return null;
      const out = await postcss([scopePlugin(layout.key)]).process(code, { from: file });
      return { code: out.css, map: null };
    },
  };
}

/**
 * The demo files go in once, and only those the studio's script bundled (`beispiele:beta` for the
 * single file: Lerchenbühl and the example prices of the Preisdatenbank). The frame imports its own generated copy (`src/lib/beispiele-daten.gen.ts`);
 * in the studio that import resolves to the studio's one copy.
 */
export function beispieleEinmal(): Plugin {
  const own = resolve(here, 'src/beispiele-daten.gen.ts');
  return {
    name: 'lv-studio:beispiele-einmal',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || !/beispiele-daten\.gen(\.js|\.ts)?$/.test(source)) return null;
      const from = norm(importer);
      if (!LAYOUT_DIRS.some((l) => from.startsWith(l.dir))) return null;
      return own;
    },
  };
}

// `texterkennungDaten` serves the text recognition's data only when an entry asks for it: `texterkennung.html` (the
// second file `lv-studio-texterkennung.html`), never `index.html`.
export default defineConfig(({ command }) => ({
  plugins: [scopeLayouts(), beispieleEinmal(), react(quelleReact(command)), quelleKlick(), texterkennungDaten()],
  define: {
    // The online demo (GitHub Pages) shows a note that it is for trying out.
    __LV_DEMO__: JSON.stringify(process.env.LV_DEMO === '1'),
  },
  base: './',
  build: { outDir: 'dist', assetsInlineLimit: 0 },
  server: { port: 5190 },
}));
