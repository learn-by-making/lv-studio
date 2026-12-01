// Dev only: Alt+click on an element copies "path:line" of the JSX that drew it.
// Alt+Shift+click copies the chain of enclosing sources (innermost first).
//
// A Babel plugin stamps `data-src="apps/…/File.tsx:123"` on every lowercase
// (DOM) JSX element while serving; a small script injected into index.html
// handles the click. Nothing of this reaches a build: `quelleReact()` returns
// no Babel plugin outside `serve`, and `quelleKlick()` has `apply: 'serve'`.
import { relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = resolve(fileURLToPath(import.meta.url), '../../..');

/** Babel plugin: `data-src` on DOM elements, relative to the repo root. */
function quelleBabel({ types: t }) {
  return {
    name: 'lv-studio-quelle',
    visitor: {
      JSXOpeningElement(path, state) {
        const file = state.filename;
        if (!file || file.includes('node_modules')) return;
        const name = path.node.name;
        if (name.type !== 'JSXIdentifier' || !/^[a-z]/.test(name.name)) return;
        if (path.node.attributes.some((a) => a.type === 'JSXAttribute' && a.name.name === 'data-src'))
          return;
        const line = path.node.loc?.start.line;
        if (!line) return;
        const rel = relative(repoRoot, file).replace(/\\/g, '/');
        path.node.attributes.push(
          t.jsxAttribute(t.jsxIdentifier('data-src'), t.stringLiteral(`${rel}:${line}`)),
        );
      },
    },
  };
}

/** Options for `@vitejs/plugin-react`: the Babel plugin while serving, nothing otherwise. */
export function quelleReact(command) {
  return command === 'serve' ? { babel: { plugins: [quelleBabel] } } : {};
}

const CLIENT = `
(() => {
  const toast = (text) => {
    const el = document.createElement('div');
    el.textContent = 'Kopiert: ' + text;
    el.style.cssText = 'position:fixed;left:12px;bottom:12px;z-index:2147483647;padding:6px 10px;font:12px/1.4 monospace;background:#222;color:#fff;border-radius:4px;white-space:pre;pointer-events:none';
    document.body.appendChild(el);
    setTimeout(() => el.remove(), 2500);
  };
  document.addEventListener('click', (e) => {
    if (!e.altKey) return;
    let el = e.target instanceof Element ? e.target.closest('[data-src]') : null;
    if (!el) return;
    e.preventDefault();
    e.stopPropagation();
    const flash = el;
    const seen = [];
    while (el && seen.length < (e.shiftKey ? 6 : 1)) {
      const src = el.getAttribute('data-src');
      if (!seen.includes(src)) seen.push(src);
      el = el.parentElement && el.parentElement.closest('[data-src]');
    }
    const text = seen.join('\\n');
    navigator.clipboard.writeText(text).catch(() => {});
    console.log('[quelle]', text);
    toast(text);
    const old = flash.style.outline;
    flash.style.outline = '2px solid #e0f';
    setTimeout(() => { flash.style.outline = old; }, 600);
  }, true);
})();
`;

/** Vite plugin: the Alt+click handler, dev server only. */
export function quelleKlick() {
  return {
    name: 'lv-studio:quelle-klick',
    apply: 'serve',
    transformIndexHtml() {
      return [{ tag: 'script', children: CLIENT, injectTo: 'body' }];
    },
  };
}
