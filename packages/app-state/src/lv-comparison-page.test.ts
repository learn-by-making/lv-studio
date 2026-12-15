import { readFileSync } from 'node:fs';
import type { Workflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { lvVergleichBehaviour } from './blocks/lv-vergleich.js';
import { readGaebLv } from './gaeb-read.js';
import { lvComparisonCandidatesOf } from './lv-comparison-page.js';
import type { LvComparisonPayload } from './module-results.js';
import type { RunnerContext } from './runners.js';

const read = (name: string) => ({
  name,
  inhalt: readFileSync(
    new URL(`../../../beispiele/atelierhaus-glashuette/${name}`, import.meta.url),
    'utf8',
  ),
});
const LEFT = read('02_Eigenes-Standard-LV_Maler.X81');
const RIGHT = read('03_Fremd-LV_Bodenbelag_Glashuette.X81');

describe('LV-Vergleich with its LVs from IN (NE8.4)', () => {
  it('two GAEB files on the wire are two LVs, compared by themselves, each difference a Befund', async () => {
    const run = lvVergleichBehaviour.runner?.({} as RunnerContext);
    if (!run) throw new Error('no runner');
    const out = await run({
      instance: { id: 'lvv', definition: 'lv-vergleich', config: {} },
      inputs: { lv: [readGaebLv(LEFT), readGaebLv(RIGHT)] },
    });
    const [payload] = (out.findings ?? []) as LvComparisonPayload[];
    expect(payload?.vergleich.left).toBe(LEFT.name);
    expect(payload?.vergleich.right).toBe(RIGHT.name);
    expect(payload?.findings.length).toBeGreaterThan(0);
    expect(payload?.findings.every((f) => f.text !== '' && f.severity === 'hinweis')).toBe(true);
  });

  it('the candidates before any run: the GAEB files IN hands into the lv port, then those the block holds', () => {
    const inside: Workflow = {
      id: 'wf',
      name: 'wf',
      blocks: [
        {
          id: 'eingang',
          definition: 'eingang',
          config: {
            plugs: [
              { kind: 'lv', source: { file: LEFT.name } },
              { kind: 'lv', source: { file: RIGHT.name } },
            ],
          },
        },
        { id: 'lvv', definition: 'lv-vergleich', config: {} },
      ],
      connections: [
        { from: 'eingang', fromPort: 'lv', to: 'lvv', toPort: 'lv', plug: 0 },
        { from: 'eingang', fromPort: 'lv', to: 'lvv', toPort: 'lv', plug: 1 },
      ],
    };
    const workflow: Workflow = {
      id: 'w',
      name: 'w',
      blocks: [{ id: 'wf', definition: 'workflow', config: { workflow: inside } }],
      connections: [],
    };
    const candidates = lvComparisonCandidatesOf(
      { workflow, blockFiles: { lvv: [{ name: 'alt.x83', inhalt: '' }] }, runReport: null },
      'wf/lvv',
    );
    expect(candidates.map((c) => c.key)).toEqual([LEFT.name, RIGHT.name, 'alt.x83']);
  });
});
