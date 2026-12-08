/**
 * The frame takes the shared parts from the folder entries of `@lv-studio/gemeinsam` (`/app`,
 * `/controls`, `/dock`, `/lv`, `/pages` and the older single-file entries), never from the package
 * root. The root index exports everything for the older layouts; an import from it would let the
 * frame reach any part again without anyone choosing to widen an entry.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it } from 'vitest';

const here = fileURLToPath(new URL('.', import.meta.url));

const filesBelow = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return filesBelow(path);
    return /\.tsx?$/.test(entry.name) ? [path] : [];
  });

it('no file of the frame imports the root of @lv-studio/gemeinsam', () => {
  const files = filesBelow(here);
  expect(files.length).toBeGreaterThan(10);
  const offenders = files.filter((file) =>
    /(?:from|import)\s*\(?\s*['"]@lv-studio\/gemeinsam['"]/.test(readFileSync(file, 'utf8')),
  );
  expect(offenders).toEqual([]);
});
