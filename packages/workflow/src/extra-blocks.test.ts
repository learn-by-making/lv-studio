import { afterEach, describe, expect, it } from 'vitest';
import { type BlockDefinition, blockById } from './catalogue.js';
import { runWorkflow } from './run.js';
import { connectionProblem, type Workflow } from './workflow.js';
import { extraBlocks, setExtraCatalogue } from './extra-blocks.js';

const OWN: BlockDefinition = {
  id: 'eigen:test.liste@1.0.0',
  name: 'Eigene Liste',
  description: 'Test',
  status: 'ready',
  inputs: ['list'],
  outputs: ['positions'],
};

afterEach(() => setExtraCatalogue(null));

describe('Zusatzkatalog (eigene Bausteine, 0043)', () => {
  it('blockById findet registrierte Blöcke; ausgelieferte Ids gewinnen immer', () => {
    expect(blockById(OWN.id)).toBeUndefined();
    setExtraCatalogue({
      find: (id) => (id === OWN.id ? OWN : id === 'lv' ? { ...OWN, id: 'lv' } : undefined),
      alle: () => [OWN],
    });
    expect(blockById(OWN.id)?.name).toBe('Eigene Liste');
    expect(blockById('lv')?.name).not.toBe('Eigene Liste');
    expect(extraBlocks()).toEqual([OWN]);
  });

  it('connectionProblem und runWorkflow gelten unverändert', async () => {
    setExtraCatalogue({
      find: (id) => (id === OWN.id ? OWN : undefined),
      alle: () => [OWN],
    });
    const wf: Workflow = {
      id: 'w',
      name: 'w',
      blocks: [
        { id: 'e', definition: OWN.id, config: {} },
        { id: 'lv', definition: 'lv', config: {} },
        { id: 'r', definition: 'liste', config: {} },
      ],
      connections: [{ from: 'e', to: 'lv', fromPort: 'positions', toPort: 'positions' }],
    };
    expect(connectionProblem(wf, 'e', 'lv')).toBe('Diese Verbindung besteht bereits.');
    // A Liste fits the own block's input; the LV does not, and the reason says why.
    expect(connectionProblem(wf, 'r', 'e')).toBeNull();
    expect(connectionProblem(wf, 'lv', 'e')).toContain('liefert LV');
    const report = await runWorkflow(wf, {
      [OWN.id]: () => ({ positions: [{ titles: [], proposals: [], warnings: [] }] }),
    });
    expect(report.ran).toContain('e');
  });
});
