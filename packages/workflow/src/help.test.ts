import { describe, expect, it } from 'vitest';
import { BLOCKS } from './catalogue.js';
import { WORKFLOW_NODES } from './blocks/index.js';

describe('the help text of a block', () => {
  it('is on every block of the catalogue, short and long not empty', () => {
    for (const block of BLOCKS) {
      expect(block.help.short.trim(), block.id).not.toBe('');
      expect(block.help.long.trim(), block.id).not.toBe('');
    }
  });

  it('is on no Workflow node, which is not in the catalogue (IN and OUT are, KB1)', () => {
    const inCatalogue = new Set(BLOCKS.map((block) => block.id));
    const outside = WORKFLOW_NODES.filter((block) => !inCatalogue.has(block.id));
    expect(outside.map((block) => block.id)).toEqual(['workflow']);
    for (const block of outside) expect(block.help, block.id).toBeUndefined();
  });
});
