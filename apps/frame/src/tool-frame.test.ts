/**
 * The standalone tools load no engine. The frame for tools (`tool-frame.tsx`) lives in the frame's
 * package beside LV-Studio's layout, whose package depends on `@lv-studio/app-state`; what keeps the
 * engine out is only which files the tools' import graph reaches. This walks that graph from each
 * tool's `main.tsx`, file by file, as the bundler does: every value import, side-effect import,
 * re-export and dynamic import is followed; `import type` and `export type` are not (they are erased).
 * With `verbatimModuleSyntax` an import whose names are all `type …` stays as a side-effect import,
 * so it is followed too.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

interface Workspace {
  dir: string;
  exports: Record<string, string> | null;
  main: string | null;
}

/** Every workspace of the repository by its package name. */
function workspaces(): Map<string, Workspace> {
  const map = new Map<string, Workspace>();
  for (const group of ['apps', 'packages', 'modules']) {
    const base = join(ROOT, group);
    if (!existsSync(base)) continue;
    for (const name of readdirSync(base)) {
      const file = join(base, name, 'package.json');
      if (!existsSync(file)) continue;
      const pkg = JSON.parse(readFileSync(file, 'utf8')) as { name: string; exports?: Record<string, string> | string; main?: string };
      const exports = typeof pkg.exports === 'string' ? { '.': pkg.exports } : (pkg.exports ?? null);
      map.set(pkg.name, { dir: join(base, name), exports, main: pkg.main ?? null });
    }
  }
  return map;
}

const WORKSPACES = workspaces();
const CODE = /\.(tsx?|mts|jsx?|mjs)$/;

/** The source file a path names, the way the bundler finds it (`.js` written for a `.ts` file). */
function sourceFile(path: string): string | null {
  const tries = [path, path.replace(/\.js$/, '.ts'), path.replace(/\.js$/, '.tsx'), `${path}.ts`, `${path}.tsx`, join(path, 'index.ts'), join(path, 'index.tsx')];
  return tries.find((p) => existsSync(p) && !p.endsWith(sep)) ?? null;
}

/** The import specifiers of a source that the bundler follows. */
export function followedSpecifiers(source: string): string[] {
  const text = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`])\/\/.*$/gm, '$1');
  const found: string[] = [];
  for (const m of text.matchAll(/(?:^|[\n;])\s*(import|export)\s+(type\s+)?([^'";]*?)\s*from\s*['"]([^'"]+)['"]/g)) {
    if (m[2]) continue;
    found.push(m[4] ?? '');
  }
  for (const m of text.matchAll(/(?:^|[\n;])\s*import\s*['"]([^'"]+)['"]/g)) found.push(m[1] ?? '');
  for (const m of text.matchAll(/\bimport\(\s*['"]([^'"]+)['"]\s*\)/g)) found.push(m[1] ?? '');
  return found;
}

/** A bare specifier's workspace and the file it names, or null for a package from outside. */
function workspaceFile(spec: string): { name: string; file: string | null } | null {
  const parts = spec.split('/');
  const name = spec.startsWith('@') ? parts.slice(0, 2).join('/') : (parts[0] ?? '');
  const ws = WORKSPACES.get(name);
  if (!ws) return null;
  const sub = `.${spec.slice(name.length)}` || '.';
  const key = sub === '.' ? '.' : sub;
  const target = ws.exports ? ws.exports[key] : key === '.' ? (ws.main ?? 'src/index.ts') : key;
  return { name, file: target ? sourceFile(join(ws.dir, target)) : null };
}

/** The workspaces and the outside packages reached from `entry`, and every file on the way. */
export function reach(entry: string): { workspaces: Set<string>; outside: Set<string>; files: Set<string>; unresolved: string[] } {
  const files = new Set<string>();
  const reached = new Set<string>();
  const outside = new Set<string>();
  const unresolved: string[] = [];
  const todo = [entry];
  while (todo.length > 0) {
    const file = todo.pop() as string;
    if (files.has(file)) continue;
    files.add(file);
    if (!CODE.test(file)) continue;
    for (const raw of followedSpecifiers(readFileSync(file, 'utf8'))) {
      const spec = raw.split('?')[0] ?? raw;
      if (spec.startsWith('.')) {
        const target = sourceFile(resolve(dirname(file), spec));
        if (target) todo.push(target);
        else unresolved.push(`${relative(ROOT, file)} -> ${raw}`);
        continue;
      }
      const ws = workspaceFile(spec);
      if (!ws) {
        outside.add(spec.startsWith('@') ? spec.split('/').slice(0, 2).join('/') : (spec.split('/')[0] ?? spec));
        continue;
      }
      reached.add(ws.name);
      if (ws.file) todo.push(ws.file);
      else unresolved.push(`${relative(ROOT, file)} -> ${raw}`);
    }
  }
  return { workspaces: reached, outside, files, unresolved };
}

/** The engine: the app's state and actions, and the project stack it drives. */
const ENGINE = ['@lv-studio/app-state', '@lv-studio/stapel'];

/**
 * What each tool may reach: exactly what it reached before it had the frame (8 Dec 2026, measured with
 * this walk on the commit before WZ1; the pure packages its shared middle uses), and the frame's
 * package. Anything else is new weight and fails here until someone chooses it. Chosen since: `pdf-aendern`
 * for the PDF tool (PW8, 9 Dec 2026: markings written into a new PDF; loaded on first use).
 */
const BEFORE: Record<string, readonly string[]> = {
  'pdf-werkzeug': ['abrechnung', 'bim', 'datei', 'gaeb', 'gemeinsam', 'import', 'leselv', 'lv-model', 'lv-vergleich', 'pdf', 'pdf-aendern', 'plaene', 'rueckimport', 'wandler'],
  'wandler-werkzeug': ['bim', 'check', 'core', 'datei', 'drehscheibe', 'gaeb', 'gemeinsam', 'import', 'leselv', 'lv-model', 'lv-vergleich', 'pdf', 'plaene', 'produkte', 'qualitaet', 'rueckimport', 'wandler', 'workflow'],
};
const ALLOWED: Record<string, readonly string[]> = Object.fromEntries(
  Object.entries(BEFORE).map(([tool, names]) => [tool, [...names.map((n) => `@lv-studio/${n}`), '@lv-studio/layout-frame']]),
);

describe('the standalone tools load no engine', () => {
  it('a type-only import is not followed, a value import is', () => {
    expect(followedSpecifiers("import type { A } from '@lv-studio/app-state';\nexport type { B } from './b.js';")).toEqual([]);
    expect(followedSpecifiers("import { a, type B } from './a.js';\nimport './c.css';\nexport { d } from './d.js';\nconst e = import('./e.js');")).toEqual(['./a.js', './d.js', './c.css', './e.js']);
    expect(followedSpecifiers("import {\n  type A,\n  type B,\n} from './a.js';")).toEqual(['./a.js']);
  });

  it.each(Object.keys(ALLOWED))('%s reaches neither app-state nor another engine package, only what it uses', (tool) => {
    const r = reach(join(ROOT, 'apps', tool, 'src', 'main.tsx'));
    expect(r.unresolved).toEqual([]);
    expect(r.files.size).toBeGreaterThan(20);
    expect([...r.workspaces].filter((w) => ENGINE.includes(w))).toEqual([]);
    expect([...r.workspaces].filter((w) => !ALLOWED[tool]?.includes(w)).sort()).toEqual([]);
    // The frame for tools is reached, LV-Studio's layout and its engine-bound design are not.
    const frameFiles = [...r.files].filter((f) => f.includes(`${sep}frame${sep}src${sep}`)).map((f) => relative(join(ROOT, 'apps', 'frame', 'src'), f));
    expect(frameFiles).toContain('tool-frame.tsx');
    expect(frameFiles).not.toContain('layout.tsx');
    expect(frameFiles).not.toContain('design.tsx');
  });
});

/**
 * The PDF tool's two files (PW15): the normal `pdf-werkzeug.html` (`main.tsx`) never reaches the text recognition — not
 * its workspace, not tesseract.js, not its packed data, statically or dynamically; `pdf-werkzeug-texterkennung.html`
 * (`main-texterkennung.tsx`) reaches exactly that on top.
 */
describe('the PDF tool with and without text recognition', () => {
  const RECOGNITION = '@lv-studio/texterkennung';
  const ENGINE_PACKAGES = ['tesseract.js', 'tesseract.js-core', '@tesseract.js-data/deu', 'virtual:lvs-texterkennung-daten'];

  it('the normal file reaches no recognition', () => {
    const r = reach(join(ROOT, 'apps', 'pdf-werkzeug', 'src', 'main.tsx'));
    expect(r.workspaces.has(RECOGNITION)).toBe(false);
    expect([...r.outside].filter((o) => ENGINE_PACKAGES.includes(o) || o.startsWith('virtual:'))).toEqual([]);
    expect([...r.files].some((f) => f.endsWith(`${sep}texterkennung.ts`) || f.includes(`${sep}texterkennung${sep}`))).toBe(false);
  });

  it('the file with text recognition reaches it, its data, and otherwise what the normal file reaches', () => {
    const r = reach(join(ROOT, 'apps', 'pdf-werkzeug', 'src', 'main-texterkennung.tsx'));
    expect(r.unresolved).toEqual([]);
    expect(r.workspaces.has(RECOGNITION)).toBe(true);
    expect(r.outside.has('virtual:lvs-texterkennung-daten')).toBe(true);
    // the library's own page side (with its download addresses as defaults) is never bundled: only its worker, packed
    expect([...r.outside].filter((o) => o.startsWith('tesseract'))).toEqual([]);
    expect([...r.workspaces].filter((w) => ENGINE.includes(w))).toEqual([]);
    expect([...r.workspaces].filter((w) => w !== RECOGNITION && !ALLOWED['pdf-werkzeug']?.includes(w)).sort()).toEqual([]);
  });
});

/**
 * LV-Studio's two files (15 Dec 2026), as the PDF tool's: the normal `lv-studio.html` (`apps/studio/src/main.tsx`) never
 * reaches the text recognition — not its workspace, not the browser's wiring (`@lv-studio/gemeinsam/texterkennung`), not
 * tesseract.js, not its packed data, statically or dynamically; `lv-studio-texterkennung.html` (`main-texterkennung.tsx`)
 * reaches exactly that on top of what the normal file reaches.
 */
describe('LV-Studio with and without text recognition', () => {
  const RECOGNITION = '@lv-studio/texterkennung';
  const ENGINE_PACKAGES = ['tesseract.js', 'tesseract.js-core', '@tesseract.js-data/deu', 'virtual:lvs-texterkennung-daten'];
  const normal = reach(join(ROOT, 'apps', 'studio', 'src', 'main.tsx'));

  it('the normal file reaches no recognition', () => {
    expect(normal.unresolved).toEqual([]);
    expect(normal.workspaces.has(RECOGNITION)).toBe(false);
    expect([...normal.outside].filter((o) => ENGINE_PACKAGES.includes(o) || o.startsWith('virtual:'))).toEqual([]);
    expect([...normal.files].some((f) => f.endsWith(`${sep}texterkennung.ts`) || f.includes(`${sep}texterkennung${sep}`))).toBe(false);
  });

  it('the file with text recognition reaches it, its data, and otherwise what the normal file reaches', () => {
    const r = reach(join(ROOT, 'apps', 'studio', 'src', 'main-texterkennung.tsx'));
    expect(r.unresolved).toEqual([]);
    expect(r.workspaces.has(RECOGNITION)).toBe(true);
    expect(r.outside.has('virtual:lvs-texterkennung-daten')).toBe(true);
    expect([...r.files].some((f) => f.endsWith(`${sep}gemeinsam${sep}src${sep}texterkennung.ts`))).toBe(true);
    // the library's own page side (with its download addresses as defaults) is never bundled: only its worker, packed
    expect([...r.outside].filter((o) => o.startsWith('tesseract'))).toEqual([]);
    expect([...r.workspaces].filter((w) => w !== RECOGNITION && !normal.workspaces.has(w)).sort()).toEqual([]);
    expect([...r.outside].filter((o) => o !== 'virtual:lvs-texterkennung-daten' && !normal.outside.has(o)).sort()).toEqual([]);
  });
});
