/**
 * lv-baustein — own blocks on the command line (decision 0043, „Teilen in drei Stufen").
 *
 *   node --import ./packages/mcp-helper/bin/lader.mjs packages/eigene-bausteine/src/cli.ts <befehl> …
 *
 * Befehle: neu, pruefen, vorschau, teilen (each with --hilfe); see `cli-befehle.ts`.
 * Exit code 0 ok, 1 refused, 2 usage error.
 *
 * Why the re-start: Node's built-in type stripping (`strip` mode) refuses
 * TypeScript that needs transforming, and the converters pull in
 * `packages/pdf`, which uses parameter properties. In `strip` mode this file
 * starts itself once more with `--experimental-transform-types` (same Node,
 * same arguments, output passed through). Only `node:` modules are imported
 * statically, so nothing that needs transforming loads before that.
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
    import('./cli-commands.js')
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
