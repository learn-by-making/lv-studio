// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { newSchedule, type Schedule } from '@lv-studio/termine';
import { runWorkflow, readConnections, type Workflow } from '@lv-studio/workflow';
import { beforeEach, describe, expect, it } from 'vitest';
import { listeFromTable } from '@lv-studio/wandler';
import { blockInsert } from '../kette.js';
import { onWire } from '../liste-read.js';
import { sourceToTable } from '../runner-helpers.js';
import { buildRunners, type RunnerContext } from '../runners.js';
import { type ModuleFile, moduleResultsOf } from '../module-results.js';
import { useStack } from '../stack-store.js';
import { useStore } from '../store.js';
import { constructionTimeFor, facadesFromTable, lvDatesFrom, overarchingPer } from './overarching.js';

const bytes = (path: string) =>
  new Uint8Array(
    readFileSync(fileURLToPath(new NodeURL(`../../../../beispiele/${path}`, import.meta.url))),
  );
const WEIDEN_BZ = 'grundschule-weidengrund/03_Bauzeitenplan_Weidengrund_Stand-2026-10-01.xlsx';
const KRAN_IFC = 'kulturspeicher-kranhafen/01_Kranhafen_Modell_Stand-2026-10-05.ifc';

function chain(
  defs: string[],
  wires: [string, string][] = [],
  config: Record<string, Record<string, unknown>> = {},
): Workflow {
  const blocks = defs.map((d) => ({ id: d, definition: d, config: config[d] ?? {} }));
  // Every kind both blocks share, as a connection without ports always carried.
  const connections = readConnections(blocks, wires.map(([from, to]) => ({ from, to })));
  return { id: 'w', name: 't', blocks, connections };
}

function context(
  files: Record<string, ModuleFile[]>,
  extra: Partial<RunnerContext> = {},
): RunnerContext {
  return {
    existing: [],
    fileList: (id: string) => files[id] ?? [],
    trade: 'Maler',
    ...extra,
  } as unknown as RunnerContext;
}

async function run(wf: Workflow, ctx: RunnerContext) {
  const report = await runWorkflow(wf, buildRunners(ctx));
  return { report, e: moduleResultsOf(report.outputs, report.ran) };
}

const s = () => useStore.getState();

beforeEach(() => {
  useStack.getState().newProject('2d', 'Test', [
    { name: 'Rohbau', lotNr: '01' },
    { name: 'Maler', lotNr: '09' },
  ]);
});

describe('Übergeordnete Positionen', () => {
  it('Baustelleneinrichtung: title 00, missing values stay missing, merged by the lv block', async () => {
    const { report, e } = await run(
      chain(['baustelleneinrichtung', 'lv'], [['baustelleneinrichtung', 'lv']]),
      context({}),
    );
    expect(report.skipped).toEqual([]);
    const be = e.uebergeordnet[0];
    expect(be?.block).toBe('baustelleneinrichtung');
    expect(be?.bauzeit).toBeNull();
    expect(be?.bauzeitText).toMatch(/kein Terminplan/);
    expect(be?.proposals.every((p) => p.titleKey === '00')).toBe(true);
    expect(be?.proposals.find((p) => p.key.endsWith(':be:vorhalten'))?.mengeFehlt).toBe(true);
    expect(be?.proposals[0]?.positionNumber).toBe('0010');
  });

  it('takes the Bauzeit from the project Terminplan for the Spur’s Gewerk; the planner’s beats it', () => {
    const stack = useStack.getState().stack!;
    const plan = newSchedule({
      projektName: 'T',
      vorgaenge: [
        {
          id: 'a',
          gewerk: 'maler',
          gewerkName: 'Maler',
          beginn: '2027-03-01',
          ende: '2027-03-31',
          kostenschaetzung: null,
        },
      ],
    });
    const merged = { ...stack, tools: { dates: plan } };
    const r = constructionTimeFor('Maler', merged);
    expect(r.bauzeit?.kalendertage).toBe(31);
    expect(r.bauzeit?.monate).toBe(1);
    expect(constructionTimeFor('Rohbau', merged).bauzeit).toBeNull();
    const p = constructionTimeFor('Maler', merged, { beginn: '01.03.2027', ende: '14.03.2027' });
    expect(p.bauzeit?.kalendertage).toBe(14);
    expect(p.bauzeit?.formel).toContain('vom Planer');
  });

  it('Gerüst from a list, Stundenlohn with its own number range, one LV without clashing OZ', async () => {
    const table = {
      header: ['Fassade', 'Länge [m]', 'Höhe [m]'],
      rows: [
        ['Nord', '20,5', '12'],
        ['Süd', '', '12'],
      ],
    };
    const f = facadesFromTable(table);
    expect('fehler' in f).toBe(false);
    // KA2: a list on the wire is a Liste.
    const lists = onWire(listeFromTable(sourceToTable(table, 'Fassaden'), 'andere'), 'Fassaden');
    const ctx = context({});
    const runners = buildRunners(ctx);
    const wf = chain(
      ['geruest', 'stundenlohn', 'lv'],
      [
        ['geruest', 'lv'],
        ['stundenlohn', 'lv'],
      ],
    );
    // A list on the wire: run the Gerüst runner with it directly.
    const out = await runners.geruest?.({ instance: wf.blocks[0]!, inputs: { list: [lists] } });
    const g = (out?.positions?.[0] ?? {}) as {
      proposals: { positionNumber: string; mengeFehlt?: boolean }[];
      geruest?: { quelle: string };
    };
    expect(g.geruest?.quelle).toBe('Liste am Eingang');
    expect(g.proposals[0]?.positionNumber).toBe('0510');
    const { e } = await run(wf, ctx);
    const sl = e.uebergeordnet.find((p) => p.block === 'stundenlohn');
    expect(sl?.proposals[0]?.positionNumber).toBe('0710');
    expect(sl?.proposals.some((p) => p.mengeFehlt)).toBe(true);
    expect(overarchingPer(e).planung).toBe(sl?.proposals.filter((p) => !p.mengeFehlt).length);
  });

  it('Gerüst from the held Kranhafen IFC: outer walls only, what lacks quantities is named', async () => {
    const ifc: ModuleFile = { name: '01.ifc', inhalt: bytes(KRAN_IFC) };
    const { report, e } = await run(chain(['geruest']), context({ geruest: [ifc] }));
    expect(report.skipped).toEqual([]);
    const g = e.uebergeordnet[0]?.geruest;
    expect(g?.ifc?.extern).toBeGreaterThan(0);
    // Factors ship empty: never applied.
    expect(g?.nichtAngewendet.length).toBeGreaterThan(0);
    if ((g?.ifc?.ohneMengen.length ?? 0) > 0) expect(g?.gesamtflaeche ?? null).toBeNull();
  });

  it('asks for a Gewerk rather than guessing one', async () => {
    const { report } = await run(chain(['stundenlohn']), context({}, { trade: null }));
    expect(report.skipped[0]?.reason).toMatch(/Kein Gewerk/);
  });
});

describe('Kostengruppen DIN 276', () => {
  it('uses the planner’s keywords, reports positions without KG, writes nothing', async () => {
    s().newProject();
    s().costGroupKeywordsSet([{ stichwort: 'Gerüst', kg: '391' }]);
    const existing = [
      {
        key: 'a',
        oz: '00.0010',
        title: '00',
        unit: 'm²',
        source: { shortText: 'Gerüst als Fassadengerüst', longText: '', quantity: 10 },
        unitPrice: null,
        contributions: [],
        skipped: [],
        formula: '',
        overrides: {},
        unlocked: {},
        conflicts: {},
        changes: {},
        flags: {},
      },
      {
        key: 'b',
        oz: '00.0020',
        title: '00',
        unit: 'psch',
        source: { shortText: 'Bauzaun', longText: '', quantity: 1 },
        unitPrice: null,
        contributions: [],
        skipped: [],
        formula: '',
        overrides: {},
        unlocked: {},
        conflicts: {},
        changes: {},
        flags: {},
      },
    ];
    const { report, e } = await run(
      chain(['kostengruppen-din276']),
      context({}, {
        existing,
        existingTitles: [{ key: '00', name: 'Übergeordnet' }],
        state: () => s(),
      } as never),
    );
    expect(report.skipped).toEqual([]);
    const k = e.kostengruppen[0];
    expect(k?.ergebnis.spalte.find((z) => z.positionKey === 'a')?.kg).toBe('391');
    expect(k?.ergebnis.ohneKg.map((p) => p.position.key)).toEqual(['b']);
    expect(existing[0]?.title).toBe('00');
  });
});

describe('Vergabeterminplan', () => {
  it('reads the Bauzeitenplan into Lose of the project’s Gewerke; into the project only on demand', async () => {
    s().newProject();
    const id = blockInsert(s().workflow, 'vergabeterminplan');
    useStore.setState({ workflow: id.workflow });
    await s().blockFileLoad(
      'vergabeterminplan',
      { name: '03.xlsx', inhalt: bytes(WEIDEN_BZ) },
      { instanceId: id.instanceId },
    );
    s().setBlockConfig(id.instanceId, { heute: '2026-10-21' });
    await s().generateLv();
    const p = s().moduleResults.vergabeterminplaene[0];
    expect(p?.plan.vorgaenge).toHaveLength(15);
    expect(p?.plan.vorgaenge.find((v) => v.gewerkName === 'Rohbau')?.gewerk).toBe('rohbau');
    expect(p?.ohneVorgang).toEqual([]);
    expect(p?.ohneGewerk.length).toBe(13);
    expect(p?.gelesen.spaltenWahl).toContain('Gewerk ← Spalte „Gewerk“ (genaue Überschrift)');
    expect(useStack.getState().stack?.tools.dates).toBeUndefined();
    const r = s().scheduleAdopt();
    expect(r.ok).toBe(true);
    const plan = useStack.getState().stack?.tools.dates as Schedule;
    expect(plan.lose).toHaveLength(15);
    expect(useStack.getState().stack?.log.at(-1)?.what).toMatch(/Vergabeterminplan aus 03.xlsx/);
    // The same plan again is not news.
    expect(s().scheduleAdopt()).toMatchObject({
      ok: true,
      text: expect.stringMatching(/unverändert/),
    });
    // LV deadlines per Gewerk, for the Fahrplan.
    const t = lvDatesFrom(useStack.getState().stack, 'Rohbau', '2026-10-21');
    expect(t?.lose.length).toBe(1);
    expect(t?.text).toMatch(/LV fertig bis \d\d\.\d\d\.\d{4}|nicht berechnet/);
    expect(s().lvDatesForTrade('Maler', '2026-10-21')?.gewerkName).toBe('Maler');
    expect(lvDatesFrom(useStack.getState().stack, 'Unbekannt', '2026-10-21')).toBeNull();
  });

  it('says so when there is nothing to take', () => {
    s().newProject();
    expect(s().scheduleAdopt()).toMatchObject({ ok: false });
  });
});

describe('Arbeitsstand', () => {
  it('keeps the KG table and keywords per Spur', async () => {
    const { workStateFrom, workStateFields } = await import('../work-state');
    s().newProject();
    s().costGroupTableSet([{ ifcKlasse: 'IfcWall', kg: '341' }]);
    const a = workStateFrom(s());
    s().newProject();
    expect(s().costGroupIfcTable).toEqual([]);
    const p = {
      ...(s().project as NonNullable<ReturnType<typeof s>['project']>),
      workState: a as Record<string, unknown>,
    };
    const fields = workStateFields(p, {
      checkRules: s().checkRules,
      lvOptions: s().lvOptions,
    });
    expect(fields.costGroupIfcTable).toEqual([{ ifcKlasse: 'IfcWall', kg: '341' }]);
  });
});
