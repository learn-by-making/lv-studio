import { describe, expect, it } from 'vitest';
import { blockSet } from './block-id.js';
import { BLOCKS, type BlockId, blockEntry, isBuiltInBlockId } from './catalogue.js';
import type { WorkflowNodeId } from './nodes.js';

/** A side table keyed by shipped ids, with not every id in it. */
const CODES: Readonly<Partial<Record<BlockId | WorkflowNodeId, string>>> = { liste: 'LST', eingang: 'IN' };

describe('BlockId: shipped ids, read with ids from stored data', () => {
  it('knows every catalogue block and nothing else', () => {
    for (const b of BLOCKS) expect(isBuiltInBlockId(b.id), b.id).toBe(true);
    // The Workflow node is not in the catalogue (IN and OUT are, KB1); an own block never is.
    for (const id of ['workflow', 'eigen:daemmung@1', '', 'constructor']) expect(isBuiltInBlockId(id), id).toBe(false);
    expect(isBuiltInBlockId('eingang')).toBe(true);
  });

  it('a table entry for a shipped id or a Workflow node; none for an own block or an inherited name', () => {
    expect(blockEntry(CODES, 'liste')).toBe('LST');
    expect(blockEntry(CODES, 'eingang')).toBe('IN');
    expect(blockEntry(CODES, 'eigen:daemmung@1')).toBeUndefined();
    expect(blockEntry(CODES, 'constructor')).toBeUndefined();
  });

  it('a block set answers any string', () => {
    const set = blockSet(['lv', 'eingang']);
    expect(set.has('lv')).toBe(true);
    expect(set.has('eingang')).toBe(true);
    expect(set.has('eigen:lv@1')).toBe(false);
  });
});
