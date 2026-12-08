import { readdirSync } from 'node:fs';
import { BLOCKS } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { SURFACES } from './index.js';
import type { DefinedSurface } from './surface.js';

/** Files in this folder that hold no surface: the assembling list and the type. */
const HELPERS = new Set(['index.ts', 'surface.ts']);

const surfaceFiles = readdirSync(new URL('.', import.meta.url))
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && !HELPERS.has(name))
  .sort();

/** Each surface file with what it exports, by export name. */
async function exportsOf(name: string): Promise<{ name: string; exported: [string, unknown][] }> {
  const module: Record<string, unknown> = await import(`./${name}`);
  return { name, exported: Object.entries(module) };
}

/** The export name the engine gives the block's definition, with `Surface` for `Block`. */
function exportName(id: string): string {
  return `${id.replace(/-(.)/g, (_, c: string) => c.toUpperCase())}Surface`;
}

describe('one file per built-in block surface, named by its id', () => {
  it('each file exports exactly one record, named and keyed after the block of its file', async () => {
    for (const { name, exported } of await Promise.all(surfaceFiles.map(exportsOf))) {
      const id = name.slice(0, -'.ts'.length);
      expect(exported, name).toHaveLength(1);
      const [key, record] = exported[0] as [string, DefinedSurface];
      expect(key, name).toBe(exportName(id));
      expect(record.id, name).toBe(id);
    }
  });

  it('every catalogue block has a file, no file is left out, and the index holds the record its file exports', async () => {
    const files = await Promise.all(surfaceFiles.map(exportsOf));
    expect(files.map((file) => file.name)).toEqual(BLOCKS.map((block) => `${block.id}.ts`).sort());
    expect(Object.keys(SURFACES).sort()).toEqual(BLOCKS.map((block) => block.id).sort());
    for (const { name, exported } of files) {
      const id = name.slice(0, -'.ts'.length) as keyof typeof SURFACES;
      expect(SURFACES[id] === exported[0]?.[1], name).toBe(true);
    }
  });
});
