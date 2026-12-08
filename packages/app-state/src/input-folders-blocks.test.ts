import { INPUT_FOLDERS } from '@lv-studio/ablage';
import { isBuiltInBlockId } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';

/**
 * `@lv-studio/ablage` keeps no dependency on the catalogue, so its filing table names blocks as plain
 * strings. This is the one place that may import both, and it checks those names.
 */
describe('the filing table names blocks of the catalogue', () => {
  const named = INPUT_FOLDERS.flatMap((row) => row.from.flatMap((m) => ('block' in m ? [{ row: row.word, block: m.block }] : [])));

  it('names some blocks at all', () => {
    expect(named.length).toBeGreaterThan(0);
  });

  it('every block a row names is a shipped block', () => {
    const unknown = named.filter((n) => !isBuiltInBlockId(n.block)).map((n) => `${n.row}: ${n.block}`);
    expect(unknown).toEqual([]);
  });
});
