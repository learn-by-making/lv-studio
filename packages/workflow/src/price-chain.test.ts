import { describe, expect, it } from 'vitest';
import { connectionProblem, type Workflow } from './workflow.js';

// 0058 Nr. 3 (Preisspiegel gibt Preise) und 4d (In Preisdatenbank übernehmen) kamen auf zwei
// Zweigen; hier, dass sie zusammenpassen.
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
