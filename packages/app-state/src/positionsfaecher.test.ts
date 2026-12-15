import { connect, runWorkflow, type Workflow } from '@lv-studio/workflow';
import { listeFromRows } from '@lv-studio/wandler';
import type { GenerationResult } from '@lv-studio/core';
import type { ProposalResult } from '@lv-studio/module-api';
import { describe, expect, it } from 'vitest';
import { type ListeOnWire, onWire } from './liste-read.js';
import {
  defaultFanChoice,
  fanBasePatch,
  fanChoiceOf,
  fanChosen,
  fanListeOf,
  fanListOf,
  fanQuantityPatch,
  fanUsePatch,
  templateOf,
} from './positionsfaecher.js';
import { type BlockFile, buildRunners, type RunnerContext } from './runners.js';

// Fictional lists, as the block „Liste“ reads them.
const DOORS_CSV = [
  'Tür-Nr.;Raum;Typ;Breite [m];Höhe [m];Oberfläche',
  'T1;Flur;Innentür;1,01;2,135;HPL',
  'T2;Büro;Innentür;0,885;2,135;HPL',
  'T3;Büro;Innentür;0,885;2,135;Furnier',
  'T4;Lager;Außentür;1,26;2,26;Pulver',
].join('\n');
const SIGNS_CSV = ['Nr.;Schild;Anzahl', '1;Raumschild;12', '2;Fluchtwegschild;4', '3;Raumschild;3'].join('\n');

const rows = (csv: string) => csv.split('\n').map((line) => line.split(';'));
const liste = (csv: string, name: string, listType: 'tueren' | 'bauteile' | 'andere'): ListeOnWire =>
  onWire(listeFromRows(rows(csv), { name, listType, headerRow: 0 }).liste);

const DOORS = liste(DOORS_CSV, 'Tueren.csv', 'tueren');
const SIGNS = liste(SIGNS_CSV, 'Schilder.csv', 'andere');

describe('„Listen → Positionen“ reads its Liste with its own choices (KA6.1)', () => {
  it('reads the Liste as the Positionsfächer needs it: names, kinds, units, cells, the door number', () => {
    const list = fanListOf(DOORS);
    expect(list.columns.map((c) => [c.name, c.type, c.unit ?? ''])).toEqual([
      ['Tür-Nr.', 'text', ''],
      ['Raum', 'text', ''],
      ['Typ', 'text', ''],
      ['Breite', 'zahl', 'm'],
      ['Höhe', 'zahl', 'm'],
      ['Oberfläche', 'text', ''],
    ]);
    expect(list.idColumn).toBe('Tür-Nr.');
    expect(list.subject).toBe('Türen');
    expect(fanListOf(SIGNS).subject).toBe('Positionen');
  });

  it('pre-ticks the standard columns of the Listenart, and only them', () => {
    expect(defaultFanChoice(DOORS)).toEqual({ uses: { Typ: 'trennt', Breite: 'trennt', Höhe: 'trennt' } });
    expect(defaultFanChoice(SIGNS)).toEqual({ uses: {} });
    expect(fanChosen({})).toBe(false);
    expect(fanChoiceOf({}, DOORS)).toEqual(defaultFanChoice(DOORS));
  });

  it('keeps the planner’s choice in the config; the first change takes the pre-ticked choice over', () => {
    const patch = fanUsePatch({}, DOORS, 'Höhe', null);
    expect(patch).toEqual({ uses: { Typ: 'trennt', Breite: 'trennt' } });
    const config = { ...patch, ...fanUsePatch(patch, DOORS, 'Oberfläche', 'text') };
    expect(fanChoiceOf(config, DOORS).uses).toEqual({ Typ: 'trennt', Breite: 'trennt', Oberfläche: 'text' });
    // Something that is no use is dropped on reading, never guessed.
    expect(fanChoiceOf({ uses: { Typ: 'irgendwas', Breite: 'trennt' } }, DOORS).uses).toEqual({ Breite: 'trennt' });
    expect(fanChoiceOf({ ...config, ...fanQuantityPatch(config, DOORS, 'Breite') }, DOORS).quantityBy).toBe('Breite');
    expect(fanChoiceOf({ uses: {}, title: 'Innentüren', unit: 'Stk' }, DOORS)).toEqual({ uses: {}, title: 'Innentüren', unit: 'Stk' });
  });

  it('takes the one Liste with rows, the one it names, and refuses to guess between several', () => {
    const project: ListeOnWire = { ...liste('Nr.\n', 'Türliste des Projekts', 'tueren'), read: { openings: [] } };
    expect(fanListeOf([project, DOORS], {}).name).toBe('Tueren.csv');
    expect(fanListeOf([DOORS, SIGNS], { liste: 'Schilder.csv' }).name).toBe('Schilder.csv');
    expect(() => fanListeOf([DOORS, SIGNS], {})).toThrow('Mehrere Listen am Eingang („Tueren.csv“, „Schilder.csv“): im Baustein eine wählen.');
    expect(() => fanListeOf([], {})).toThrow('Keine Liste am Eingang');
    expect(() => fanListeOf([DOORS], { liste: 'Fenster.csv' })).toThrow('„Fenster.csv“ kommt nicht am Eingang an');
  });

  it('two blocks in one project each read their own Liste with their own choices, into one LV', async () => {
    const files: Record<string, BlockFile[]> = {
      'liste-a': [{ name: 'Tueren.csv', inhalt: DOORS_CSV }],
      'liste-b': [{ name: 'Schilder.csv', inhalt: SIGNS_CSV }],
    };
    const context = {
      files: (id: string) => files[id]?.[0],
      rooms: [],
      openings: [],
      fixtures: [],
      existing: [],
      existingTitles: [],
      moduleKey: 'list2lv',
    } as unknown as RunnerContext;
    let wf: Workflow = {
      id: 'w',
      name: 't',
      blocks: [
        { id: 'liste-a', definition: 'liste', config: { listType: 'tueren' } },
        { id: 'liste-b', definition: 'liste', config: { listType: 'andere' } },
        { id: 'tueren', definition: 'list2lv', config: {} },
        { id: 'schilder', definition: 'list2lv', config: { uses: { Schild: 'trennt' }, quantityBy: 'Anzahl', unit: 'St', title: 'Schilder' } },
        { id: 'lv', definition: 'lv', config: {} },
      ],
      connections: [],
    };
    wf = connect(connect(wf, 'liste-a', 'tueren'), 'liste-b', 'schilder');
    wf = connect(connect(wf, 'tueren', 'lv'), 'schilder', 'lv');
    const report = await runWorkflow(wf, buildRunners(context));
    expect(report.skipped).toEqual([]);
    const [doors] = (report.outputs.get('tueren')?.positions ?? []) as ProposalResult[];
    const [signs] = (report.outputs.get('schilder')?.positions ?? []) as ProposalResult[];
    expect(doors?.proposals.map((p) => [p.shortText, p.quantity])).toEqual([
      ['Außentür, Breite 1,26 m, Höhe 2,26 m', 1],
      ['Innentür, Breite 0,885 m, Höhe 2,135 m', 2],
      ['Innentür, Breite 1,01 m, Höhe 2,135 m', 1],
    ]);
    expect(signs?.proposals.map((p) => [p.shortText, p.quantity, p.unit])).toEqual([
      ['Fluchtwegschild', 4, 'St'],
      ['Raumschild', 15, 'St'],
    ]);
    expect(signs?.titles).toEqual([{ key: '01', name: 'Schilder' }]);
    // No key of one block meets a key of the other.
    const keys = [...(doors?.proposals ?? []), ...(signs?.proposals ?? [])].map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys.every((k) => k.startsWith('list2lv:tueren:') || k.startsWith('list2lv:schilder:'))).toBe(true);
    const [lv] = (report.outputs.get('lv')?.lv ?? []) as GenerationResult[];
    // The LV gives each block's title a key of its own: both lists stand in it, apart.
    expect(lv?.titles).toEqual([
      { key: '1', name: 'Ausbau – Flächengewerke' },
      { key: '1.01', name: 'Türen' },
      { key: '1.02', name: 'Schilder' },
    ]);
    expect(lv?.positions.map((p) => [p.oz, p.source.shortText])).toEqual([
      ['1.01.0010', 'Außentür, Breite 1,26 m, Höhe 2,26 m'],
      ['1.01.0020', 'Innentür, Breite 0,885 m, Höhe 2,135 m'],
      ['1.01.0030', 'Innentür, Breite 1,01 m, Höhe 2,135 m'],
      ['1.02.0010', 'Fluchtwegschild'],
      ['1.02.0020', 'Raumschild'],
    ]);
  });
});

describe('„Listen → Positionen“: a Zulage column and its base execution in the config (KA6.2)', () => {
  it('keeps the base execution per column; cleared, no Zulage is formed', () => {
    const config = { ...fanUsePatch({}, DOORS, 'Oberfläche', 'zulage'), ...fanBasePatch({}, 'Oberfläche', 'HPL') };
    expect(fanChoiceOf(config, DOORS)).toEqual({
      uses: { Typ: 'trennt', Breite: 'trennt', Höhe: 'trennt', Oberfläche: 'zulage' },
      base: { Oberfläche: 'HPL' },
    });
    expect(fanBasePatch(config, 'Oberfläche', null)).toEqual({ base: {} });
  });

  it('runs to an LV whose Zulage refers to the position of its own group', async () => {
    const files: Record<string, BlockFile[]> = { liste: [{ name: 'Tueren.csv', inhalt: DOORS_CSV }] };
    const context = {
      files: (id: string) => files[id]?.[0],
      rooms: [],
      openings: [],
      fixtures: [],
      existing: [],
      existingTitles: [],
      moduleKey: 'list2lv',
    } as unknown as RunnerContext;
    let wf: Workflow = {
      id: 'w',
      name: 't',
      blocks: [
        { id: 'liste', definition: 'liste', config: { listType: 'tueren' } },
        { id: 'list2lv', definition: 'list2lv', config: { uses: { Typ: 'trennt', Oberfläche: 'zulage' }, base: { Oberfläche: 'HPL' } } },
        { id: 'lv', definition: 'lv', config: {} },
      ],
      connections: [],
    };
    wf = connect(connect(wf, 'liste', 'list2lv'), 'list2lv', 'lv');
    const report = await runWorkflow(wf, buildRunners(context));
    expect(report.skipped).toEqual([]);
    const [lv] = (report.outputs.get('lv')?.lv ?? []) as GenerationResult[];
    const rows = lv?.positions.map((p) => [p.oz, p.source.shortText, p.source.quantity, p.kind ?? 'normal', lv.positions.find((q) => q.key === p.addOnTo)?.oz ?? '']);
    expect(rows).toEqual([
      ['1.01.0010', 'Außentür', 1, 'normal', ''],
      ['1.01.0020', 'Zulage Oberfläche Pulver statt HPL', 1, 'zulage', '1.01.0010'],
      ['1.01.0030', 'Innentür', 3, 'normal', ''],
      ['1.01.0040', 'Zulage Oberfläche Furnier statt HPL', 1, 'zulage', '1.01.0030'],
    ]);
  });
});

describe('„Listen → Positionen“: the Positionsvorlage in the config (KA6.3)', () => {
  it('keeps the Vorlage as parts; a part that is no text, field or unit is left out', () => {
    expect(templateOf({})).toBeUndefined();
    expect(templateOf({ template: ['Tür ', { field: 'Typ' }, ' ', { unit: 'Breite' }, { was: 'x' }, 7] })).toEqual([
      'Tür ',
      { field: 'Typ' },
      ' ',
      { unit: 'Breite' },
    ]);
    const vorlage = ['Tür ', { field: 'Typ' }];
    expect(fanChoiceOf({ uses: { Typ: 'trennt' }, template: vorlage }, DOORS)).toEqual({ uses: { Typ: 'trennt' }, template: vorlage });
  });

  it('writes the long text of every position from it', async () => {
    const files: Record<string, BlockFile[]> = { liste: [{ name: 'Tueren.csv', inhalt: DOORS_CSV }] };
    const context = { files: (id: string) => files[id]?.[0], rooms: [], openings: [], fixtures: [] } as unknown as RunnerContext;
    const wf: Workflow = connect(
      {
        id: 'w',
        name: 't',
        blocks: [
          { id: 'liste', definition: 'liste', config: { listType: 'tueren' } },
          {
            id: 'list2lv',
            definition: 'list2lv',
            config: { uses: { Typ: 'trennt' }, template: [{ field: 'Typ' }, ', ', { field: 'Breite' }, ' ', { unit: 'Breite' }, '\nOberfläche ', { field: 'Oberfläche' }] },
          },
        ],
        connections: [],
      },
      'liste',
      'list2lv',
    );
    const report = await runWorkflow(wf, buildRunners(context));
    const [result] = (report.outputs.get('list2lv')?.positions ?? []) as ProposalResult[];
    // The three Innentüren differ in width and surface: those lines say nothing true, they go.
    expect(result?.proposals.map((p) => p.longText)).toEqual(['Außentür, 1,26 m\nOberfläche Pulver', '']);
    expect(result?.warnings.filter((w) => w.kind === 'textUneinheitlich').map((w) => w.text)).toEqual([
      'Positionsvorlage: „Breite“ nicht einheitlich (1,01 1×, 0,885 2×) in 1 Position(en); dort nicht im Text: „[Typ], [Breite] [Einheit Breite]“',
      'Positionsvorlage: „Oberfläche“ nicht einheitlich (HPL 2×, Furnier 1×) in 1 Position(en); dort nicht im Text: „Oberfläche [Oberfläche]“',
    ]);
  });
});
