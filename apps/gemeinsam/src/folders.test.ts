/**
 * The direction of imports between the four folders of the shared parts. `controls/` is the ground
 * every part stands on, so it imports from none of the others; `dock/` and `lv/` are the frames the
 * pages are shown in, so they import no page. The imports between `dock/` and `lv/`, and the few
 * others that break the rule, are listed by file below. The list may only shrink: a new import that
 * is not on it fails, and so does a listed one that is gone, so the list always says what is true.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, posix, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const SRC = fileURLToPath(new URL('.', import.meta.url));
const FOLDERS = ['controls', 'dock', 'lv', 'pages'] as const;
type Folder = (typeof FOLDERS)[number];

/** Which folders each folder may import from without being listed. */
const MAY_IMPORT: Readonly<Record<Folder, readonly Folder[]>> = {
  controls: [],
  dock: ['controls'],
  lv: ['controls'],
  pages: ['controls', 'dock', 'lv'],
};

/** Every import across folders that `MAY_IMPORT` does not allow, as `file -> imported file`. */
const EXCEPTIONS: readonly string[] = [
  'dock/page-window.tsx -> lv/lv-table.js',
  'dock/properties.tsx -> lv/lv-table.js',
  'dock/properties.tsx -> lv/lv-table-parts.js',
  'dock/properties.tsx -> lv/position-window.js',
  'dock/window-frame.tsx -> lv/slip.js',
  'dock/workflow-tabs.tsx -> lv/lv-table.js',
  'dock/properties.test.tsx -> lv/lv-table.js',
  'dock/setting-lock.test.tsx -> lv/lv-table.js',
  'dock/status-line.test.tsx -> lv/lv-grid.js',
  'dock/status-line.test.tsx -> lv/test-lv-grid-words.js',
  'lv/lv-grid.tsx -> dock/properties.js',
  'lv/lv-grid.tsx -> dock/selection.js',
  'lv/lv-grid.test.tsx -> dock/selection.js',
  'dock/lv-status.test.tsx -> pages/project-pages.js',
];

const filesBelow = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return filesBelow(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });

/** Static, side-effect and dynamic import specifiers, and those of `export … from`. */
const SPECIFIER = /(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+)['"]/g;

/** Every import of a file in one folder from a file in another, as `file -> imported file`. */
const crossings = (): { from: Folder; to: Folder; line: string }[] =>
  FOLDERS.flatMap((folder) =>
    filesBelow(join(SRC, folder)).flatMap((file) => {
      const from = relative(SRC, file).split(sep).join('/');
      return [...readFileSync(file, 'utf8').matchAll(SPECIFIER)].flatMap((match) => {
        const specifier = (match[1] ?? '').split('?')[0] ?? '';
        if (!specifier.startsWith('.')) return [];
        const target = posix.normalize(posix.join(posix.dirname(from), specifier));
        const to = FOLDERS.find((f) => target.startsWith(`${f}/`));
        return to && to !== folder ? [{ from: folder, to, line: `${from} -> ${target}` }] : [];
      });
    }),
  );

it('no folder imports against the direction, except the listed files', () => {
  const found = crossings();
  expect(found.length).toBeGreaterThan(0);
  const against = found
    .filter(({ from, to }) => !MAY_IMPORT[from].includes(to))
    .map(({ line }) => line);
  expect(against.filter((line) => !EXCEPTIONS.includes(line))).toEqual([]);
  expect(EXCEPTIONS.filter((line) => !against.includes(line))).toEqual([]);
});
