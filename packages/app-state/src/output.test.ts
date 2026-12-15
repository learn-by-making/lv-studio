// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { emptyPriceDatabase, priceDatabaseText } from '@lv-studio/preisdatenbank';
import { connect, connectionProblem, runWorkflow, type Workflow } from '@lv-studio/workflow';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { lvOutputs, OUTPUT_BLOCKS, type OutputPrepared, outputFromRun, outputsFromRun } from './output.js';
import { lvFormatFile } from './procedures/write-output.js';
import {
  type FiledFile,
  type BlockFile,
  buildRunners,
  type ReadLv,
  type ModelReadPayload,
  type PricesReadPayload,
  type RunnerContext,
} from './runners.js';
import { useStack } from './stack-store.js';
import { stationsFile, useStore } from './store.js';

/** Every file the app hands to the browser, instead of a download. */
const loaded: { name: string; inhalt: string | Uint8Array; mime: string }[] = [];
vi.mock('./download.js', () => ({
  download: (name: string, content: string, mime: string) => loaded.push({ name, inhalt: content, mime }),
  downloadBytes: (name: string, content: string | Uint8Array, mime: string) =>
    loaded.push({ name, inhalt: content, mime }),
}));

const example = (path: string) => resolve(__dirname, '../../../beispiele', path);
const X83 = readFileSync(example('feuerwache-nordtor/01_LV_Trockenbau_Nordtor.X83'));
const X84 = readFileSync(
  example('feuerwache-nordtor/02_Angebot_Hanseklar_Trockenbau_Nordtor.X84'),
);
const IFC = readFileSync(example('Modell_Sonnenhof_Ausschnitt.ifc'), 'utf8');
const PLAN = JSON.stringify({
  format: 'bauablauf-plan/1',
  start: '2027-03-01',
  ende: '2027-09-30',
  statusdatum: '2027-05-19',
  vorgaenge: [
    { gewerk: 'Trockenbau', name: 'Trockenbau EG', start: '2027-05-03', ende: '2027-05-21' },
    { gewerk: 'Maler', name: 'Maler EG', start: '2027-06-14', ende: '2027-06-30' },
  ],
});

function wf(
  blocks: [string, string, Record<string, unknown>?][],
  wire: [string, string][] = [],
): Workflow {
  let w: Workflow = {
    id: 'w',
    name: 'w',
    blocks: blocks.map(([id, definition, config]) => ({ id, definition, config: config ?? {} })),
    connections: [],
  };
  for (const [from, after] of wire) w = connect(w, from, after);
  return w;
}

function context(
  kept: Record<string, BlockFile[]>,
  filed: FiledFile[] = [],
): RunnerContext {
  const part: Partial<RunnerContext> = {
    existing: [],
    lvName: 'Nordtor',
    files: (id) => kept[id]?.at(-1),
    fileList: (id) => kept[id] ?? [],
    ablegen: (_, d) => {
      filed.push(d);
    },
    now: () => '2026-11-05T10:00:00.000Z',
  };
  return part as RunnerContext;
}

const prepared = (report: Awaited<ReturnType<typeof runWorkflow>>, id: string) =>
  outputFromRun(report.outputs.get(id)?.list, id) as OutputPrepared;

describe('Ausgabe-Bausteine: every one runs through runWorkflow and writes nothing', () => {
  it('an LV read by „LV lesen“ reaches „LV ausgeben“: one preparation per ticked format, none writes', async () => {
    // KA2.4: the formats of GAEB, PDF, Tabelle and Austausch schreiben, ticked at one block.
    const formats = ['x83', 'bieter', 'excel-lv', 'csv', 'lvstudio-lv/1'];
    const w = wf(
      [
        ['lesen', 'gaeb-tabelle'],
        ['a', 'lv-ausgeben', { formats }],
      ],
      [['lesen', 'a']],
    );
    expect(w.connections).toEqual([{ from: 'lesen', to: 'a', fromPort: 'lv', toPort: 'lv' }]);
    const filed: FiledFile[] = [];
    loaded.length = 0;
    const report = await runWorkflow(
      w,
      buildRunners(context({ lesen: [{ name: 'LV.X83', inhalt: X83 }] }, filed)),
    );
    expect(report.skipped).toEqual([]);
    expect(report.ran).toContain('a');
    const all = outputsFromRun(report.outputs.get('a')?.list, 'a');
    expect(all.map((p) => p.format)).toEqual(formats);
    for (const p of all) {
      expect(p.outputBlock).toBe('lv-ausgeben');
      expect(p.lv?.positions.length).toBeGreaterThan(0);
      expect(p.lv?.readFrom).toBe('LV.X83');
      expect(p.lock).toBeNull();
      expect(p.report.at(-1)).toContain('erst mit „Schreiben“');
    }
    // Nothing written: no file offered, no download.
    expect(filed).toEqual([]);
    expect(loaded).toEqual([]);
  });

  it('„LV ausgeben“ takes an LV only: a Liste does not connect; nothing ticked is said', async () => {
    const w = wf([
      ['l', 'liste'],
      ['a', 'lv-ausgeben', { formats: [] }],
    ]);
    expect(connectionProblem(w, 'l', 'a')).not.toBeNull();
    expect(connect(w, 'l', 'a').connections).toEqual([]);
    const report = await runWorkflow(
      wf([
        ['lesen', 'gaeb-tabelle'],
        ['a', 'lv-ausgeben', { formats: [] }],
      ], [['lesen', 'a']]),
      buildRunners(context({ lesen: [{ name: 'LV.X83', inhalt: X83 }] })),
    );
    expect(report.skipped.find((x) => x.id === 'a')?.reason).toContain('Kein Format angehakt');
  });

  it('a planned format is said, never written; an unknown one too', async () => {
    const w = wf(
      [
        ['lesen', 'gaeb-tabelle'],
        ['g', 'lv-ausgeben', { formats: ['x84', 'x99'] }],
        ['b', 'bericht-schreiben', { format: 'bcf' }],
        ['q', 'lv-qualitaet'],
      ],
      [
        ['lesen', 'g'],
        ['lesen', 'q'],
        ['q', 'b'],
      ],
    );
    const report = await runWorkflow(
      w,
      buildRunners(context({ lesen: [{ name: 'LV.X83', inhalt: X83 }] })),
    );
    const [x84, x99] = outputsFromRun(report.outputs.get('g')?.list, 'g');
    expect(x84?.lock).toContain('X84 schreibt der Bieter');
    expect(x99?.lock).toContain('Format „x99“ gibt es hier nicht');
    expect(prepared(report, 'b').lock).toContain('BIM-Prüfung');
  });

  it('„Bericht schreiben“ turns the findings of a check into rows', async () => {
    const w = wf(
      [
        ['lesen', 'gaeb-tabelle'],
        ['q', 'lv-qualitaet'],
        ['b', 'bericht-schreiben'],
      ],
      [
        ['lesen', 'q'],
        ['q', 'b'],
      ],
    );
    expect(w.connections).toContainEqual({
      from: 'q',
      to: 'b',
      fromPort: 'findings',
      toPort: 'findings',
    });
    const report = await runWorkflow(
      w,
      buildRunners(context({ lesen: [{ name: 'LV.X83', inhalt: X83 }] })),
    );
    expect(report.ran).toContain('b');
    const p = prepared(report, 'b');
    expect(p.findings?.spalten.map((s) => s.label)).toEqual([
      'Prüfung',
      'Schwere',
      'OZ',
      'Befund',
      'Hinweis',
      'Belege',
    ]);
    expect(p.findings?.zeilen.every((z) => z.pruefung === 'Qualitätsprüfung (LV)')).toBe(true);
  });

  it('every Ausgabe-Baustein is in the catalogue as an Ausgabe', async () => {
    const { classificationOf, blockById, isBuilt } = await import('@lv-studio/workflow');
    for (const id of OUTPUT_BLOCKS) {
      expect(classificationOf(id)?.role, id).toBe('ausgabe');
      expect(blockById(id)?.outputs, id).toEqual([]);
      const def = blockById(id);
      expect(def && isBuilt(def), id).toBe(true);
    }
  });
});

describe('Eingabe-Bausteine: each through runWorkflow, with the reader the app has', () => {
  it('„LV lesen“ reads an X84 as an LV, marked as a draft; lvstudio-lv/1 is refused with the reason', async () => {
    const report = await runWorkflow(
      wf([['lesen', 'gaeb-tabelle']]),
      buildRunners(context({ lesen: [{ name: 'Angebot.X84', inhalt: X84 }] })),
    );
    const lv = report.outputs.get('lesen')?.lv?.[0] as ReadLv;
    expect(lv.kind).toBe('gaeb-lv');
    expect(lv.positions.length).toBeGreaterThan(0);
    expect(lv.bericht.join(' ')).toContain('Ergebnis prüfen');
    const json = await runWorkflow(
      wf([['lesen', 'gaeb-tabelle']]),
      buildRunners(
        context({ lesen: [{ name: 'lv.json', inhalt: '{"format":"lvstudio-lv/1","lvs":[]}' }] }),
      ),
    );
    expect(json.skipped[0]?.reason).toContain('lvstudio-lv/1');
  });

  it('„Preise lesen“ reads an offer (X84) and a price database; a missing price stays empty', async () => {
    const bid = await runWorkflow(
      wf([['p', 'preise-lesen', { bieter: 'Hanseklar' }]]),
      buildRunners(context({ p: [{ name: 'Angebot.X84', inhalt: X84 }] })),
    );
    expect(bid.skipped).toEqual([]);
    const a = bid.outputs.get('p')?.prices?.[0] as PricesReadPayload;
    expect(a.art).toBe('angebot');
    expect(a.preise.length).toBeGreaterThan(0);
    expect(a.preise.every((x) => x.bieter === 'Hanseklar')).toBe(true);
    expect(a.preise.some((x) => x.ep === 0 && x.kurztext === '')).toBe(false);

    const db = emptyPriceDatabase();
    const file = priceDatabaseText({
      ...db,
      quellen: [
        {
          id: 'q1',
          art: 'x84',
          datei: 'A.X84',
          projekt: 'P',
          gewerk: null,
          preisstand: '2026-01',
          aufgenommen: '2026-01-02T00:00:00Z',
          bieter: ['B'],
          bericht: [],
        },
      ],
      eintraege: [
        {
          id: 'e1',
          quelle: 'q1',
          bieter: 'B',
          oz: '01.0010',
          kurztext: 'Wand',
          langtext: null,
          einheit: 'm2',
          menge: null,
          ep: 12.5,
        },
      ],
    } as typeof db);
    const fromDb = await runWorkflow(
      wf([['p', 'preise-lesen']]),
      buildRunners(context({ p: [{ name: 'preise.json', inhalt: file }] })),
    );
    const d = fromDb.outputs.get('p')?.prices?.[0] as PricesReadPayload;
    expect(d.art).toBe('preisdatenbank');
    expect(d.preise).toEqual([
      { oz: '01.0010', kurztext: 'Wand', einheit: 'm2', ep: 12.5, bieter: 'B' },
    ]);
  });

  it('„Modell lesen“ hands its IFC on the model wire, into a block that reads a model', async () => {
    const w = wf(
      [
        ['m', 'modell-lesen'],
        ['t', 'modell-liste'],
      ],
      [['m', 't']],
    );
    expect(w.connections).toEqual([{ from: 'm', to: 't', fromPort: 'model', toPort: 'model' }]);
    const report = await runWorkflow(
      w,
      buildRunners(context({ m: [{ name: 'Sonnenhof.ifc', inhalt: IFC }] })),
    );
    expect(report.ran).toContain('m');
    const readPayload = report.outputs.get('m')?.list?.[0] as ModelReadPayload;
    expect(readPayload.datei).toBe('Sonnenhof.ifc');
    expect(readPayload.objekte).toBeGreaterThan(0);
    expect(report.outputs.get('m')?.model?.length).toBe(1);
    // „Modell → Liste“ reads the wired model, not a loaded one (there is none here).
    expect(report.ran).toContain('t');
  });

  it('„Termine lesen“ reads a Bauablauf plan and hands it to the Vergabeterminplan on the termine wire', async () => {
    const w = wf(
      [
        ['t', 'termine-lesen'],
        ['v', 'vergabeterminplan'],
      ],
      [['t', 'v']],
    );
    expect(w.connections).toEqual([{ from: 't', to: 'v', fromPort: 'termine', toPort: 'termine' }]);
    const report = await runWorkflow(
      w,
      buildRunners(context({ t: [{ name: 'plan.json', inhalt: PLAN }] })),
    );
    expect(report.skipped).toEqual([]);
    const read = report.outputs.get('t')?.list?.[0] as {
      format: string;
      vorgaenge: number;
      statusdatum: string;
    };
    expect(read).toMatchObject({
      format: 'bauablauf-plan/1',
      vorgaenge: 2,
      statusdatum: '2027-05-19',
    });
    // The Vergabeterminplan holds no file of its own: it read the one on the wire.
    expect(report.ran).toContain('v');
  });
});

describe('„Schreiben“: only on a click, with the Export-Station’s exporter', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-05T09:30:00.000Z'));
    useStack.setState({
      stack: null,
      activeTrack: null,
      loaded: null,
      message: null,
      ifcPerTrack: {},
    });
    useStore.getState().newProject();
    loaded.length = 0;
  });
  afterEach(() => vi.useRealTimers());

  const s = () => useStore.getState();

  async function withOutputs(outputs: [string, string, Record<string, unknown>][]) {
    await s().startDemo();
    const lv = s().workflow.blocks.find((b) => b.definition === 'lv')?.id as string;
    let w = s().workflow;
    w = {
      ...w,
      blocks: [
        ...w.blocks,
        ...outputs.map(([id, definition, config]) => ({ id, definition, config })),
      ],
    };
    for (const [id] of outputs) w = connect(w, lv, id);
    useStore.setState({ workflow: w });
    await s().generateLv();
  }

  async function station(patch: Parameters<ReturnType<typeof s>['setExport']>[0]) {
    s().openExport();
    s().setExport(patch);
    loaded.length = 0;
    await s().runExport();
    return loaded.splice(0);
  }

  it('a run writes nothing; GAEB, PDF and CSV give the station’s bytes', async () => {
    await withOutputs([['a', 'lv-ausgeben', { formats: ['x83', 'bepreist', 'csv'] }]]);
    const before = s().project?.outputs.length ?? 0;
    // The run prepared all three and wrote none.
    expect(loaded).toEqual([]);
    expect(s().project?.outputs.length).toBe(before);
    expect(outputsFromRun(s().runReport?.outputs.get('a')?.list, 'a')).toHaveLength(3);

    const pairs: [string, Parameters<ReturnType<typeof s>['setExport']>[0]][] = [
      ['x83', { format: 'x83' }],
      ['bepreist', { format: 'pdf', pdfPrices: true }],
      ['csv', { format: 'csv' }],
    ];
    for (const [format, patch] of pairs) {
      loaded.length = 0;
      const r = await s().outputWrite('a', { format });
      expect(r.ok, JSON.stringify(r)).toBe(true);
      const block = loaded.splice(0);
      const fromStation = await station(patch);
      expect(block).toHaveLength(1);
      expect(fromStation).toHaveLength(1);
      expect(block[0]?.name).toBe(fromStation[0]?.name);
      expect(block[0]?.inhalt).toEqual(fromStation[0]?.inhalt);
    }
    // Each click is one output with its checksum and one log line.
    expect(s().project?.outputs.length).toBe(before + 6);
    expect(s().project?.log.some((e) => e.text.includes('Baustein „LV ausgeben“'))).toBe(true);
  });

  it('Excel with the page’s exporter, lvstudio-lv/1 with the command line’s; a planned format refuses', async () => {
    await withOutputs([['a', 'lv-ausgeben', { formats: ['excel-lv', 'lvstudio-lv/1', 'da11'] }]]);
    expect(loaded).toEqual([]);
    // Without a format the first ticked one, in the order of the formats: here the planned DA11.
    expect(await s().outputWrite('a')).toEqual({ ok: false, reason: expect.stringContaining('DA11') });
    const x = await s().outputWrite('a', { format: 'excel-lv' });
    expect(x.ok).toBe(true);
    const excel = loaded.splice(0);
    expect(excel[0]?.inhalt).toEqual(s().exportExcelLv({ prices: false, longText: true })?.bytes);

    const a = await s().outputWrite('a', { format: 'lvstudio-lv/1' });
    expect(a.ok).toBe(true);
    const json = JSON.parse(loaded.splice(0)[0]?.inhalt as string) as {
      format: string;
      lvs: { positionen: unknown[] }[];
    };
    expect(json.format).toBe('lvstudio-lv/1');
    expect(json.lvs[0]?.positionen.length).toBeGreaterThan(0);

    // A format that is not ticked is not written.
    expect(await s().outputWrite('a', { format: 'word-lv' })).toEqual({ ok: false, reason: expect.stringContaining('nicht angehakt') });
    expect(loaded).toEqual([]);
  });

  it('before a run there is nothing to write, and it says so', async () => {
    await s().startDemo();
    const w = s().workflow;
    useStore.setState({
      workflow: {
        ...w,
        blocks: [...w.blocks, { id: 'p', definition: 'lv-ausgeben', config: { formats: ['bieter'] } }],
      },
      runReport: null,
    });
    const r = await s().outputWrite('p');
    expect(r).toEqual({ ok: false, reason: expect.stringContaining('noch nicht gelaufen') });
    expect(loaded).toEqual([]);
  });
});

describe('„LV ausgeben“ with positions on different levels (NE1b.3)', () => {
  const position = (oz: string, title: string) => ({
    key: oz,
    oz,
    title,
    unit: 'm²',
    source: { shortText: `Belag ${oz}`, longText: '', quantity: 4 },
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: '',
    overrides: {},
    unlocked: {},
    conflicts: {},
    changes: {},
    flags: {},
  });
  const lv = {
    name: 'LV (fiktiv)',
    titles: [
      { key: '1', name: 'Haus' },
      { key: '1.01', name: 'Boden' },
      { key: '1.01.01', name: 'EG' },
      { key: '1.02', name: 'Wand' },
    ],
    positions: [position('1.01.01.0010', '1.01.01'), position('1.02.0010', '1.02')],
  };
  const sentence =
    'Die Gliederung ist nicht überall gleich tief: Positionen stehen in Gliederungspunkten der Ebene 3, in Gliederungspunkt 1.02 Wand aber schon auf Ebene 2. Die Gliederungstiefe sollte überall gleich sein.';

  it('the report of every ticked format says it in one sentence; an even LV says nothing', () => {
    const prepared = lvOutputs({ id: 'out', config: { formats: ['x83', 'bieter'] } }, lv);
    expect(prepared).toHaveLength(2);
    for (const p of prepared) expect(p.report).toContain(sentence);
    const even = { ...lv, titles: lv.titles.filter((t) => t.key !== '1.01.01'), positions: [position('1.01.0010', '1.01'), position('1.02.0010', '1.02')] };
    for (const p of lvOutputs({ id: 'out', config: { formats: ['x83'] } }, even)) {
      expect(p.report.some((r) => r.includes('nicht überall gleich tief'))).toBe(false);
    }
  });

  it('every file is still written: X83 and the PDF, the X83 with the sentence as its note', () => {
    const env = { project: { info: {}, name: 'Projekt (fiktiv)' }, exchange: null, stamp: new Date('2026-12-10T10:00:00Z'), sumRule: { bedarfMitGp: false, zulage: true }, mask: { headings: [1, 2, 2], position: 4, step: 10 }, allowMissingQuantity: false };
    const writers = { stationsFile, exportWordLv: () => null, exportExcelLv: () => null } as never;
    const x83 = lvFormatFile('x83', lv, env, writers, 'LV ausgeben');
    expect(x83.ok).toBe(true);
    if (x83.ok) {
      expect(x83.file.note).toContain(sentence);
      expect(String(x83.file.content).match(/<Item /g)).toHaveLength(2);
    }
    expect(lvFormatFile('bieter', lv, env, writers, 'LV ausgeben').ok).toBe(true);
  });
});
