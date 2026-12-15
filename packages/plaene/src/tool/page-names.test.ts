import { describe, expect, it } from 'vitest';
import { readPlanList } from '../register/plan-list.js';
import { A3_BOX, TITLE_FIELDS, TITLE_SHEETS, titleBlockSet } from '../test-data/title-blocks.js';
import { planView } from '../view/content.js';
import type { PageRect } from './comment.js';
import { EMPTY_MARKINGS, type MarkingState } from './history.js';
import { readMarkingFile, writeMarkingFile } from './marking-file.js';
import {
  composePageName,
  editNameRow,
  type FieldRun,
  fieldRunsOfModel,
  fieldRunsOfPdfJs,
  fieldsOnPage,
  type NameFields,
  type NamePage,
  nameMisses,
  namedPlan,
  namesFromRows,
  NO_TEXT_ON_PAGE,
  type PageName,
  pageNameOf,
  PLAN_LIST_HEADINGS,
  planListName,
  planListRows,
  planListXlsx,
  proposeNames,
  rowsWithNames,
  sameSize,
  textInField,
  withNameField,
  withoutNameField,
  withPageNames,
} from './page-names.js';
import { deletePages, identityPlan, insertPages, movePages, type PagePlan, planMarkings, rotatePages } from './page-plan.js';

/*
 * Seiten benennen (PW11): reading the title block's fields on every page of one size, the proposal with its misses,
 * the planner's changes, the names in the marking state and the marking file, the names following their pages, and the
 * Planliste. The plans are invented: a fictional plan set written by the repository's own PDF writer
 * (`test-data/title-blocks.ts`) and read by the repository's own reader.
 */

const A3: PageRect = A3_BOX;
const FIELDS = TITLE_FIELDS;
const NAME_FIELDS: NameFields = { seite: 1, box: A3, ...FIELDS };

/** Each page as the viewer hands it in: its box and its runs, here from the own reader. */
async function pagesOf(bytes: Uint8Array, count: number): Promise<NamePage[]> {
  const out: NamePage[] = [];
  for (let i = 1; i <= count; i += 1) {
    const r = await planView(bytes, i);
    if (!r.ok) throw new Error(r.fehler);
    const [x0, y0, x1, y1] = r.ergebnis.sichtbar;
    out.push({ seite: i, box: { x0, y0, x1, y1 }, runs: fieldRunsOfModel(r.ergebnis) });
  }
  return out;
}

const run = (text: string, x: number, y: number, width: number, height = 10, angle = 0): FieldRun => ({
  text,
  x,
  y,
  dx: Math.cos((angle * Math.PI) / 180),
  dy: Math.sin((angle * Math.PI) / 180),
  width,
  height,
});

describe('the name of a page', () => {
  it('„<Plannummer> <Titel>“ and „ · Index <x>“ when there is one; whitespace collapsed; without number and title no name', () => {
    expect(composePageName({ plannummer: 'A-5-GR-EG-001', titel: 'Grundriss Erdgeschoss', index: 'a' })).toBe('A-5-GR-EG-001 Grundriss Erdgeschoss · Index a');
    expect(composePageName({ plannummer: ' A-301 ', titel: 'Schnitt\n A-A', index: '' })).toBe('A-301 Schnitt A-A');
    expect(composePageName({ plannummer: 'A-301', titel: null })).toBe('A-301');
    expect(composePageName({ titel: 'Ansicht Süd', index: 'b' })).toBe('Ansicht Süd · Index b');
    expect(composePageName({ index: 'b' })).toBe('');
    expect(composePageName({})).toBe('');
  });
});

describe('text inside a field', () => {
  const field: PageRect = { x0: 100, y0: 100, x1: 300, y1: 140 };

  it('joins the runs of a line by a space where there is a gap, the lines from top to bottom, and leaves out what lies outside', () => {
    const runs = [run('Erdgeschoss', 105, 105, 60), run('Grundriss', 105, 122, 50), run('Kita', 160, 122, 20), run('Planinhalt', 105, 150, 50), run('A-101', 400, 105, 30)];
    expect(textInField(runs, field)).toBe('Grundriss Kita Erdgeschoss');
    // a word split into two runs without a gap stays one word
    expect(textInField([run('Grund', 105, 110, 25), run('riss', 130, 110, 20)], field)).toBe('Grundriss');
    // a run that crosses the field's edge gives only its characters inside
    expect(textInField([run('ABCDEFGHIJ', 250, 110, 100)], field)).toBe('ABCDE');
    expect(textInField([], field)).toBe('');
    expect(textInField([run('   ', 105, 110, 15)], field)).toBe('');
  });

  it('reads text turned by 90° in its own direction: lines from its top, each from its start', () => {
    const turned = [run('A-101', 120, 105, 30, 10, 90), run('Blatt', 135, 105, 25, 10, 90)];
    // turned 90° counter-clockwise: the text's top lies to the left, so the run further left is the first line
    expect(textInField(turned, { x0: 100, y0: 100, x1: 160, y1: 160 })).toBe('A-101 Blatt');
  });

  it('takes pdf.js’s text items in any direction', () => {
    const runs = fieldRunsOfPdfJs([
      { str: 'A-101', transform: [12, 0, 0, 12, 905, 46], width: 33, height: 12 },
      { str: 'Schnitt', transform: [0, 11, -11, 0, 300, 400], width: 35, height: 11 },
      { str: '', transform: [12, 0, 0, 12, 1, 1], width: 0 },
      { str: 'ohne Lage' },
    ]);
    expect(runs).toHaveLength(2);
    expect(runs[0]).toMatchObject({ text: 'A-101', x: 905, y: 46, dx: 1, dy: 0, width: 33, height: 12 });
    expect(runs[1]?.dx).toBeCloseTo(0);
    expect(runs[1]?.dy).toBeCloseTo(1);
    expect(textInField(runs, FIELDS.plannummer)).toBe('A-101');
  });
});

describe('the proposal: the fields read on every page of their size', () => {
  it('names the pages whose fields have text; misses one by one: an empty field, another size, a page without text', async () => {
    const rows = proposeNames(await pagesOf(titleBlockSet(), TITLE_SHEETS.length), NAME_FIELDS);
    if (!rows) throw new Error('no proposal');
    expect(rows.map((r) => [r.seite, r.plannummer, r.titel, r.index, r.name])).toEqual([
      [1, 'A-101', 'Grundriss Erdgeschoss', 'c', 'A-101 Grundriss Erdgeschoss · Index c'],
      [2, 'A-102', 'Grundriss Obergeschoss', 'a', 'A-102 Grundriss Obergeschoss · Index a'],
      // an empty Index field is no miss
      [3, 'A-301', 'Schnitt A-A', '', 'A-301 Schnitt A-A'],
      // never a guessed name
      [4, '', 'Ansicht Süd', 'b', ''],
      [5, '', '', '', ''],
      [6, '', '', '', ''],
    ]);
    expect(rows.slice(0, 3).every((r) => r.problem === null)).toBe(true);
    expect(nameMisses(rows)).toEqual([
      'Seite 4: kein Text im Feld „Plannummer“.',
      'Seite 5: andere Seitengröße (210 × 297 mm statt 420 × 297 mm); nicht gelesen.',
      `Seite 6: ${NO_TEXT_ON_PAGE}`,
    ]);
    expect(NO_TEXT_ON_PAGE).toBe('Die Seite hat keinen Text; ein Scan lässt sich erst nach der Texterkennung lesen.');
  });

  it('both needed fields empty are named together; a page not read says so; without a Plannummer and a Titel field nothing is read', () => {
    const empty: NamePage = { seite: 1, box: A3, runs: [run('Lageplan', 30, 790, 80)] };
    const rows = proposeNames([empty, { seite: 2, box: null, runs: null }], NAME_FIELDS);
    expect(rows?.map((r) => r.problem)).toEqual(['kein Text in den Feldern „Plannummer“ und „Titel“.', 'die Seite ließ sich nicht lesen.']);
    expect(proposeNames([empty], { seite: 1, box: A3, plannummer: FIELDS.plannummer })).toBeNull();
    expect(proposeNames([empty], undefined)).toBeNull();
  });

  it('a page whose box starts elsewhere has its fields moved with it; the same size within two points', () => {
    const moved: PageRect = { x0: 10, y0: 20, x1: 1200, y1: 862 };
    expect(fieldsOnPage(NAME_FIELDS, moved)?.plannummer).toEqual({ x0: 910, y0: 60, x1: 1160, y1: 82 });
    expect(sameSize(A3, { x0: 0, y0: 0, x1: 1191.5, y1: 841 })).toBe(true);
    expect(sameSize(A3, { x0: 0, y0: 0, x1: 842, y1: 1190 })).toBe(false);
    expect(fieldsOnPage(NAME_FIELDS, { x0: 0, y0: 0, x1: 595, y1: 842 })).toBeNull();
    const rows = proposeNames([{ seite: 1, box: moved, runs: [run('A-110', 915, 66, 33, 12), run('Dach', 915, 106, 24, 11)] }], NAME_FIELDS);
    expect(rows?.[0]?.name).toBe('A-110 Dach');
  });
});

describe('the planner confirms or changes the list', () => {
  const rows = () => proposeNames([{ seite: 1, box: A3, runs: [run('A-101', 905, 46, 33, 12), run('Grundriss EG', 905, 96, 60, 11)] }, { seite: 2, box: A3, runs: [run('Ansicht', 905, 96, 40, 11)] }], NAME_FIELDS) ?? [];

  it('a changed part changes the name, a name typed by hand stays until it is emptied', () => {
    const [first, second] = rows();
    if (!first || !second) throw new Error('rows');
    expect(editNameRow(first, 'index', 'd').name).toBe('A-101 Grundriss EG · Index d');
    // the missing Plannummer typed by the planner: now the page has a name
    expect(editNameRow(second, 'plannummer', 'A-401').name).toBe('A-401 Ansicht');
    const typed = editNameRow(first, 'name', 'Erdgeschoss (Werkplan)');
    expect(typed).toMatchObject({ name: 'Erdgeschoss (Werkplan)', byHand: true });
    expect(editNameRow(typed, 'titel', 'Grundriss Erdgeschoss').name).toBe('Erdgeschoss (Werkplan)');
    expect(editNameRow(typed, 'name', '').byHand).toBe(false);
  });

  it('the names the rows give: only rows with a name, with their parts; names applied before come back into the rows', () => {
    const names = namesFromRows(rows());
    expect(names).toEqual([{ seite: 1, name: 'A-101 Grundriss EG', plannummer: 'A-101', titel: 'Grundriss EG' }]);
    const kept = rowsWithNames(rows(), [{ seite: 2, name: 'Ansicht Nord', titel: 'Ansicht Nord' }]);
    expect(kept.map((r) => [r.name, r.byHand, r.problem])).toEqual([
      ['A-101 Grundriss EG', false, null],
      ['Ansicht Nord', false, 'kein Text im Feld „Plannummer“.'],
    ]);
    expect(rowsWithNames(rows(), [{ seite: 1, name: 'Mein Name', plannummer: 'A-101' }])[0]).toMatchObject({ name: 'Mein Name', titel: '', byHand: true });
  });
});

describe('names and fields in the marking state', () => {
  it('one name per page, in page order; none removes them; a field of another size drops the fields before', () => {
    const named = withPageNames(EMPTY_MARKINGS, [
      { seite: 3, name: 'A-301 Schnitt' },
      { seite: 1, name: 'A-101 Grundriss' },
      { seite: 1, name: 'doppelt' },
      { seite: 2, name: '  ' },
    ]);
    expect(named.pageNames?.map((n) => [n.seite, n.name])).toEqual([
      [1, 'A-101 Grundriss'],
      [3, 'A-301 Schnitt'],
    ]);
    expect(pageNameOf(named, 3)).toBe('A-301 Schnitt');
    expect(pageNameOf(named, 2)).toBeNull();
    expect('pageNames' in withPageNames(named, [])).toBe(false);
    expect(withPageNames(EMPTY_MARKINGS, [])).toBe(EMPTY_MARKINGS);

    let s = withNameField(EMPTY_MARKINGS, 'plannummer', { x0: 1150, y0: 62, x1: 900, y1: 40 }, 2, A3);
    s = withNameField(s, 'titel', FIELDS.titel, 2, A3);
    expect(s.nameFields).toEqual({ seite: 2, box: A3, plannummer: FIELDS.plannummer, titel: FIELDS.titel });
    // the fields drawn on a page of another size start anew
    const a4 = withNameField(s, 'plannummer', { x0: 400, y0: 30, x1: 580, y1: 50 }, 5, { x0: 0, y0: 0, x1: 595, y1: 842 });
    expect(a4.nameFields).toEqual({ seite: 5, box: { x0: 0, y0: 0, x1: 595, y1: 842 }, plannummer: { x0: 400, y0: 30, x1: 580, y1: 50 } });
    expect(withoutNameField(s, 'titel').nameFields).toEqual({ seite: 2, box: A3, plannummer: FIELDS.plannummer });
    expect(withoutNameField(s, 'index')).toBe(s);
    expect('nameFields' in withoutNameField(withoutNameField(s, 'titel'), 'plannummer')).toBe(false);
  });
});

describe('the marking file, version 4: pageNames and nameFields', () => {
  const state: MarkingState = {
    ...EMPTY_MARKINGS,
    pageNames: [
      { seite: 1, name: 'A-101 Grundriss Erdgeschoss · Index c', plannummer: 'A-101', titel: 'Grundriss Erdgeschoss', index: 'c' },
      { seite: 4, name: 'Ansicht Süd (von Hand)' },
    ],
    nameFields: NAME_FIELDS,
  };
  const file = { pdf: { name: 'Plansatz.pdf', pages: 6 }, state };

  it('go through writing and reading unchanged, in English keys', () => {
    const text = writeMarkingFile(file);
    const json = JSON.parse(text);
    expect(json.version).toBe(4);
    expect(json.pageNames).toEqual([
      { page: 1, name: 'A-101 Grundriss Erdgeschoss · Index c', number: 'A-101', title: 'Grundriss Erdgeschoss', index: 'c' },
      { page: 4, name: 'Ansicht Süd (von Hand)' },
    ]);
    expect(json.nameFields).toEqual({ page: 1, box: [0, 0, 1190, 842], number: [900, 40, 1150, 62], title: [900, 68, 1150, 112], index: [1100, 118, 1150, 140] });
    const r = readMarkingFile(text);
    if (!r.ok) throw new Error(r.reason);
    expect(r.file.state.pageNames).toEqual(state.pageNames);
    expect(r.file.state.nameFields).toEqual(state.nameFields);
    expect(writeMarkingFile(r.file)).toBe(text);
    // a file without names writes neither key
    expect(writeMarkingFile({ ...file, state: EMPTY_MARKINGS })).not.toMatch(/pageNames|nameFields/);
  });

  it('a file of version 3 or older carrying them is refused, as is a name that is empty or twice on a page, a field without area or none at all', () => {
    const json = JSON.parse(writeMarkingFile(file));
    const read = (change: Record<string, unknown>) => readMarkingFile(JSON.stringify({ ...json, ...change }));
    expect(read({ version: 3 })).toEqual({ ok: false, reason: 'Die Datei: „pageNames“ gibt es erst ab Fassung 4, die Datei hat Fassung 3.' });
    expect(read({ version: 2, pageNames: undefined })).toEqual({ ok: false, reason: 'Die Datei: „nameFields“ gibt es erst ab Fassung 4, die Datei hat Fassung 2.' });
    expect(read({ pageNames: [{ page: 1, name: ' ' }] })).toEqual({ ok: false, reason: 'Seitenname 1: der Name ist leer.' });
    expect(read({ pageNames: [{ page: 2, name: 'a' }, { page: 2, name: 'b' }] })).toEqual({ ok: false, reason: 'Seite 2 hat zwei Namen.' });
    expect(read({ pageNames: [{ page: 0, name: 'a' }] }).ok).toBe(false);
    expect(read({ pageNames: [{ page: 1, name: 'a', number: 7 }] })).toEqual({ ok: false, reason: 'Seitenname 1: „number“ ist kein Text.' });
    expect(read({ nameFields: { page: 1, box: [0, 0, 1190, 842], number: [900, 40, 900, 62] } })).toEqual({ ok: false, reason: '„nameFields“: das Feld „Plannummer“ hat keine Fläche.' });
    expect(read({ nameFields: { page: 1, box: [0, 0, 1190, 842] } })).toEqual({ ok: false, reason: '„nameFields“ nennt kein Feld.' });
    expect(read({ nameFields: { page: 1, box: [0, 0, 0, 0], title: [900, 68, 1150, 112] } })).toEqual({ ok: false, reason: '„nameFields“: die Seite hat keine Fläche.' });
  });
});

describe('the names follow their pages through „Seiten bearbeiten“', () => {
  const own: MarkingState = withPageNames(EMPTY_MARKINGS, [
    { seite: 1, name: 'A-101 Grundriss EG' },
    { seite: 2, name: 'A-102 Grundriss OG' },
    { seite: 3, name: 'A-301 Schnitt' },
  ]);
  const other: MarkingState = withPageNames(EMPTY_MARKINGS, [{ seite: 2, name: 'B-202 Ansicht Ost' }]);
  const sources = [
    { id: 'a', name: 'Plansatz.pdf', state: { ...own, nameFields: NAME_FIELDS } },
    { id: 'b', name: 'Ansichten.pdf', state: other },
  ];
  const names = (plan: PagePlan) => namedPlan(plan, sources).map((p) => p.name ?? null);

  it('turned, moved, deleted, with another PDF’s pages inserted: each page keeps its own name', () => {
    const three = identityPlan('a', 3);
    expect(names(three)).toEqual(['A-101 Grundriss EG', 'A-102 Grundriss OG', 'A-301 Schnitt']);
    expect(names(rotatePages(three, [1], 90))).toEqual(['A-101 Grundriss EG', 'A-102 Grundriss OG', 'A-301 Schnitt']);
    expect(names(movePages(three, [2], 0).plan)).toEqual(['A-301 Schnitt', 'A-101 Grundriss EG', 'A-102 Grundriss OG']);
    expect(names(deletePages(three, [0]))).toEqual(['A-102 Grundriss OG', 'A-301 Schnitt']);
    expect(names(insertPages(three, 1, identityPlan('b', 2)))).toEqual(['A-101 Grundriss EG', null, 'B-202 Ansicht Ost', 'A-102 Grundriss OG', 'A-301 Schnitt']);
    // a name the plan carries itself stays; a plan without names comes back as it was
    const carried: PagePlan = [{ doc: 'a', page: 1, turn: 0, name: 'Eigener Name' }];
    expect(names(carried)).toEqual(['Eigener Name']);
    const bare = identityPlan('c', 2);
    expect(namedPlan(bare, sources)).toBe(bare);
  });

  it('the new marking file has the names on the pages’ new numbers and the fields of the first document', () => {
    const plan = insertPages(deletePages(movePages(identityPlan('a', 3), [2], 0).plan, [2]), 1, identityPlan('b', 2));
    // a3, b1, b2, a1 (a2 deleted)
    const r = planMarkings(plan, sources, 'Plansatz_bearbeitet.pdf');
    expect(r.state.pageNames).toEqual([
      { seite: 1, name: 'A-301 Schnitt' },
      { seite: 3, name: 'B-202 Ansicht Ost' },
      { seite: 4, name: 'A-101 Grundriss EG' },
    ]);
    // the fields were drawn on a's page 1, now page 4
    expect(r.state.nameFields).toEqual({ ...NAME_FIELDS, seite: 4 });
    expect(planMarkings(identityPlan('b', 1), sources, 'x.pdf').state.pageNames).toBeUndefined();
  });
});

describe('the Planliste (Excel)', () => {
  const names: PageName[] = [
    { seite: 3, name: 'A-301 Schnitt A-A', plannummer: 'A-301', titel: 'Schnitt A-A' },
    { seite: 1, name: 'A-101 Grundriss Erdgeschoss · Index c', plannummer: 'A-101', titel: 'Grundriss Erdgeschoss', index: 'c' },
  ];

  it('one row per named page in page order, what is not known stays empty', () => {
    expect(PLAN_LIST_HEADINGS).toEqual(['Plannummer', 'Index', 'Titel', 'Seite', 'Seitenname', 'Datei']);
    expect(planListRows(names, 'Plansatz.pdf')).toEqual([
      ['A-101', 'c', 'Grundriss Erdgeschoss', 1, 'A-101 Grundriss Erdgeschoss · Index c', 'Plansatz.pdf'],
      ['A-301', null, 'Schnitt A-A', 3, 'A-301 Schnitt A-A', 'Plansatz.pdf'],
    ]);
    expect(planListName('Plansatz.pdf')).toBe('Plansatz_Planliste.xlsx');
  });

  it('reads back as a Planliste of the register (Plannummer, Index, Titel), so the register can compare with it', async () => {
    const r = await readPlanList(planListXlsx(names, 'Plansatz.pdf'), 'Plansatz_Planliste.xlsx');
    if (!r.ok) throw new Error(r.fehler);
    expect(r.ergebnis.zeilen.map((z) => [z.plannummer, z.index, z.titel])).toEqual([
      ['A-101', 'c', 'Grundriss Erdgeschoss'],
      ['A-301', null, 'Schnitt A-A'],
    ]);
  });
});
