import { describe, expect, it } from 'vitest';
import { BLOCKS, type BlockDefinition, holdsOneFile } from './catalogue.js';
import { setExtraCatalogue } from './extra-blocks.js';
import { WORKFLOW_NODES } from './blocks/index.js';

describe('blocks that hold exactly one file', () => {
  it('are these three shipped blocks; an own, an unknown id and an inherited name hold one file per name', () => {
    const holding = [...BLOCKS, ...WORKFLOW_NODES].filter((b) => holdsOneFile(b.id)).map((b) => b.id);
    expect(holding.sort()).toEqual(['ava-rueckimport', 'liste', 'pdf-kommentare']);
    // An own block cannot claim it: the answer comes from the shipped definition only.
    const own: BlockDefinition = { id: 'eigen:daemmung@1', name: 'Dämmung prüfen', description: 'Ein eigener Baustein', status: 'ready', inputs: ['list'], outputs: ['findings'] };
    setExtraCatalogue({ find: (id) => (id === own.id ? own : undefined), alle: () => [own] });
    try {
      expect(holdsOneFile(own.id)).toBe(false);
    } finally {
      setExtraCatalogue(null);
    }
    expect([holdsOneFile('constructor'), holdsOneFile('gibt-es-nicht')]).toEqual([false, false]);
  });
});
