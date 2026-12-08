import { readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { isAiBlock } from '../ai-blocks.js';
import { BLOCKS, type ShippedBlockDefinition } from '../catalogue.js';
import { AI_BLOCKS, WORKFLOW_NODES } from './index.js';

/** Files in this folder that hold no definition: the assembling list and the AI block factory. */
const HELPERS = new Set(['index.ts', 'ai-block.ts']);

const definitionFiles = readdirSync(new URL('.', import.meta.url))
  .filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts') && !HELPERS.has(name))
  .sort();

/** Each definition file with what it exports. */
async function exportsOf(name: string): Promise<{ name: string; exported: unknown[] }> {
  const module: Record<string, unknown> = await import(`./${name}`);
  return { name, exported: Object.values(module) };
}

describe('one file per shipped block definition, named by its id', () => {
  it('each file exports exactly one definition, and the file is named after its id', async () => {
    for (const { name, exported } of await Promise.all(definitionFiles.map(exportsOf))) {
      expect(exported, name).toHaveLength(1);
      expect(`${(exported[0] as ShippedBlockDefinition).id}.ts`, name).toBe(name);
    }
  });

  it('every definition of the catalogue and the workflow nodes is the one its file exports, and no file is left out', async () => {
    const shipped = new Map([...BLOCKS, ...WORKFLOW_NODES].map((block) => [block.id, block]));
    const files = await Promise.all(definitionFiles.map(exportsOf));
    expect(files.map((file) => file.name)).toEqual([...shipped.keys()].map((id) => `${id}.ts`).sort());
    for (const { name, exported } of files) {
      expect(shipped.get(name.slice(0, -'.ts'.length)) === exported[0], name).toBe(true);
    }
  });

  it('lists the AI blocks as they stand in the catalogue', () => {
    expect(AI_BLOCKS).toEqual(BLOCKS.filter((block) => isAiBlock(block.id)));
  });
});
