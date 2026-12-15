import { type BlockInstance, INPUT_NODE_ID, OUTPUT_NODE_ID, type RunReport, WORKFLOW_NODE_ID, type Workflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { boundaryFilesOf, isBoundary } from './boundary-files.js';
import type { ResultContext } from './result-files.js';

const ctx: ResultContext = {
  pattern: '{baustein}_{art}',
  date: new Date(2026, 11, 13),
  project: { info: {}, name: 'Kiebitzhang' } as unknown as ResultContext['project'],
  projectName: 'Realschule Am Kiebitzhang',
  track: 'Bodenbelag',
  summenRegel: 'positionen' as unknown as ResultContext['summenRegel'],
};

const node = (id: string, label: string, inner: Workflow): BlockInstance => ({ id, definition: WORKFLOW_NODE_ID, label, config: { workflow: inner } });

/** „Planung auswerten“ reads a room list at IN and gives a text at OUT; „Positionen“ takes that text by cable at its IN. */
const ROOT: Workflow = {
  id: 'lv',
  name: 'LV-Erstellung',
  blocks: [
    node('wf-a', 'Planung auswerten', {
      id: 'a',
      name: 'Planung auswerten',
      blocks: [
        { id: 'in-a', definition: INPUT_NODE_ID, config: { plugs: [{ kind: 'list', source: { file: 'Raumliste.csv' } }] } },
        { id: 'notiz', definition: 'notiz', label: 'Notiz', config: {} },
        { id: 'out-a', definition: OUTPUT_NODE_ID, config: { plugs: [{ kind: 'text' }] } },
      ],
      connections: [
        { from: 'in-a', to: 'notiz', fromPort: 'list', toPort: 'list', plug: 0 },
        { from: 'notiz', to: 'out-a', fromPort: 'text', toPort: 'text' },
      ],
    }),
    node('wf-b', 'Positionen', {
      id: 'b',
      name: 'Positionen',
      blocks: [
        { id: 'in-b', definition: INPUT_NODE_ID, config: { plugs: [{ kind: 'text' }, { kind: 'list', source: { file: 'Raumliste.csv' } }] } },
        { id: 'out-b', definition: OUTPUT_NODE_ID, config: { plugs: [] } },
      ],
      connections: [],
    }),
  ],
  connections: [{ from: 'wf-a', to: 'wf-b', fromPort: 'text', toPort: 'text' }],
};

const FILES = { 'in-a': [{ name: 'Raumliste.csv', inhalt: 'Raum;Fläche\nR1;21,5\n' }] };

const REPORT: RunReport = { ran: ['wf-a/notiz'], skipped: [], outputs: new Map([['wf-a/notiz', { text: ['Vorbemerkung'] }]]), cyclic: false };

describe('the files of IN and OUT (NF1)', () => {
  it('IN lists the files its plugs hold by their own names, readable for the preview', () => {
    const files = boundaryFilesOf({ root: ROOT, path: ['wf-a'], id: 'in-a', blockFiles: FILES, report: null, ctx });
    expect(files.map((f) => f.name)).toEqual(['Raumliste.csv']);
    expect(files[0]).toMatchObject({ block: 'wf-a/in-a', port: 'list', kind: 'csv' });
    expect(new TextDecoder().decode(files[0]?.bytes)).toContain('R1;21,5');
  });

  it('OUT lists the result files of what is wired into it; before a run it lists nothing', () => {
    expect(boundaryFilesOf({ root: ROOT, path: ['wf-a'], id: 'out-a', blockFiles: FILES, report: null, ctx })).toEqual([]);
    const files = boundaryFilesOf({ root: ROOT, path: ['wf-a'], id: 'out-a', blockFiles: FILES, report: REPORT, ctx });
    expect(files.map((f) => [f.block, f.port, f.kind])).toEqual([['wf-a/notiz', 'text', 'txt']]);
  });

  it('a plug of IN fed by a cable lists what the Workflow at the other end gives; a file another IN loaded is found in the Ablage', () => {
    const files = boundaryFilesOf({ root: ROOT, path: ['wf-b'], id: 'in-b', blockFiles: FILES, report: REPORT, ctx });
    expect(files.map((f) => f.name)).toHaveLength(2);
    expect(files.find((f) => f.port === 'list')?.name).toBe('Raumliste.csv');
    expect(files.find((f) => f.port === 'text')?.block).toBe('wf-a/notiz');
    // OUT with no wire into it: nothing.
    expect(boundaryFilesOf({ root: ROOT, path: ['wf-b'], id: 'out-b', blockFiles: FILES, report: REPORT, ctx })).toEqual([]);
  });

  it('only IN and OUT have such a list', () => {
    expect(boundaryFilesOf({ root: ROOT, path: ['wf-a'], id: 'notiz', blockFiles: FILES, report: REPORT, ctx })).toEqual([]);
    expect(isBoundary({ definition: INPUT_NODE_ID })).toBe(true);
    expect(isBoundary({ definition: OUTPUT_NODE_ID })).toBe(true);
    expect(isBoundary({ definition: 'notiz' })).toBe(false);
    expect(isBoundary(undefined)).toBe(false);
  });
});
