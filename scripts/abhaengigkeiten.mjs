#!/usr/bin/env node
/**
 * Check that every workspace declares the `@lv-studio/*` workspaces it imports, and only those.
 *
 *   node scripts/abhaengigkeiten.mjs            list the findings, exit 0
 *   node scripts/abhaengigkeiten.mjs --pruefen  the same, exit 1 if there is any finding (CI)
 *
 * Findings, one line each, grouped by workspace:
 * - imported by source but not in `dependencies`;
 * - imported only by tests but in neither `dependencies` nor `devDependencies`;
 * - declared but imported nowhere in the workspace;
 * - imported but not a workspace of this repository;
 * - a cycle between workspaces (source and test imports alike: `tsc --build` refuses circular
 *   references, and every file under `src/` is in the package's program, tests included);
 * - a package in `tsc --build` (referenced from the root tsconfig.json) imports such a package
 *   from a file of its program without a `references` entry for it — the build would then read
 *   a stale `dist`; and a `references` entry for a package it does not import.
 *
 * What counts as an import: `from '…'` (import and export), `import '…'`, `import('…')`,
 * `require('…')` and `vi.mock('…')`/`vi.importActual('…')`, in .ts/.tsx/.mts/.js/.mjs files
 * anywhere in the workspace (src, scripts, vite.config.ts). A subpath (`@lv-studio/x/y`) counts
 * for `@lv-studio/x`. A package's own name is not a dependency. A name in prose or in an
 * `npm run … --workspace` call is not an import (the desktop app builds the studio that way and
 * needs no declaration: npm links every workspace at the root). Comments are not stripped, so an
 * import written out in a comment counts as one. CSS `@import` of a workspace does not occur and is
 * not read; which subpaths a package `exports` is not checked here (the build fails on a wrong one).
 *
 * A test is a `*.test.*` / `*.spec.*` file, or a file imported (relatively) only by tests, such as
 * test-helpers.ts or test-data/; `packages/tests` is tests only. A file nobody imports counts as
 * source. Workspaces that are not there (the public repository leaves some out) are simply not
 * read. No dependencies, Node ≥ 20.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SCOPE = '@lv-studio/';
const CODE = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const SKIP = new Set(['node_modules', 'dist', 'dist-single', 'target', 'shots', '.vite']);
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;
const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\s*\(\s*|\bvi\.(?:mock|importActual)\s*\(\s*)['"]([^'"\n]+)['"]/g;
/** Workspaces whose every file is a test. */
const TESTS_ONLY = new Set(['@lv-studio/tests']);

/** JSON with comments and trailing commas, as tsconfig files are written. */
function readJsonc(file) {
  const text = readFileSync(file, 'utf8').replace(/("(?:\\.|[^"\\])*")|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (_, s) => s ?? '');
  return JSON.parse(text.replace(/,(\s*[}\]])/g, '$1'));
}

function workspaces() {
  const dirs = [];
  for (const pattern of readJsonc(join(ROOT, 'package.json')).workspaces ?? []) {
    const base = join(ROOT, pattern.replace(/\/\*$/, ''));
    if (!existsSync(base)) continue;
    for (const name of readdirSync(base)) if (existsSync(join(base, name, 'package.json'))) dirs.push(join(base, name));
  }
  return dirs.map((dir) => ({ dir, pkg: readJsonc(join(dir, 'package.json')) }));
}

function codeFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) codeFiles(path, out);
    else if (CODE.test(entry.name) && !entry.name.endsWith('.gen.ts') && !entry.name.endsWith('.d.ts')) out.push(path);
  }
  return out;
}

/** The file a relative specifier points to, as the bundler resolves `./x`, `./x.js`, `./x/`. */
function resolveLocal(from, spec, known) {
  const base = resolve(dirname(from), spec);
  const stem = base.replace(/\.[cm]?jsx?$/, '');
  const candidates = [base, ...['.ts', '.tsx', '.mts', '.js', '.mjs'].flatMap((e) => [stem + e, join(base, `index${e}`)])];
  return candidates.find((c) => known.has(c));
}

const all = workspaces();
const byName = new Map(all.map((w) => [w.pkg.name, w]));
const rootRefs = new Set((readJsonc(join(ROOT, 'tsconfig.json')).references ?? []).map((r) => resolve(ROOT, r.path)));
const inBuild = (w) => rootRefs.has(w.dir) || rootRefs.has(join(w.dir, 'tsconfig.json'));

const findings = new Map();
const report = (w, line) => findings.set(w.pkg.name, [...(findings.get(w.pkg.name) ?? []), line]);
const edges = new Map();

for (const w of all) {
  const files = codeFiles(w.dir);
  const known = new Set(files);
  const imports = new Map(files.map((f) => [f, { local: [], ws: new Set() }]));
  for (const f of files) {
    for (const [, spec] of readFileSync(f, 'utf8').matchAll(IMPORT)) {
      if (spec.startsWith('.')) {
        const target = resolveLocal(f, spec, known);
        if (target) imports.get(f).local.push(target);
      } else if (spec.startsWith(SCOPE)) {
        const name = spec.split('/').slice(0, 2).join('/');
        if (name !== w.pkg.name) imports.get(f).ws.add(name);
      }
    }
  }
  // Tests: by name, then every file whose importers are all tests, until nothing changes.
  const importers = new Map(files.map((f) => [f, []]));
  for (const [f, { local }] of imports) for (const t of local) importers.get(t).push(f);
  const tests = new Set(files.filter((f) => TESTS_ONLY.has(w.pkg.name) || TEST_FILE.test(f)));
  for (let grew = true; grew; ) {
    grew = false;
    for (const f of files) {
      const by = importers.get(f);
      if (tests.has(f) || by.length === 0 || !by.every((i) => tests.has(i))) continue;
      tests.add(f);
      grew = true;
    }
  }
  const source = new Set();
  const testOnly = new Set();
  const program = new Set();
  const tsconfig = existsSync(join(w.dir, 'tsconfig.json')) ? readJsonc(join(w.dir, 'tsconfig.json')) : {};
  const include = (tsconfig.include ?? []).map((g) => join(w.dir, g.split('*')[0]));
  for (const [f, { ws }] of imports) {
    for (const name of ws) {
      (tests.has(f) ? testOnly : source).add(name);
      if (include.some((dir) => f.startsWith(dir))) program.add(name);
    }
  }
  for (const name of source) testOnly.delete(name);
  const deps = new Set(Object.keys(w.pkg.dependencies ?? {}).filter((d) => d.startsWith(SCOPE)));
  const devDeps = new Set(Object.keys(w.pkg.devDependencies ?? {}).filter((d) => d.startsWith(SCOPE)));
  const short = (n) => n.slice(SCOPE.length);
  for (const name of [...source, ...testOnly].sort()) {
    if (!byName.has(name)) report(w, `${short(name)}: importiert, aber kein Workspace`);
    else if (source.has(name) && !deps.has(name)) report(w, `${short(name)}: im Quelltext importiert, fehlt in dependencies`);
    else if (!deps.has(name) && !devDeps.has(name)) report(w, `${short(name)}: nur in Tests importiert, nicht deklariert`);
  }
  for (const name of [...deps, ...devDeps].sort()) if (!source.has(name) && !testOnly.has(name)) report(w, `${short(name)}: deklariert, aber nirgends importiert`);
  if (inBuild(w)) {
    const refs = new Set((tsconfig.references ?? []).map((r) => resolve(w.dir, r.path).replace(/[\\/]tsconfig\.json$/, '')));
    for (const name of [...program].sort()) {
      const target = byName.get(name);
      if (target && inBuild(target) && !refs.has(target.dir)) report(w, `${short(name)}: importiert, fehlt in references (tsconfig.json)`);
    }
    const imported = new Set([...program].map((n) => byName.get(n)?.dir));
    for (const ref of [...refs].sort()) if (!imported.has(ref)) report(w, `${relative(w.dir, ref).replaceAll('\\', '/')}: in references (tsconfig.json), aber nicht importiert`);
  }
  edges.set(w.pkg.name, [...source, ...testOnly].filter((n) => byName.has(n)));
}

// Cycles: depth-first search; a grey node met again closes a cycle.
const state = new Map();
const path = [];
const cycles = new Set();
function visit(name) {
  state.set(name, 'grey');
  path.push(name);
  for (const next of edges.get(name) ?? []) {
    if (state.get(next) === 'grey') cycles.add([...path.slice(path.indexOf(next)), next].map((n) => n.slice(SCOPE.length)).join(' → '));
    else if (!state.has(next)) visit(next);
  }
  path.pop();
  state.set(name, 'black');
}
for (const name of [...edges.keys()].sort()) if (!state.has(name)) visit(name);
for (const cycle of cycles) report({ pkg: { name: `${SCOPE}${cycle.split(' → ')[0]}` } }, `Kreis: ${cycle}`);

const count = [...findings.values()].reduce((n, lines) => n + lines.length, 0);
for (const [name, lines] of [...findings].sort(([a], [b]) => a.localeCompare(b))) {
  const w = byName.get(name);
  console.log(`${name}${w ? ` (${relative(ROOT, w.dir).replaceAll('\\', '/')})` : ''}`);
  for (const line of lines) console.log(`  ${line}`);
}
if (count === 0) console.log(`${all.length} Workspaces, Abhängigkeiten passen zu den Importen.`);
else console.log(`${all.length} Workspaces, ${count} Befunde.`);
if (count > 0 && process.argv.includes('--pruefen')) process.exit(1);
