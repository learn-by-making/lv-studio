import { EMPTY_MARKINGS, readMarkingFile, withPageNames } from '@lv-studio/plaene';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readLabelsJs, readOutlineJs } from '@lv-studio/pdf-aendern/test-support';
import { TITLE_FIELDS, titleBlockSet } from '../../../../../packages/plaene/src/test-data/title-blocks.js';
import { BARE } from '../../controls/test-design.js';
import { saveMarkings, savePagesAs } from './file.js';
import { PlanDesk, type PlanSession } from './session.js';

/*
 * „Seiten benennen“ (PW11) end to end through the session: the three fields drawn by their corners (one undo step
 * each), the pages read with pdf.js (the reader the tool shows with), the proposal changed and applied, the names in
 * the marking file, the names following their pages through „Seiten bearbeiten“ into the new PDF's bookmarks and page
 * labels (read back with pdf.js), and a reading again on the written PDF. The plan set is invented.
 */

vi.mock('../../pdf-display.js', () => ({
  openPdf: async (bytes: Uint8Array) => (await import('pdfjs-dist/legacy/build/pdf.mjs')).getDocument({ data: bytes.slice(), verbosity: 0 }).promise,
}));
const handed = vi.hoisted(() => [] as { name: string; content: Uint8Array | string }[]);
vi.mock('../../controls/download.js', () => ({ download: (name: string, content: Uint8Array | string) => handed.push({ name, content }) }));

afterEach(() => {
  handed.length = 0;
});

const words = BARE.texts.planviewer;
/* pdf.js (with its fake worker) opens the file and reads the text of every page: alone in well under 1 s, under the full parallel run not, so each wait gets 30 s. */
const T_OUT = { timeout: 30000 };

async function opened(desk: PlanDesk, name: string, bytes: Uint8Array): Promise<PlanSession> {
  const s = desk.open(name, bytes);
  s.open();
  await vi.waitFor(() => expect(s.get().doc).not.toBeNull(), T_OUT);
  return s;
}

/** Draw the three fields of the title block on the page shown, as two clicks each. */
async function drawFields(s: PlanSession, index = true): Promise<void> {
  const f = TITLE_FIELDS;
  for (const r of index ? [f.plannummer, f.titel, f.index] : [f.plannummer, f.titel]) {
    await s.nameCorner({ x: r.x1, y: r.y1 });
    await s.nameCorner({ x: r.x0, y: r.y0 });
  }
  if (!index) await s.skipIndex();
}

const rowsOf = (s: PlanSession) => (s.get().naming?.rows ?? []).map((r) => [r.seite, r.name, r.problem]);
const handedFile = (suffix: string, i = 0) => handed.filter((h) => h.name.endsWith(suffix))[i]?.content;

describe('Seiten benennen: fields, the reading, the list, the names', () => {
  it('three fields one after the other (each one undo step), then every page read; the misses named; a change, „Übernehmen“, undo', async () => {
    const desk = new PlanDesk();
    const s = await opened(desk, 'Plansatz.pdf', titleBlockSet());
    s.startNaming();
    expect(s.get().naming?.step).toBe('plannummer');
    await s.nameCorner({ x: 1150, y: 62 });
    expect(s.get().naming?.corner).toEqual({ x: 1150, y: 62 });
    // two clicks on one spot are no field: the corner is let go, the field asked again
    await s.nameCorner({ x: 1150, y: 62 });
    expect(s.get().naming).toMatchObject({ step: 'plannummer', corner: null });
    expect(s.markings.nameFields).toBeUndefined();
    await drawFields(s);
    expect(s.markings.nameFields).toEqual({ seite: 1, box: { x0: 0, y0: 0, x1: 1190, y1: 842 }, ...TITLE_FIELDS });
    expect(s.get().naming?.step).toBe('liste');
    expect(rowsOf(s)).toEqual([
      [1, 'A-101 Grundriss Erdgeschoss · Index c', null],
      [2, 'A-102 Grundriss Obergeschoss · Index a', null],
      [3, 'A-301 Schnitt A-A', null],
      [4, '', 'kein Text im Feld „Plannummer“.'],
      [5, '', 'andere Seitengröße (210 × 297 mm statt 420 × 297 mm); nicht gelesen.'],
      [6, '', 'Die Seite hat keinen Text; ein Scan lässt sich erst nach der Texterkennung lesen.'],
    ]);
    // the planner types the missing Plannummer; the name follows
    s.editNameRow(4, 'plannummer', 'A-401');
    expect(s.get().naming?.rows?.[3]?.name).toBe('A-401 Ansicht Süd · Index b');
    expect(s.pageNames).toEqual([]);
    expect(s.applyNames()).toBe(4);
    expect(s.pageNames.map((n) => [n.seite, n.name])).toEqual([
      [1, 'A-101 Grundriss Erdgeschoss · Index c'],
      [2, 'A-102 Grundriss Obergeschoss · Index a'],
      [3, 'A-301 Schnitt A-A'],
      [4, 'A-401 Ansicht Süd · Index b'],
    ]);
    // undo takes the names back, then the fields one by one
    s.undo();
    expect(s.pageNames).toEqual([]);
    s.undo();
    expect(s.markings.nameFields?.index).toBeUndefined();
    expect(s.markings.nameFields?.titel).toEqual(TITLE_FIELDS.titel);
    s.redo();
    s.redo();
    expect(s.pageNames).toHaveLength(4);
    // „Namen entfernen“ is one step too
    s.removeNames();
    expect(s.pageNames).toEqual([]);
    s.undo();
    expect(s.pageNames).toHaveLength(4);
  });

  it('without an Index field the names are Plannummer and Titel; the marking file carries names and fields; opened again the list starts with them', async () => {
    const desk = new PlanDesk();
    const s = await opened(desk, 'Plansatz.pdf', titleBlockSet());
    s.startNaming();
    await drawFields(s, false);
    expect(s.markings.nameFields?.index).toBeUndefined();
    expect(rowsOf(s)[0]).toEqual([1, 'A-101 Grundriss Erdgeschoss', null]);
    s.editNameRow(2, 'name', 'Obergeschoss (von Hand)');
    s.applyNames();
    saveMarkings(s, words);
    const file = readMarkingFile(handedFile('.markierungen.json') as string);
    if (!file.ok) throw new Error(file.reason);
    expect(file.file.state.pageNames?.map((n) => n.name)).toEqual(['A-101 Grundriss Erdgeschoss', 'Obergeschoss (von Hand)', 'A-301 Schnitt A-A']);
    expect(file.file.state.nameFields).toEqual({ seite: 1, box: { x0: 0, y0: 0, x1: 1190, y1: 842 }, plannummer: TITLE_FIELDS.plannummer, titel: TITLE_FIELDS.titel });
    // the same PDF with this marking file: „Seiten benennen“ goes straight to the list, the names typed by hand kept
    const again = desk.open('Plansatz.pdf', titleBlockSet(), file.file.state);
    again.open();
    await vi.waitFor(() => expect(again.get().doc).not.toBeNull(), T_OUT);
    again.startNaming();
    expect(again.get().naming?.step).toBe('liste');
    await vi.waitFor(() => expect(again.get().naming?.rows).not.toBeNull(), T_OUT);
    expect(again.get().naming?.rows?.[1]).toMatchObject({ name: 'Obergeschoss (von Hand)', byHand: true });
    // „Erneut lesen“: the reading alone
    await again.readNames(true);
    expect(again.get().naming?.rows?.[1]).toMatchObject({ name: 'A-102 Grundriss Obergeschoss', byHand: false });
  });
});

describe('the names follow their pages into the new PDF', () => {
  it('moved and deleted pages: bookmarks and page labels of the new PDF are the names on the new pages; the new marking file has them too', async () => {
    const desk = new PlanDesk();
    const s = await opened(desk, 'Plansatz.pdf', titleBlockSet());
    s.startNaming();
    await drawFields(s);
    s.editNameRow(4, 'plannummer', 'A-401');
    s.applyNames();
    // page 3 to the front, the A4 sheet (page 5) out: 3, 1, 2, 4, 6
    s.choosePages([2]);
    s.movePagesTo(0);
    s.choosePages([4]);
    s.deletePages();
    expect(s.pagePlan.map((p) => p.page)).toEqual([3, 1, 2, 4, 6]);
    const r = await savePagesAs(s, words.pagesEdit);
    expect(r.said).toContain('Lesezeichen aus den Seitennamen: 4.');
    const pdf = handedFile('.pdf') as Uint8Array;
    expect((await readOutlineJs(pdf)).map((o) => [o.title, o.page])).toEqual([
      ['A-301 Schnitt A-A', 1],
      ['A-101 Grundriss Erdgeschoss · Index c', 2],
      ['A-102 Grundriss Obergeschoss · Index a', 3],
      ['A-401 Ansicht Süd · Index b', 4],
    ]);
    // the page without a name is labelled by its number
    expect(await readLabelsJs(pdf)).toEqual(['A-301 Schnitt A-A', 'A-101 Grundriss Erdgeschoss · Index c', 'A-102 Grundriss Obergeschoss · Index a', 'A-401 Ansicht Süd · Index b', '5']);
    const file = readMarkingFile(handedFile('.markierungen.json') as string);
    if (!file.ok) throw new Error(file.reason);
    expect(file.file.state.pageNames?.map((n) => [n.seite, n.name])).toEqual([
      [1, 'A-301 Schnitt A-A'],
      [2, 'A-101 Grundriss Erdgeschoss · Index c'],
      [3, 'A-102 Grundriss Obergeschoss · Index a'],
      [4, 'A-401 Ansicht Süd · Index b'],
    ]);
    expect(file.file.state.nameFields?.seite).toBe(2);

    // the result opened: its fields read again on its five pages (the names applied stay in the list)
    const result = r.written;
    if (!result) throw new Error('nichts geschrieben');
    const shown = desk.open(result.name, result.bytes, result.markings);
    shown.open();
    await vi.waitFor(() => expect(shown.get().doc).not.toBeNull(), T_OUT);
    shown.startNaming();
    await vi.waitFor(() => expect(shown.get().naming?.rows).not.toBeNull(), T_OUT);
    expect(rowsOf(shown).map((x) => x[1])).toEqual(['A-301 Schnitt A-A', 'A-101 Grundriss Erdgeschoss · Index c', 'A-102 Grundriss Obergeschoss · Index a', 'A-401 Ansicht Süd · Index b', '']);
    await shown.readNames(true);
    expect(rowsOf(shown)[3]).toEqual([4, '', 'kein Text im Feld „Plannummer“.']);
  });

  it('only names, no page changed: „Speichern als …“ still writes them; the pages of another PDF inserted bring their own names', async () => {
    const desk = new PlanDesk();
    const s = await opened(desk, 'Plansatz.pdf', titleBlockSet());
    s.replace(withPageNames(EMPTY_MARKINGS, [{ seite: 1, name: 'A-101 Grundriss' }, { seite: 3, name: 'A-301 Schnitt' }]));
    expect(s.get().history.present.pagePlan).toBeUndefined();
    await savePagesAs(s, words.pagesEdit);
    const pdf = handedFile('.pdf') as Uint8Array;
    expect((await readOutlineJs(pdf)).map((o) => [o.title, o.page])).toEqual([
      ['A-101 Grundriss', 1],
      ['A-301 Schnitt', 3],
    ]);
    expect(await readLabelsJs(pdf)).toEqual(['A-101 Grundriss', '2', 'A-301 Schnitt', '4', '5', '6']);

    handed.length = 0;
    const other = await opened(desk, 'Ansichten.pdf', titleBlockSet([{ number: 'B-201', title: ['Ansicht Nord'] }]));
    other.replace(withPageNames(EMPTY_MARKINGS, [{ seite: 1, name: 'B-201 Ansicht Nord' }]));
    s.insertDocuments([other.id], 1);
    await savePagesAs(s, words.pagesEdit);
    expect((await readOutlineJs(handedFile('.pdf') as Uint8Array)).map((o) => [o.title, o.page])).toEqual([
      ['A-101 Grundriss', 1],
      ['B-201 Ansicht Nord', 2],
      ['A-301 Schnitt', 4],
    ]);
  });
});
