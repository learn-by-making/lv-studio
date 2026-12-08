import { readFileSync } from 'node:fs';
import { defaultPrices, defaultRules, defaultTemplates, defaultUnits } from '@lv-studio/flaechen';
import { importGaeb } from '@lv-studio/gaeb';
import type { Room } from '@lv-studio/lv-model';
import { readConnections, runWorkflow, type Workflow } from '@lv-studio/workflow';
import { describe, expect, it } from 'vitest';
import { listenAt, type ListeOnWire } from './liste-read.js';
import type { CostCheckPayload, ProductCheckPayload } from './module-results.js';
import { moduleResultsOf } from './module-results.js';
import { type BlockFile, buildRunners, type RunnerContext } from './runners.js';

/**
 * The block „Liste“ (KA2) and the blocks that read a Liste by its Listenart: Flächengewerke (Räume),
 * Kostenabgleich (Kosten) and Produktcheck (Produkte). Fictional data only.
 */

const example = (path: string): BlockFile => ({
  name: path.split('/').at(-1) as string,
  inhalt: new Uint8Array(readFileSync(new URL(`../../../beispiele/${path}`, import.meta.url))),
});
const enc = (text: string) => new TextEncoder().encode(text);

/** A fictional room book: a title line, then two heading rows („Raum“ over Nr. and Name). */
const ROOM_BOOK = [
  'Raumbuch Haus am Mühlbach (fiktiv);;;;',
  'Raum;;Fläche;Belag;Höhe',
  'Nr.;Name;[m²];Boden;[m]',
  '0.01;Büro;21,5;Linoleum;2,75',
  '0.02;Flur;;Fliese;2,75',
  '0.03;Lager;8,25;Linoleum;2,75',
].join('\n');

const SETTINGS = {
  rules: defaultRules(),
  prices: defaultPrices(),
  templates: defaultTemplates(),
  units: defaultUnits(),
  relationUnits: {},
};

/** Only the fields the runners here read. */
function context(files: Record<string, BlockFile>, extra: Partial<RunnerContext> = {}): RunnerContext {
  return {
    rooms: [],
    openings: [],
    fixtures: [],
    existing: [],
    settings: SETTINGS,
    moduleKey: 'flaechen',
    files: (id: string) => files[id],
    fileList: () => [],
    ...extra,
  } as unknown as RunnerContext;
}

function chain(blocks: [string, string, Record<string, unknown>?][], wires: [string, string][] = []): Workflow {
  const instances = blocks.map(([id, definition, config]) => ({ id, definition, config: config ?? {} }));
  return { id: 'w', name: 't', blocks: instances, connections: readConnections(instances, wires.map(([from, to]) => ({ from, to }))) };
}

const listeOut = (report: Awaited<ReturnType<typeof runWorkflow>>, id = 'liste'): ListeOnWire | undefined =>
  listenAt(report.outputs.get(id))[0];

function room(number: string, name: string, floorArea: number): Room {
  return {
    id: number,
    number,
    name,
    storey: 'EG',
    floorArea,
    perimeter: 18,
    height: 2.75,
    finishFloor: 'Linoleum',
    finishWall: 'Anstrich',
    finishCeiling: 'Anstrich',
    finishSkirting: '',
    openingsRaw: '',
    openings: [],
    usage: '',
    note: '',
  };
}

describe('the block „Liste“', () => {
  const config = {
    listType: 'raeume',
    headerRow: 1,
    headerRows: 2,
    // The planner names the first column as the room book reader knows it.
    columns: { raum_nr: { label: 'Raumnummer' }, raum_name: { label: 'Raumname' } },
  };

  it('reads a CSV it holds into a Liste of Räume: two heading rows, the planner’s column choice, the file’s text in every cell', async () => {
    const report = await runWorkflow(
      chain([['liste', 'liste', config]]),
      buildRunners(context({ liste: { name: 'Raumbuch.csv', inhalt: enc(ROOM_BOOK) } })),
    );
    expect(report.skipped).toEqual([]);
    const liste = listeOut(report);
    expect(liste).toMatchObject({ kind: 'liste', listType: 'raeume', name: 'Raumbuch.csv' });
    expect(liste?.spalten.map((s) => [s.label, s.type, s.einheit ?? null, s.confirmed ?? false])).toEqual([
      ['Raumnummer', 'text', null, true],
      ['Raumname', 'text', null, true],
      ['Fläche', 'zahl', 'm²', false],
      ['Belag Boden', 'text', null, false],
      ['Höhe', 'zahl', 'm', false],
    ]);
    // Cells keep the file's text; a missing area stays missing.
    expect(liste?.zeilen.map((z) => z.flaeche)).toEqual(['21,5', null, '8,25']);
    expect(liste?.zeilennummern).toEqual([4, 5, 6]);
    expect(liste?.hinweise).toContain('1 Zeile über der Kopfzeile nicht gelesen.');
    expect(liste?.note).toBe('Raumbuch.csv · 3 Zeilen');
    expect(liste?.read).toBeUndefined();
  });

  it('without a file of its own, a Liste of Räume carries the project’s rooms as read (`read.rooms`); another Listenart refuses', async () => {
    const rooms = [room('1.01', 'Besprechung', 24), room('1.02', 'Teeküche', 9.5)];
    const report = await runWorkflow(chain([['liste', 'liste', { listType: 'raeume' }]]), buildRunners(context({}, { rooms })));
    const liste = listeOut(report);
    expect(liste?.listType).toBe('raeume');
    expect(liste?.read?.rooms).toEqual(rooms);
    expect(liste?.note).toBe('Raumliste des Projekts · 2 Räume');
    expect(liste?.zeilen).toHaveLength(2);

    const none = await runWorkflow(chain([['liste', 'liste', { listType: 'raeume' }]]), buildRunners(context({})));
    expect(none.skipped[0]?.reason).toBe('Keine Tabelle am Eingang (Liste der Art Räume): an IN eine xlsx- oder CSV-Datei laden.');
    const other = await runWorkflow(chain([['liste', 'liste', { listType: 'kosten' }]]), buildRunners(context({}, { rooms })));
    expect(other.skipped[0]?.reason).toBe('Keine Tabelle am Eingang (Liste der Art Kosten): an IN eine xlsx- oder CSV-Datei laden.');
    expect(none.skipped[0]?.hint).toBeUndefined();
  });

  it('a Liste of Türen without a file while the project has no doors is a Hinweis: it gives nothing, never zero doors (KB6.4)', async () => {
    const report = await runWorkflow(chain([['liste', 'liste', { listType: 'tueren' }]]), buildRunners(context({})));
    expect(report.ran).toEqual([]);
    expect(report.skipped[0]?.hint).toBe(true);
    expect(report.skipped[0]?.reason).toContain('Keine Türliste geladen');
    expect(listeOut(report)).toBeUndefined();
  });
});

describe('Flächengewerke reads the rooms from a Liste of Räume', () => {
  const ROOMS_TO_LV: [string, string][] = [
    ['liste', 'flaechengewerke'],
    ['flaechengewerke', 'lv'],
  ];

  it('Liste → Flächengewerke → LV: the rooms of the file become positions with quantities', async () => {
    const report = await runWorkflow(
      chain(
        [
          ['liste', 'liste', { listType: 'raeume', headerRow: 1, headerRows: 2, columns: { raum_nr: { label: 'Raumnummer' }, raum_name: { label: 'Raumname' } } }],
          ['flaechengewerke', 'flaechengewerke'],
          ['lv', 'lv'],
        ],
        ROOMS_TO_LV,
      ),
      buildRunners(context({ liste: { name: 'Raumbuch.csv', inhalt: enc(ROOM_BOOK) } })),
    );
    expect(report.skipped).toEqual([]);
    expect(report.ran).toEqual(['liste', 'flaechengewerke', 'lv']);
    const lv = report.outputs.get('lv')?.lv?.[0] as { positions: { source: { quantity: number | null } }[] } | undefined;
    expect(lv?.positions.length).toBeGreaterThan(0);
    expect(lv?.positions.some((p) => typeof p.source.quantity === 'number' && p.source.quantity > 0)).toBe(true);
  });

  it('a Liste without the room number column: Flächengewerke warns by name which column is missing', async () => {
    const withoutNumber = ['Bezeichnung;Fläche [m²]', 'Büro;21,5', 'Flur;9'].join('\n');
    const report = await runWorkflow(
      chain(
        [
          ['liste', 'liste', { listType: 'raeume' }],
          ['flaechengewerke', 'flaechengewerke'],
          ['lv', 'lv'],
        ],
        ROOMS_TO_LV,
      ),
      buildRunners(context({ liste: { name: 'Flächen.csv', inhalt: enc(withoutNumber) } })),
    );
    // The rooms are read as far as they go; the missing column is a warning by its name, never guessed.
    const result = report.outputs.get('flaechengewerke')?.positions?.[0] as { warnings: { text: string }[] } | undefined;
    expect(result?.warnings.map((w) => w.text)).toContain('In der Liste „Flächen.csv“ fehlt die Spalte „Raumnummer“.');
  });

  it('a Liste of another Listenart is not read as rooms', async () => {
    const report = await runWorkflow(
      chain(
        [
          ['liste', 'liste', { listType: 'andere', headerRow: 1, headerRows: 2 }],
          ['flaechengewerke', 'flaechengewerke'],
        ],
        [['liste', 'flaechengewerke']],
      ),
      buildRunners(context({ liste: { name: 'Raumbuch.csv', inhalt: enc(ROOM_BOOK) } })),
    );
    expect(report.skipped.find((x) => x.id === 'flaechengewerke')?.reason).toBe(
      'Keine Räume angekommen: eine Liste der Art Räume verbinden.',
    );
  });
});

describe('Kostenabgleich and Produktcheck read the Listen of their Listenart', () => {
  const NORD_X83 = example('feuerwache-nordtor/01_LV_Trockenbau_Nordtor.X83');
  const NORD_LV = importGaeb(new TextDecoder().decode(NORD_X83.inhalt as Uint8Array), NORD_X83.name);
  const COSTS = example('grundschule-weidengrund/05_Kostenberechnung_Lose_Weidengrund.xlsx');
  const PRODUCTS = example('atelierhaus-glashuette/06_Leitfabrikate_Glashuette.xlsx');
  const lvContext = { existing: NORD_LV.positions, existingTitles: NORD_LV.titles, lvName: 'Trockenbau', trade: 'Trockenbau' };

  it('Kostenabgleich reads a Liste of Kosten and refuses a Liste of another Listenart', async () => {
    const wires: [string, string][] = [
      ['liste', 'kostenabgleich'],
      ['lv', 'kostenabgleich'],
    ];
    const blocks = (listType: string): [string, string, Record<string, unknown>?][] => [
      ['liste', 'liste', { listType }],
      ['lv', 'lv'],
      ['kostenabgleich', 'kostenabgleich'],
    ];
    const runners = buildRunners(context({ liste: COSTS }, lvContext));
    const read = await runWorkflow(chain(blocks('kosten'), wires), runners);
    expect(read.skipped).toEqual([]);
    const payload = read.outputs.get('kostenabgleich')?.findings?.[0] as CostCheckPayload | undefined;
    expect(payload?.abgleich.gewerke.length).toBeGreaterThan(0);
    expect(moduleResultsOf(read.outputs, read.ran).kostenberechnungen).toHaveLength(1);

    const refused = await runWorkflow(chain(blocks('andere'), wires), runners);
    expect(refused.ran).toEqual(['liste', 'lv']);
    expect(refused.skipped.find((x) => x.id === 'kostenabgleich')?.reason).toBe(
      'Keine Kostenberechnung angekommen — eine „Liste“ der Art Kosten davor schalten.',
    );
    expect(moduleResultsOf(refused.outputs, refused.ran).kostenberechnungen).toEqual([]);
  });

  it('Produktcheck checks against a Liste of Produkte; a Liste of another Listenart is no Leitfabrikat list', async () => {
    const wires: [string, string][] = [
      ['liste', 'produktcheck'],
      ['lv', 'produktcheck'],
    ];
    const blocks = (listType: string): [string, string, Record<string, unknown>?][] => [
      ['liste', 'liste', { listType }],
      ['lv', 'lv'],
      ['produktcheck', 'produktcheck'],
    ];
    const runners = buildRunners(context({ liste: PRODUCTS }, lvContext));
    const checkOf = (report: Awaited<ReturnType<typeof runWorkflow>>) =>
      (report.outputs.get('produktcheck')?.findings?.[0] as ProductCheckPayload | undefined)?.ergebnis;

    const read = await runWorkflow(chain(blocks('produkte'), wires), runners);
    expect(read.skipped).toEqual([]);
    expect(checkOf(read)?.notRun).toEqual([]);
    expect(moduleResultsOf(read.outputs, read.ran).leitfabrikate[0]?.liste.length).toBeGreaterThan(0);

    const other = await runWorkflow(chain(blocks('andere'), wires), runners);
    expect(other.skipped).toEqual([]);
    expect(checkOf(other)?.notRun.map((n) => n.check)).toEqual(['nameNichtInListe', 'listeSagtNichtNennen']);
    expect(moduleResultsOf(other.outputs, other.ran).leitfabrikate).toEqual([]);
  });
});
