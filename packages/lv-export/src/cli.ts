/**
 * lv-export — the LV of a project as `lvstudio-lv/1` for outside tools (decision 0054).
 *
 *   node --import ./packages/mcp-helper/bin/lader.mjs packages/lv-export/src/cli.ts <projekt> …
 *
 * See `cli-befehle.ts` (--hilfe). Exit code 0 ok, 1 refused, 2 usage error.
 *
 * Same start as the eigene-bausteine CLI: in Node's `strip` mode this file starts itself once
 * more with `--experimental-transform-types`, because the readers pull in packages that need
 * transforming. Only `node:` modules are imported statically.
 */
import { spawnSync } from 'node:child_process';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

const start = process.argv[1];
if (start && import.meta.url === pathToFileURL(path.resolve(start)).href) {
  const ts = (process.features as { typescript?: string | false }).typescript;
  if (ts === 'strip') {
    const r = spawnSync(
      process.execPath,
      [
        ...process.execArgv,
        '--experimental-transform-types',
        '--disable-warning=ExperimentalWarning',
        start,
        ...process.argv.slice(2),
      ],
      { stdio: 'inherit' },
    );
    if (r.error) process.stderr.write(`Abbruch: ${r.error.message}\n`);
    process.exitCode = r.status ?? 1;
  } else {
    import('./cli-commands')
      .then(({ main }) => main(process.argv.slice(2)))
      .then(
        (code) => {
          process.exitCode = code;
        },
        (e: unknown) => {
          process.stderr.write(`Abbruch: ${e instanceof Error ? e.message : String(e)}\n`);
          process.exitCode = 1;
        },
      );
  }
}
