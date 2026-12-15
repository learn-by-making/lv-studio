import { readFileSync } from 'node:fs';
import { parseSpf } from '@lv-studio/bim';
import { addBlock, blockById, connect, connectionProblem, inputKinds, runWorkflow, type Workflow } from '@lv-studio/workflow';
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
    for (const id of ['gaeb-tabelle', 'lv-vergleich', 'preisspiegel', 'ava-rueckimport', 'grundlagenregister', 'mengen-aus-pdf', 'plan-ansicht-pdf', 'pdf-kommentare']) {
      wf = addBlock(wf, id).workflow;
    }
    // KA3: a GAEB file is an LV on the wire, carrying its file.
    expect(connectionProblem(wf, 'gaeb-tabelle', 'lv-vergleich', 'lv')).toBeNull();
    expect(connectionProblem(wf, 'gaeb-tabelle', 'preisspiegel', 'lv')).toBeNull();
    expect(connectionProblem(wf, 'gaeb-tabelle', 'ava-rueckimport', 'lv')).toBeNull();
    for (const id of ['mengen-aus-pdf', 'plan-ansicht-pdf', 'pdf-kommentare']) {
      expect(connectionProblem(wf, 'grundlagenregister', id, 'pdf')).toBeNull();
    }
    // An LV is no Dokument: wires only between the same kind.
    expect(connectionProblem(wf, 'gaeb-tabelle', 'mengen-aus-pdf', 'lv')).toContain('nimmt LV nicht entgegen');
  });

  it('a GAEB file handed on by „LV lesen“ is read behind it, before what the reader holds', async () => {
    // KA2.4: „GAEB schreiben“ no longer writes a table to a GAEB wire (Tabelle → GAEB is the
    // Wandler's); the GAEB file on the wire comes from a reader that holds one.
    const source: Workflow = {
      id: 'w',
      name: 'w',
      blocks: [
        { id: 'quelle', definition: 'gaeb-tabelle', config: {} },
        { id: 'gaeb-tabelle', definition: 'gaeb-tabelle', config: {} },
      ],
      connections: [],
    };
    const wf = connect(source, 'quelle', 'gaeb-tabelle', 'lv');
    expect(wf.connections.at(-1)).toEqual({ from: 'quelle', to: 'gaeb-tabelle', fromPort: 'lv', toPort: 'lv' });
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
    expect(lv.datei).toBe('Trockenbau.X83');
    expect(filed).toEqual([]);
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
    // KA3: the GAEB file comes on the LV wire, as the LV read from it with its file.
    const atWire = { lv: [{ kind: 'gaeb-lv', datei: 'Bieter B.X84', file: { name: 'Bieter B.X84', inhalt: 'd' } }] };
    expect(filesWithWire(kept, atWire, { budget: 'Budget.X83' }).map((d) => d.name)).toEqual([
      'Budget.xlsx',
      'Budget.X83',
      'Bieter B.X84',
    ]);
    expect(filesWithWire(kept, {}, {})).toEqual(kept);
    // An LV without a file on the wire (made by a block) stands in for no file.
    expect(filesWithWire(kept, { lv: [{ positions: [] }] }, {})).toEqual(kept);
  });

  it('the Grundlagenregister takes Listen and Modelle from the wire besides the Dokumente (KA3.3, NB5.4); connectionProblem decides', () => {
    let wf: Workflow = { id: 'w', name: 'w', blocks: [], connections: [] };
    for (const id of ['liste', 'modell-lesen', 'grundlagenregister', 'flaechengewerke']) wf = addBlock(wf, id).workflow;
    // A Liste and a Modell are taken, as the Dokument was (its port stays) …
    expect(connectionProblem(wf, 'liste', 'grundlagenregister', 'list')).toBeNull();
    expect(connectionProblem(wf, 'modell-lesen', 'grundlagenregister', 'model')).toBeNull();
    expect(inputKinds(blockById('grundlagenregister') as Parameters<typeof inputKinds>[0])).toEqual(['pdf', 'list', 'model']);
    // … other Datenarten are not, with the reason in German.
    expect(connectionProblem(wf, 'flaechengewerke', 'grundlagenregister', 'positions')).toContain('nimmt Positionen nicht entgegen');
  });

  it('the Grundlagenregister names the files of wired Listen and Modelle that are not in the register; a Liste without a file is said, never compared', async () => {
    const runner = buildRunners(context({ fileList: () => [] })).grundlagenregister;
    if (!runner) throw new Error('kein Runner');
    const instance = { id: 'grr', definition: 'grundlagenregister', config: {} };
    const liste = { kind: 'liste', name: 'Raumbuch', listType: 'raeume', zeilen: [], file: { name: 'Raumbuch.xlsx', inhalt: new Uint8Array([1, 2, 3]) } };
    const made = { kind: 'liste', name: 'Gemachte Liste', listType: 'andere', zeilen: [] };
    const model = { name: 'Modell.ifc', model: 'ISO-10303-21; erfunden' };
    const bundle = await runner({ instance, inputs: { list: [liste, made], model: [model, model] } });
    const [payload] = (bundle.pdf ?? []) as { nichtImRegister: string[]; bericht: string[] }[];
    expect(payload?.nichtImRegister).toEqual(['Raumbuch.xlsx', 'Modell.ifc']);
    expect(payload?.bericht.join(' ')).toContain('Ohne Datei, darum nicht mit dem Register verglichen: Gemachte Liste.');
    // Only the PDFs go on the Dokument wire: a Liste or a Modell is no Dokument.
    expect((bundle.pdf ?? []).length).toBe(1);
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
