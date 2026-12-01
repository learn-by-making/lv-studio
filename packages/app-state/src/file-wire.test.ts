import { readFileSync } from 'node:fs';
import { parseSpf } from '@lv-studio/bim';
import { addBlock, connect, connectionProblem, runWorkflow, type Workflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import {
  type FiledFile,
  type BlockFile,
  bimReportsOf,
  buildRunners,
  filesWithWire,
  type ReadLv,
  type RunnerContext,
} from './runners.js';

const example = (path: string) => new URL(`../../../beispiele/${path}`, import.meta.url);
const X83 = readFileSync(example('feuerwache-nordtor/01_LV_Trockenbau_Nordtor.X83'));

function context(extra: Partial<RunnerContext>): RunnerContext {
  return { ...extra } as RunnerContext;
}

describe('PDF and GAEB files on a wire, like the IFC model (0058 4b)', () => {
  it('the blocks that hold such a file hand it on; the blocks that read one take it', () => {
    let wf: Workflow = { id: 'w', name: 'w', blocks: [], connections: [] };
    for (const id of ['tabelle-gaeb', 'gaeb-tabelle', 'lv-vergleich', 'preisspiegel', 'ava-rueckimport', 'grundlagenregister', 'mengen-aus-pdf', 'plan-ansicht-pdf', 'pdf-kommentare']) {
      wf = addBlock(wf, id).workflow;
    }
    expect(connectionProblem(wf, 'tabelle-gaeb', 'gaeb-tabelle', 'gaeb')).toBeNull();
    expect(connectionProblem(wf, 'gaeb-tabelle', 'lv-vergleich', 'gaeb')).toBeNull();
    expect(connectionProblem(wf, 'gaeb-tabelle', 'preisspiegel', 'gaeb')).toBeNull();
    expect(connectionProblem(wf, 'gaeb-tabelle', 'ava-rueckimport', 'gaeb')).toBeNull();
    for (const id of ['mengen-aus-pdf', 'plan-ansicht-pdf', 'pdf-kommentare']) {
      expect(connectionProblem(wf, 'grundlagenregister', id, 'pdf')).toBeNull();
    }
    // A GAEB file is no PDF: wires only between the same kind.
    expect(connectionProblem(wf, 'gaeb-tabelle', 'mengen-aus-pdf', 'gaeb')).toContain('nimmt GAEB nicht entgegen');
  });

  it('a GAEB file written by „Tabelle → GAEB“ is read behind it, before what the reader holds', async () => {
    const source: Workflow = {
      id: 'w',
      name: 'w',
      blocks: [
        { id: 'quelle', definition: 'wandler', config: { nach: 'tabelle' } },
        { id: 'tabelle-gaeb', definition: 'tabelle-gaeb', config: {} },
        { id: 'gaeb-tabelle', definition: 'gaeb-tabelle', config: {} },
      ],
      connections: [{ from: 'quelle', to: 'tabelle-gaeb', fromPort: 'list', toPort: 'list' }],
    };
    const wf = connect(source, 'tabelle-gaeb', 'gaeb-tabelle');
    expect(wf.connections.at(-1)).toEqual({ from: 'tabelle-gaeb', to: 'gaeb-tabelle', fromPort: 'gaeb', toPort: 'gaeb' });
    const filed: FiledFile[] = [];
    const kept: Record<string, BlockFile[]> = {
      quelle: [{ name: 'Trockenbau.X83', inhalt: X83 }],
      // The reader holds a file of its own; the wire comes before it.
      'gaeb-tabelle': [{ name: 'alt.X83', inhalt: '<GAEB/>' }],
    };
    const report = await runWorkflow(
      wf,
      buildRunners(
        context({
          files: (id) => kept[id]?.at(-1),
          fileList: (id) => kept[id] ?? [],
          ablegen: (_, d) => filed.push(d),
          now: () => '2026-11-05T10:00:00.000Z',
        }),
      ),
    );
    expect(report.skipped).toEqual([]);
    const lv = report.outputs.get('gaeb-tabelle')?.lv?.[0] as ReadLv;
    expect(lv.datei).toBe(filed[0]?.name);
    expect(lv.positions.length).toBeGreaterThan(0);
    // Without the wire the reader reads what it holds.
    const without = await runWorkflow(
      { ...wf, connections: [] },
      buildRunners(context({ files: (id) => kept[id]?.at(-1), fileList: (id) => kept[id] ?? [] })),
    );
    expect(without.skipped.find((s) => s.id === 'gaeb-tabelle')?.reason).toContain('alt.X83');
  });

  it('a wire replaces the held files of its kind; other files and one chosen by name stay', () => {
    const kept: BlockFile[] = [
      { name: 'Bieter A.X84', inhalt: 'a' },
      { name: 'Budget.xlsx', inhalt: 'b' },
      { name: 'Budget.X83', inhalt: 'c' },
    ];
    const atWire = { gaeb: [{ name: 'Bieter B.X84', inhalt: 'd' }] };
    expect(filesWithWire(kept, atWire, { budget: 'Budget.X83' }).map((d) => d.name)).toEqual([
      'Budget.xlsx',
      'Budget.X83',
      'Bieter B.X84',
    ]);
    expect(filesWithWire(kept, {}, {})).toEqual(kept);
  });

  it('the Modellvergleich takes two models on its inputs and still asks which is the earlier', async () => {
    const before = { name: '04.ifc', model: parseSpf(readFileSync(example('lindenhof/04_Lindenhof_Stand-2026-10-01.ifc'), 'utf8')) };
    const after = { name: '05.ifc', model: parseSpf(readFileSync(example('lindenhof/05_Lindenhof_Stand-2026-10-14.ifc'), 'utf8')) };
    const runner = buildRunners(context({ ifcModelle: [] })).modellvergleich;
    if (!runner) throw new Error('kein Runner');
    const instance = { id: 'mv', definition: 'modellvergleich', config: { vorher: '04.ifc', nachher: '05.ifc' } };
    const bundle = await runner({ instance, inputs: { model: [before, after, before] } });
    const [report] = bimReportsOf(new Map([['mv', bundle]]), ['mv']);
    expect(report?.block).toBe('modellvergleich');
    expect(report?.bericht.ergebnisse.length).toBeGreaterThan(0);
    expect(() => runner({ instance: { ...instance, config: {} }, inputs: { model: [before, after] } })).toThrow('früher');
  });
});
