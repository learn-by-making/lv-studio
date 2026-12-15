import { readFileSync } from 'node:fs';
import { elementTable, extractRoomData, mapSpacesToRooms, parseSpf } from '@lv-studio/bim';
import { defaultCheckRules } from '@lv-studio/check';
import { positionFromProposal } from '@lv-studio/core';
import type { Position } from '@lv-studio/lv-model';
import { ALL_PHASES } from '@lv-studio/stapel';
import { BLOCK_PHASES, BLOCKS, isBuilt, runWorkflow, type Workflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import {
  type FiledFile,
  bimReportsOf,
  type BimFindings,
  buildRunners,
  checkResultsOf,
  generatedLvs,
  type ReadLv,
  type ListPayload,
  modelFor,
  ruleSetFromConfig,
  type RunnerContext,
  sourceToTable,
  tableToSource,
  countText,
} from './runners.js';
import { pricedLvOut } from './price-fill.js';
import { listeTable, openingsFromListe } from './liste-read.js';

const example = (path: string) => new URL(`../../../beispiele/${path}`, import.meta.url);
const SONNENHOF = readFileSync(example('Modell_Sonnenhof_Ausschnitt.ifc'), 'utf8');
const LINDENHOF_1 = readFileSync(example('lindenhof/04_Lindenhof_Stand-2026-10-01.ifc'), 'utf8');
const LINDENHOF_2 = readFileSync(example('lindenhof/05_Lindenhof_Stand-2026-10-14.ifc'), 'utf8');

/** Only the fields the new runners read; the rest is never touched by them. */
function context(extra: Partial<RunnerContext>): RunnerContext {
  return { ...extra } as RunnerContext;
}

function one(definition: string, config: Record<string, unknown> = {}): Workflow {
  return {
    id: 'w',
    name: 't',
    blocks: [{ id: definition, definition, config }],
    connections: [],
  };
}

describe('runners for the 0024 blocks', () => {
  it('every available catalogue block has a runner', () => {
    const runners = buildRunners(context({}));
    const missing = BLOCKS.filter(
      (block) =>
        isBuilt(block) &&
        !runners[block.id] &&
        // Catalogues held as office property, not wired into a chain.
        !['aufmassvorlage', 'bauteilvorgaben', 'eigene-regeln'].includes(block.id) &&
        // The Ausgang only carries; `runWorkflow` collects what reaches it.
        block.id !== 'ausgang',
    ).map((block) => block.id);
    expect(missing).toEqual([]);
  });

  it('BIM-Prüfung without a model or a rule set says so instead of reporting nothing', async () => {
    const none = await runWorkflow(
      one('bim-pruefung', { beispiel: 'x' }),
      buildRunners(context({})),
    );
    expect(none.skipped[0]?.reason).toMatch(/Kein Regelsatz|unbekannt|Kein IFC-Modell/);
    const noModel = await runWorkflow(
      one('bim-pruefung', { beispiel: 'Modellqualität Grundprüfung' }),
      buildRunners(context({})),
    );
    expect(noModel.skipped[0]?.reason).toBe('Kein IFC-Modell geladen.');
    expect(() => ruleSetFromConfig({})).toThrow('Kein Regelsatz gewählt');
  });

  it('BIM-Prüfung reports on the findings port, tagged and apart from the Mengencheck', async () => {
    const report = await runWorkflow(
      one('bim-pruefung', { beispiel: 'Modellqualität Grundprüfung' }),
      buildRunners(context({ ifcModelle: [{ name: 'Sonnenhof.ifc', model: SONNENHOF }] })),
    );
    expect(report.ran).toEqual(['bim-pruefung']);
    const reports = bimReportsOf(report.outputs, report.ran);
    expect(reports).toHaveLength(1);
    const bimReport = (reports[0] as BimFindings).bericht;
    expect(bimReport.datei).toBe('Sonnenhof.ifc');
    expect(bimReport.ergebnisse.some((e) => e.text.includes('23 statt 22 Zeichen'))).toBe(true);
    expect(checkResultsOf(report.outputs, report.ran)).toEqual([]);
  });

  it('asks which model when several are loaded', async () => {
    const report = await runWorkflow(
      one('bim-pruefung', { beispiel: 'Modellqualität Grundprüfung' }),
      buildRunners(
        context({
          ifcModelle: [
            { name: 'a.ifc', model: LINDENHOF_1 },
            { name: 'b.ifc', model: LINDENHOF_2 },
          ],
        }),
      ),
    );
    expect(report.skipped[0]?.reason).toContain('im Baustein eines wählen');
  });

  it('Modellvergleich needs the planner to say which state is earlier, then compares', async () => {
    const ifcModelle = [
      { name: '04.ifc', model: parseSpf(LINDENHOF_1) },
      { name: '05.ifc', model: parseSpf(LINDENHOF_2) },
    ];
    const unasked = await runWorkflow(
      one('modellvergleich'),
      buildRunners(context({ ifcModelle })),
    );
    expect(unasked.skipped[0]?.reason).toContain('früher');
    const report = await runWorkflow(
      one('modellvergleich', { vorher: '04.ifc', nachher: '05.ifc' }),
      buildRunners(context({ ifcModelle })),
    );
    const [comparison] = bimReportsOf(report.outputs, report.ran);
    expect(comparison?.block).toBe('modellvergleich');
    expect(comparison?.bericht.ran.map((r) => r.regelId)).toEqual(['vergleich']);
    expect(comparison?.bericht.ergebnisse.length).toBeGreaterThan(0);
  });

  // „Modell → Liste“ (KA2.3) took over the ITO, „IFC → Tabelle“ and the BIM block's two lists.
  it('Modell → Liste with an evaluation puts the same element list on the wire that elementTable builds (was: the ITO)', async () => {
    const definition = {
      id: 'tueren',
      name: 'Türen',
      klasse: 'IFCDOOR',
      spalten: ['attr:Name', 'ctx:geschoss'],
    };
    const report = await runWorkflow(
      one('modell-liste', { rows: 'tueren', definition }),
      buildRunners(context({ ifcModelle: [{ name: 'L.ifc', model: LINDENHOF_1 }] })),
    );
    const [payload] = (report.outputs.get('modell-liste')?.list ?? []) as ListPayload[];
    expect(payload?.kind).toBe('liste');
    // The Listenart is the rows the planner chose.
    expect(payload?.listType).toBe('tueren');
    const expected = elementTable(parseSpf(LINDENHOF_1), 'IFCDOOR', definition.spalten);
    if (!payload) throw new Error('no Liste');
    expect(listeTable(payload)).toEqual(expected.table);
  });

  it('Modell → Liste of Räume gives the spaces with their origin column (was: IFC → Tabelle)', async () => {
    const report = await runWorkflow(
      one('modell-liste'),
      buildRunners(context({ bimRooms: [], ifcModelle: [{ name: 'S.ifc', model: SONNENHOF }] })),
    );
    const [payload] = (report.outputs.get('modell-liste')?.list ?? []) as ListPayload[];
    if (payload?.kind !== 'liste') throw new Error('no Liste');
    expect(payload.listType).toBe('raeume');
    expect(payload.read).toBeUndefined();
    expect(listeTable(payload).rows).toHaveLength(5);
    expect(listeTable(payload).header).toContain('Fläche [m²]');
  });

  it('Modell → Liste of Räume hands on the rooms as mapped in the project, read (was: the BIM block)', async () => {
    const rooms: RunnerContext['bimRooms'] = [
      {
        id: '0.01',
        number: '0.01',
        name: 'Flur',
        storey: 'EG',
        floorArea: 12.5,
        perimeter: 16,
        height: 2.75,
        finishFloor: 'Linoleum',
        finishWall: 'Anstrich',
        finishCeiling: 'Anstrich',
        finishSkirting: '',
        openingsRaw: '',
        openings: [],
        usage: '',
        note: '',
      },
    ];
    const report = await runWorkflow(
      one('modell-liste', { rows: 'raeume' }),
      buildRunners(context({ bimRooms: rooms, ifcModelle: [{ name: 'S.ifc', model: SONNENHOF }] })),
    );
    const [payload] = (report.outputs.get('modell-liste')?.list ?? []) as ListPayload[];
    expect(payload?.listType).toBe('raeume');
    expect(payload?.read?.rooms).toBe(rooms);
    expect(payload?.note).toContain('1 Räume');
  });

  it('Modell → Liste of Türen or Bauteile hands on the element list picked in the project (was: the BIM block)', async () => {
    const built = elementTable(parseSpf(LINDENHOF_1), 'IFCDOOR', ['attr:Name']);
    const bimTable = { table: built.table, note: 'L.ifc · Tür', type: 'IFCDOOR' };
    const run = (rows: string, picked: RunnerContext['bimTable']) =>
      runWorkflow(
        one('modell-liste', { rows }),
        buildRunners(context({ bimRooms: [], bimTable: picked, ifcModelle: [{ name: 'L.ifc', model: LINDENHOF_1 }] })),
      );
    const doors = await run('tueren', bimTable);
    const [list] = (doors.outputs.get('modell-liste')?.list ?? []) as ListPayload[];
    if (!list) throw new Error('no Liste');
    expect(list.listType).toBe('tueren');
    expect(list.note).toMatch(/^L\.ifc · Tür · \d+ Türen? mit Raumbezug aus dem Modell$/);
    expect(listeTable(list)).toEqual(built.table);
    const parts = await run('bauteile', bimTable);
    expect(((parts.outputs.get('modell-liste')?.list ?? []) as ListPayload[])[0]?.listType).toBe('bauteile');
    // Picked walls are no doors: Türen read IfcDoor from the model instead.
    const walls = await run('tueren', { ...bimTable, type: 'IFCWALL' });
    expect(listeTable(((walls.outputs.get('modell-liste')?.list ?? []) as ListPayload[])[0] as ListPayload).header).not.toEqual(built.table.header);
  });

  it('Modell → Liste of Türen hands on the model’s door openings with their rooms as the model has them (KA2.6, NB5.3); Bauteile and Räume do not', async () => {
    const expected = mapSpacesToRooms(extractRoomData(SONNENHOF, 'S.ifc')).openings.filter((o) => o.kind === 'door');
    expect(expected.length).toBeGreaterThan(0);
    const context_ = context({ bimRooms: [], bimTable: null, ifcModelle: [{ name: 'S.ifc', model: SONNENHOF }] });
    const doors = await runWorkflow(one('modell-liste', { rows: 'tueren' }), buildRunners(context_));
    const [list] = (doors.outputs.get('modell-liste')?.list ?? []) as ListPayload[];
    if (!list) throw new Error('no Liste');
    expect(list.read?.openings).toEqual(expected);
    // `rooms` as the model has them: never a second room made up for a door with one side unknown.
    for (const o of list.read?.openings ?? []) expect(o.rooms.length).toBeLessThanOrEqual(2);
    // A reader behind (Flächengewerke) takes them as they are.
    expect(openingsFromListe(list).openings).toEqual(expected);
    // The same door list from an evaluation of IfcDoor.
    const ito = await runWorkflow(one('modell-liste', { rows: 'tueren', definition: { id: 't', name: 'Türen', klasse: 'IFCDOOR', spalten: ['attr:Name'] } }), buildRunners(context_));
    expect(((ito.outputs.get('modell-liste')?.list ?? []) as ListPayload[])[0]?.read?.openings).toEqual(expected);
    // Bauteile of IfcDoor are no door list: no openings.
    const parts = await runWorkflow(one('modell-liste', { rows: 'bauteile', klasse: 'IfcDoor' }), buildRunners(context_));
    expect(((parts.outputs.get('modell-liste')?.list ?? []) as ListPayload[])[0]?.read).toBeUndefined();
    // A model without space boundaries (Lindenhof) has no relations: no openings, the note says 0, the table is read as before.
    const flat = await runWorkflow(one('modell-liste', { rows: 'tueren' }), buildRunners(context({ bimRooms: [], bimTable: null, ifcModelle: [{ name: 'L.ifc', model: LINDENHOF_1 }] })));
    const [plain] = (flat.outputs.get('modell-liste')?.list ?? []) as ListPayload[];
    expect(plain?.read).toBeUndefined();
    expect(plain?.note).toContain('0 Türen mit Raumbezug aus dem Modell');
  });

  it('Modell → Liste of Bauteile reads the IFC class named, and asks for one where none is', async () => {
    const context_ = context({ bimRooms: [], bimTable: null, ifcModelle: [{ name: 'L.ifc', model: LINDENHOF_1 }] });
    const none = await runWorkflow(one('modell-liste', { rows: 'bauteile' }), buildRunners(context_));
    expect(none.skipped[0]?.reason).toContain('Keine IFC-Klasse gewählt');
    const doors = await runWorkflow(one('modell-liste', { rows: 'bauteile', klasse: 'IfcDoor' }), buildRunners(context_));
    const [list] = (doors.outputs.get('modell-liste')?.list ?? []) as ListPayload[];
    expect(list?.listType).toBe('bauteile');
    expect(listeTable(list as ListPayload).rows.length).toBeGreaterThan(0);
    const missing = await runWorkflow(one('modell-liste', { rows: 'bauteile', klasse: 'IfcRamp' }), buildRunners(context_));
    expect(missing.skipped[0]?.reason).toContain('kommt im Modell nicht vor');
  });

  it('GAEB → LV (0058 Nr. 3): the file read as an LV on the wire, tagged, never the project’s LV', async () => {
    const xml = readFileSync(example('feuerwache-nordtor/01_LV_Trockenbau_Nordtor.X83'));
    const workflow: Workflow = {
      id: 'w',
      name: 't',
      blocks: [
        { id: 'gaeb-tabelle', definition: 'gaeb-tabelle', config: {} },
        { id: 'mengencheck', definition: 'mengencheck', config: {} },
      ],
      connections: [{ from: 'gaeb-tabelle', to: 'mengencheck', fromPort: 'lv', toPort: 'lv' }],
    };
    const report = await runWorkflow(
      workflow,
      buildRunners(
        context({
          files: (id) => (id === 'gaeb-tabelle' ? { name: 'Trockenbau.X83', inhalt: xml } : undefined),
          checkRules: defaultCheckRules(),
        }),
      ),
    );
    expect(report.skipped).toEqual([]);
    const lv = report.outputs.get('gaeb-tabelle')?.lv?.[0] as ReadLv;
    expect(lv.kind).toBe('gaeb-lv');
    expect(lv.positions).toHaveLength(15);
    expect(lv.bericht[0]).toContain('15 Positionen aus Trockenbau.X83');
    expect(report.ran).toContain('mengencheck');
    // Read, not generated: the app does not take it as the project's LV.
    expect(generatedLvs(report)).toEqual([]);

    const withoutFile = await runWorkflow(workflow, buildRunners(context({})));
    expect(withoutFile.skipped[0]?.reason).toBe('Keine Datei im Baustein geladen.');
  });

  it('Wandler → Tabelle → GAEB: the file goes to the app, never nowhere', async () => {
    // KA2.4: the table → GAEB step is the Wandler's (`von: 'tabelle'`), no longer „GAEB schreiben“.
    // KA2.8: the block is retired (the Wandler is a Werkzeug in the right rail); a stored chain still runs it.
    const xml = readFileSync(example('feuerwache-nordtor/01_LV_Trockenbau_Nordtor.X83'));
    const filed: FiledFile[] = [];
    const workflow: Workflow = {
      id: 'w',
      name: 't',
      blocks: [
        { id: 'quelle', definition: 'wandler', config: { nach: 'tabelle' } },
        { id: 'zu-gaeb', definition: 'wandler', config: { von: 'tabelle', nach: 'gaeb' } },
      ],
      connections: [{ from: 'quelle', to: 'zu-gaeb', fromPort: 'list', toPort: 'list' }],
    };
    const runners = buildRunners(
      context({
        files: (id) => (id === 'quelle' ? { name: 'Maler.X83', inhalt: xml } : undefined),
        ablegen: (id, file) => {
          if (id === 'zu-gaeb') filed.push(file);
        },
        now: () => '2026-10-22T10:00:00.000Z',
      }),
    );
    const report = await runWorkflow(workflow, runners);
    expect(report.skipped).toEqual([]);
    expect(filed).toHaveLength(1);
    expect(filed[0]?.inhalt).toContain('<GAEB');

    const withoutSink = await runWorkflow(
      workflow,
      buildRunners(context({ files: () => ({ name: 'Maler.X83', inhalt: xml }), now: () => '2026-10-22T10:00:00.000Z' })),
    );
    expect(withoutSink.skipped.at(-1)?.reason).toBe('Keine Ablage für die erzeugte Datei vorhanden.');
  });

  it('Liste reads the sheet from bytes and refuses a file that is no table', async () => {
    const bytes = new Uint8Array(
      readFileSync(example('lindenhof/02_Fensterliste_Lindenhof.xlsx')),
    );
    const report = await runWorkflow(
      one('liste'),
      buildRunners(context({ files: () => ({ name: 'F.xlsx', inhalt: bytes }) })),
    );
    expect(report.ran).toEqual(['liste']);
    const [payload] = (report.outputs.get('liste')?.list ?? []) as ListPayload[];
    expect(payload?.kind).toBe('liste');
    expect(payload?.listType).toBe('andere');
    expect(payload?.zeilen.length).toBeGreaterThan(0);
    const refused = await runWorkflow(
      one('liste'),
      buildRunners(context({ files: () => ({ name: 'F.pdf', inhalt: new Uint8Array([37, 80, 68, 70]) }) })),
    );
    expect(refused.skipped[0]?.reason).toBe('„F.pdf“ ist keine Tabelle: „Liste“ liest xlsx und CSV.');
    const empty = await runWorkflow(one('liste'), buildRunners(context({})));
    expect(empty.skipped[0]?.reason).toBe('Keine Tabelle am Eingang (Liste der Art andere): an IN eine xlsx- oder CSV-Datei laden.');
  });

  it('a planned block does not run', async () => {
    const report = await runWorkflow(one('lvmorph'), buildRunners(context({})));
    expect(report.skipped[0]?.reason).toContain('noch nicht verfügbar');
  });
});

describe('helpers', () => {
  it('writes numbers unrounded in German notation', () => {
    expect(countText(0.885)).toBe('0,885');
    expect(countText(12)).toBe('12');
    expect(countText(1e-7)).toBe('0,0000001');
  });

  it('round-trips a table through the list port, unit from the heading', () => {
    const tableInput = { header: ['OZ', 'Menge [m²]', 'Text'], rows: [['01.0010', '12,5', 'Putz']] };
    const table = sourceToTable(tableInput, 'T');
    expect(table.spalten[1]).toMatchObject({ label: 'Menge', einheit: 'm²' });
    expect(tableToSource(table)).toEqual(tableInput);
  });

  it('the catalogue phases are the stapel phases, every kind a file may hold', () => {
    expect([...BLOCK_PHASES]).toEqual(ALL_PHASES.map((phase) => phase.key));
  });
});

// KA2.8: retired, not offered; a project that has the block keeps running it exactly as before.
describe('Wandler block (0042)', () => {
  const x83 = readFileSync(example('feuerwache-nordtor/01_LV_Trockenbau_Nordtor.X83'));

  it('converts the held file by von/nach, drops the file and passes the table on', async () => {
    const filed: FiledFile[] = [];
    const report = await runWorkflow(
      one('wandler', { nach: 'pdf' }),
      buildRunners(
        context({
          files: () => ({ name: 'Trockenbau.X83', inhalt: x83 }),
          ablegen: (_, file) => filed.push(file),
          now: () => '2026-10-22T10:00:00.000Z',
        }),
      ),
    );
    expect(report.skipped).toEqual([]);
    expect(filed[0]?.name).toMatch(/\.pdf$/);
    expect(filed[0]?.mime).toBe('application/pdf');
    expect(filed[0]?.bericht.some((z) => z.startsWith('GAEB → Tabelle · '))).toBe(true);
    const list = report.outputs.get('wandler')?.list?.[0] as ListPayload;
    expect(list.kind).toBe('liste');
    expect(listeTable(list).rows).toHaveLength(15);
  });

  it('a refused pair is the block’s reason; the table on the wire goes to the writer', async () => {
    const refused = await runWorkflow(
      one('wandler', { von: 'ifc', nach: 'gaeb' }),
      buildRunners(context({ files: () => ({ name: 'M.ifc', inhalt: 'x' }), ablegen: () => {} })),
    );
    expect(refused.skipped[0]?.reason).toContain('Räume und Bauteile sind kein LV');

    const filed: FiledFile[] = [];
    const workflow: Workflow = {
      id: 'w',
      name: 't',
      blocks: [
        { id: 'quelle', definition: 'wandler', config: { nach: 'tabelle' } },
        { id: 'wandler', definition: 'wandler', config: { von: 'tabelle', nach: 'json' } },
      ],
      connections: [{ from: 'quelle', to: 'wandler', fromPort: 'list', toPort: 'list' }],
    };
    const report = await runWorkflow(
      workflow,
      buildRunners(
        context({
          files: (id) => (id === 'quelle' ? { name: 'T.X83', inhalt: x83 } : undefined),
          ablegen: (_, file) => filed.push(file),
          now: () => '2026-10-22T10:00:00.000Z',
        }),
      ),
    );
    expect(report.skipped).toEqual([]);
    expect(String(filed[0]?.inhalt)).toContain('"schemaVersion"');
  });
});

describe('the model on the file port (0058)', () => {
  it('a model wired in comes first; without a wire the block reads what is loaded', () => {
    const loaded = { name: 'geladen.ifc', model: 'ISO-10303-21; geladen' };
    const atWire = { name: 'am-draht.ifc', model: 'ISO-10303-21; draht' };
    expect(modelFor({ ifcModelle: [loaded] }, undefined, { model: [atWire] })).toBe(atWire);
    expect(modelFor({ ifcModelle: [loaded] }, undefined, {})).toBe(loaded);
    expect(() =>
      modelFor({ ifcModelle: [] }, undefined, { model: [atWire, { ...atWire, name: 'b.ifc' }] }),
    ).toThrow('Mehrere Modelle am Eingang');
    expect(modelFor({ ifcModelle: [] }, 'b.ifc', { model: [atWire, { ...atWire, name: 'b.ifc' }] }).name).toBe('b.ifc');
  });
});

describe('Mengen zuordnen (MZU)', () => {
  const proposal = (key: string, quantity: number, mengeFehlt = false) => ({
    key,
    titleKey: '01',
    titleName: 'Boden',
    positionNumber: '0010',
    unit: 'm2',
    shortText: key,
    longText: '',
    quantity,
    ...(mengeFehlt ? { mengeFehlt: true } : {}),
    unitPrice: null,
    contributions: [],
    skipped: [],
    formula: `Rechenweg ${key}`,
  });
  const wf: Workflow = {
    id: 'w',
    name: 't',
    blocks: [
      { id: 'liste', definition: 'lv', config: {} },
      { id: 'flaechengewerke', definition: 'flaechengewerke', config: {} },
      { id: 'mzu', definition: 'assign-quantities', config: { assignments: { belag: 'flaechen:boden' } } },
    ],
    connections: [
      { from: 'liste', to: 'mzu', fromPort: 'lv', toPort: 'lv' },
      { from: 'flaechengewerke', to: 'mzu', fromPort: 'positions', toPort: 'positions' },
    ],
  };

  it('lays the quantities on the list by assignment, reports the rest, tags its LV', async () => {
    const runners = {
      ...buildRunners(context({})),
      // The Positionsliste and the calculated positions, as the two workflows hand them on.
      lv: () => ({
        lv: [
          {
            titles: [{ key: '01', name: 'Boden' }],
            positions: [mergeOne(proposal('belag', 0, true)), mergeOne(proposal('sockel', 0, true))],
          },
        ],
      }),
      flaechengewerke: () => ({ positions: [{ titles: [], proposals: [proposal('flaechen:boden', 31.5), proposal('flaechen:decke', 30)], warnings: [] }] }),
    };
    const report = await runWorkflow(wf, runners);
    expect(report.ran).toContain('mzu');
    const out = report.outputs.get('mzu');
    const lv = out?.lv?.[0] as { kind: string; positions: { key: string; source: { quantity: number }; quantityMissing?: boolean }[] };
    expect(lv.kind).toBe('mengen-zugeordnet');
    expect(lv.positions.map((p) => [p.key, p.source.quantity, p.quantityMissing ?? false])).toEqual([
      ['belag', 31.5, false],
      ['sockel', 0, true],
    ]);
    const f = out?.findings?.[0] as { kind: string; findings: { kind: string }[]; assigned: number };
    expect(f.kind).toBe('mengen-zuordnen');
    expect(f.assigned).toBe(1);
    expect(f.findings.map((x) => x.kind).sort()).toEqual(['menge-fehlt', 'menge-ohne-position']);
    // Never the project's LV by itself.
    expect(generatedLvs(report).some((x) => (x as { kind?: string }).kind === 'mengen-zugeordnet')).toBe(false);
  });

  it('says what is missing instead of running empty', async () => {
    const report = await runWorkflow(one('assign-quantities'), buildRunners(context({})));
    expect(report.skipped[0]?.reason).toMatch(/Keine Positionsliste/);
  });
});

function mergeOne(p: Parameters<typeof positionFromProposal>[0]) {
  return positionFromProposal(p, { moduleKey: 'liste' });
}

describe('LV parts, prices and the main LV', () => {
  const prop = (key: string, oz: string, unitPrice: number | null = null) => ({
    key,
    titleKey: '01',
    titleName: 'Boden',
    positionNumber: oz,
    unit: 'm2',
    shortText: key,
    longText: '',
    quantity: 10,
    unitPrice,
    contributions: [],
    skipped: [],
    formula: '',
  });
  const part = (...ps: ReturnType<typeof prop>[]) => ({ titles: [{ key: '01', name: 'Boden' }], positions: ps.map((p) => mergeOne(p)) });
  const lvWith = (inputs: Record<string, unknown[]>, extra: Partial<RunnerContext> = {}) =>
    buildRunners(context({ existing: [], moduleKey: 'm', ...extra })).lv?.({ instance: { id: 'lv', definition: 'lv', config: {} }, inputs }) as {
      lv: { positions: Position[]; titles: { key: string }[]; priceFills?: { positionKey: string; unitPrice: number; source: string }[]; warnings?: { text: string }[] }[];
    };

  it('merges LV parts: titles by key, a key twice keeps the first and is said', () => {
    const r = lvWith({ lv: [part(prop('a', '0010', 5), prop('b', '0020')), part(prop('a', '0010', 9), prop('c', '0030'))] });
    const lv = r.lv[0];
    expect(lv?.positions.map((p) => [p.key, p.unitPrice])).toEqual([
      ['a', 5],
      ['b', null],
      ['c', null],
    ]);
    expect(lv?.titles.map((t) => t.key)).toEqual(['01']);
    expect(lv?.warnings?.[0]?.text).toMatch(/mehreren LV-Teilen/);
  });

  it('only the main LV block carries the manual layer', () => {
    const hand = { ...mergeOne(prop('hand', '0090')), manual: true };
    const asPart = lvWith({ lv: [part(prop('a', '0010'))] }, { existing: [hand], mainLv: 'ganz' });
    expect(asPart.lv[0]?.positions.map((p) => p.key)).toEqual(['a']);
    const asMain = lvWith({ lv: [part(prop('a', '0010'))] }, { existing: [hand], mainLv: 'lv' });
    expect(asMain.lv[0]?.positions.map((p) => p.key)).toContain('hand');
  });

  it('prices fill only empty prices; a manual price wins; two different prices leave it empty', () => {
    const manual = { ...mergeOne(prop('m', '0040')), manualPrice: { value: 3, original: null, reason: 'Angebot', date: '2026-11-08' } } as unknown as Position;
    const lv = { titles: [{ key: '01', name: 'Boden' }], positions: [mergeOne(prop('a', '0010')), mergeOne(prop('b', '0020', 7)), mergeOne(prop('c', '0030')), manual] };
    const estimate = {
      kind: 'schaetzpreise',
      vorschlaege: [
        { positionKey: 'a', oz: '0010', einheit: 'm2', vorschlag: 12.5 },
        { positionKey: 'b', oz: '0020', einheit: 'm2', vorschlag: 99 },
        { positionKey: 'c', oz: '0030', einheit: 'm2', vorschlag: 20 },
        { positionKey: 'm', oz: '0040', einheit: 'm2', vorschlag: 50 },
      ],
    };
    const read = { kind: 'preise-gelesen', datei: 'Angebot.X84', preise: [{ oz: lv.positions[2]?.oz, einheit: 'm2', ep: 21, bieter: 'A' }] };
    const r = lvWith({ lv: [lv], prices: [estimate, read] }, { mainLv: 'ganz' });
    const byKey = new Map(r.lv[0]?.positions.map((p) => [p.key, p]));
    expect(byKey.get('a')?.unitPrice).toBe(12.5);
    expect(byKey.get('b')?.unitPrice).toBe(7);
    expect(byKey.get('c')?.unitPrice).toBeNull();
    expect(byKey.get('m')?.unitPrice).toBeNull();
    expect(r.lv[0]?.priceFills).toEqual([{ positionKey: 'a', oz: lv.positions[0]?.oz, unitPrice: 12.5, source: 'Schätzpreis' }]);
    expect(r.lv[0]?.warnings?.[0]?.text).toMatch(/verschiedene Preise/);
  });

  it('a price block hands on the LV it got with the empty prices filled, tagged (SCH, PRL)', () => {
    const lv = part(prop('a', '0010'), prop('b', '0020', 4));
    const oz = lv.positions[0]?.oz as string;
    const read = { kind: 'preise-gelesen', datei: 'Angebot.X84', preise: [{ oz, einheit: 'm2', ep: 18, bieter: 'A' }, { oz: lv.positions[1]?.oz, einheit: 'm2', ep: 30, bieter: 'A' }] };
    const out = pricedLvOut({ lv: [lv] }, read);
    expect(out.prices).toEqual([read]);
    const copy = out.lv?.[0] as { kind: string; positions: Position[]; priceFills: unknown[] };
    expect(copy.kind).toBe('preise-gefuellt');
    expect(copy.positions.map((p) => p.unitPrice)).toEqual([18, 4]);
    expect(copy.priceFills).toHaveLength(1);
    // Without an LV on the wire only the prices go on.
    expect(pricedLvOut({}, read)).toEqual({ prices: [read] });
  });
});
