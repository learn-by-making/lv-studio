import { execFileSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The apps import their demo data from `beispiele-daten.gen.ts`, which is
 * generated, not committed. Writing it here makes `npx vitest` work in a fresh
 * clone even without `npm install`'s postinstall; a current file is left as is.
 */
export default function setup(): void {
  const root = dirname(fileURLToPath(import.meta.url));
  execFileSync(
    process.execPath,
    [resolve(root, 'packages/app-state/scripts/beispiele-bundle.mjs')],
    {
      cwd: root,
      stdio: 'ignore',
    },
  );
}
