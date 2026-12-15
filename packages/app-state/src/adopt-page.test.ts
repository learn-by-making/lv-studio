import { readFileSync } from 'node:fs';
import { runWorkflow, type Workflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import {
  adoptCounts,
  adoptDecisionOf,
  adoptMark,
  adoptTemplatesOf,
  type AdoptSources,
  type AdoptTemplate,
} from './adopt-page.js';
import { buildRunners, type RunnerContext } from './runners.js';

/** The fictional reference LV of Bürohaus Lindenhof (X82). */
const NAME = '09_Referenz-LV_Bodenbelag_Lindenhof.X82';
const TEXT = readFileSync(new URL(`../../../beispiele/lindenhof/${NAME}`, import.meta.url), 'utf8');

function sources(at: 'ablage' | 'baustein' | 'nichts'): AdoptSources {
  const inside: Workflow = {
    id: 'wf',
    name: 'wf',
    blocks: [
      {
        id: 'eingang',
        definition: 'eingang',
        config: {
          plugs: [at === 'ablage' ? { kind: 'lv', source: { file: NAME } } : { kind: 'lv' }],
        },
      },
      { id: 'ueb', definition: 'uebernehmen-bewerten', config: {} },
    ],
    connections: [{ from: 'eingang', fromPort: 'lv', to: 'ueb', toPort: 'lv', plug: 0 }],
  };
  return {
    workflow: {
      id: 'w',
      name: 'w',
      blocks: [{ id: 'wf', definition: 'workflow', config: { workflow: inside } }],
      connections: [],
    },
    blockFiles:
      at === 'ablage'
        ? { eingang: [{ name: NAME, inhalt: TEXT }] }
        : at === 'baustein'
          ? { ueb: [{ name: NAME, inhalt: TEXT }] }
          : {},
    runReport: null,
  };
}

const lvOf = (t: AdoptTemplate | undefined) => {
  if (!t || !('lv' in t)) throw new Error('no template');
  return t.lv;
};

describe('the page of „Übernehmen“', () => {
  it('reads the GAEB file IN hands into its lv port before any run, and the one the block still holds', () => {
    const fromIn = adoptTemplatesOf(sources('ablage'), 'wf/ueb');
    expect(fromIn).toHaveLength(1);
    expect(fromIn[0]?.from).toBe('ablage');
    expect(lvOf(fromIn[0]).positions.length).toBeGreaterThan(5);
    expect(adoptTemplatesOf(sources('baustein'), 'wf/ueb')[0]?.from).toBe('baustein');
    expect(adoptTemplatesOf(sources('nichts'), 'wf/ueb')).toEqual([]);
  });

  it('names a file that is no LV instead of showing nothing', () => {
    const s = sources('baustein');
    const broken = { ...s, blockFiles: { ueb: [{ name: 'kaputt.x83', inhalt: 'kein GAEB' }] } };
    const [t] = adoptTemplatesOf(broken, 'wf/ueb');
    expect(t && 'why' in t ? t.why : '').not.toBe('');
  });

  it('marks, changes and takes back a decision; counts what is open', () => {
    const lv = lvOf(adoptTemplatesOf(sources('ablage'), 'wf/ueb')[0]);
    const [a, b] = lv.positions;
    if (!a || !b) throw new Error('no positions');
    let config: Record<string, unknown> = {};
    config = { ...config, ...adoptMark(config, lv, a.key, 'uebernehmen') };
    config = { ...config, ...adoptMark(config, lv, b.key, 'pruefen') };
    expect(adoptDecisionOf(config, lv.name, a.key)).toBe('uebernehmen');
    expect(adoptCounts(config, [lv])).toMatchObject({
      uebernehmen: 1,
      pruefen: 1,
      verwerfen: 0,
      offen: lv.positions.length - 2,
    });
    config = { ...config, ...adoptMark(config, lv, b.key, null) };
    expect(adoptDecisionOf(config, lv.name, b.key)).toBeNull();
  });

  it('a marked position goes out as a proposal without quantity and price, with its template as source', async () => {
    const lv = lvOf(adoptTemplatesOf(sources('ablage'), 'wf/ueb')[0]);
    const a = lv.positions[0];
    if (!a) throw new Error('no position');
    const config = adoptMark({}, lv, a.key, 'uebernehmen');
    const w: Workflow = {
      id: 'w',
      name: 't',
      blocks: [{ id: 'ueb', definition: 'uebernehmen-bewerten', config }],
      connections: [],
    };
    const report = await runWorkflow(w, buildRunners({} as RunnerContext));
    const [result] = (report.outputs.get('ueb')?.positions ?? []) as {
      proposals: { shortText: string; mengeFehlt: boolean; unitPrice: unknown }[];
    }[];
    expect(result?.proposals).toHaveLength(1);
    expect(result?.proposals[0]).toMatchObject({ mengeFehlt: true, unitPrice: null });
  });
});
