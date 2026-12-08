import { describe, expect, it } from 'vitest';
import { connectionProblem, type Workflow } from './workflow.js';

// Der Preisspiegel gibt Preise, „In Preisdatenbank übernehmen“ nimmt sie: hier, dass beide
// zusammenpassen.
describe('Preisspiegel → In Preisdatenbank übernehmen', () => {
  it('verbindet über Preise (PRS)', () => {
    const wf: Workflow = {
      id: 'w',
      name: 'Vergabe',
      blocks: [
        { id: 'a', definition: 'preisspiegel', config: {} },
        { id: 'b', definition: 'preisdatenbank-uebernehmen', config: {} },
      ],
      connections: [],
    } as unknown as Workflow;
    expect(connectionProblem(wf, 'a', 'b', 'prices')).toBeNull();
  });
});
