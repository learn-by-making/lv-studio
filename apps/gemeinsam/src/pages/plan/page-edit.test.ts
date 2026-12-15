import { type Markup, planView, readMarkingFile, type Segment } from '@lv-studio/plaene';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { planPdf, planSet, readLinksJs, readOutlineJs, readPagesJs } from '@lv-studio/pdf-aendern/test-support';
import { BARE } from '../../controls/test-design.js';
import { bookmarkCuts, extractChosenPages, savePagesAs, splitPagesAtBookmarks, splitPagesEvery } from './file.js';
import { PlanDesk, type PlanSession } from './session.js';

/*
 * PW10 end to end, as the window „Seiten“ does it: the working copy is changed through the session (one undo step
 * each), written as a new PDF with pdf-aendern, read back with pdf.js (the reader the tool shows with) and with the
 * tool's own vector model (what it measures on), and the marking file written beside it is read back. All plans are
 * fictional.
 */

// pdf.js (legacy build, no worker of its own) as the session's reader: outline and pages are real
vi.mock('../../pdf-display.js', () => ({
  openPdf: async (bytes: Uint8Array) => (await import('pdfjs-dist/legacy/build/pdf.mjs')).getDocument({ data: bytes.slice(), verbosity: 0 }).promise,
}));
const handed = vi.hoisted(() => [] as { name: string; content: Uint8Array | string }[]);
vi.mock('../../controls/download.js', () => ({ download: (name: string, content: Uint8Array | string) => handed.push({ name, content }) }));

afterEach(() => {
  handed.length = 0;
});

const words = BARE.texts.planviewer.pagesEdit;
/* pdf.js (with its fake worker) opens the file and reads its outline: alone in well under 1 s, under the full parallel run not, so each wait gets 30 s. */
const T_OUT = { timeout: 30000 };

async function opened(desk: PlanDesk, name: string, bytes: Uint8Array): Promise<PlanSession> {
  const s = desk.open(name, bytes);
  s.open();
  await vi.waitFor(() => expect(s.get().doc).not.toBeNull(), T_OUT);
  return s;
}

/** Four fictional sheets with an outline „Grundriss“ → 1, „Schnitt“ → 3 and a link on page 1 to page 1. */
const plans = planSet;

const line = (id: string, seite: number, a: { x: number; y: number }, b: { x: number; y: number }): Markup => ({ id, seite, art: 'strecke', punkte: [a, b], fang: ['endpunkt', 'endpunkt'], bezeichnung: `Wand ${id}`, notiz: '' });

/** The line segments of a page's vector model, as from–to pairs. */
async function segments(bytes: Uint8Array, page: number): Promise<{ von: { x: number; y: number }; bis: { x: number; y: number } }[]> {
  const r = await planView(bytes, page);
  if (!r.ok) throw new Error(r.fehler);
  return r.ergebnis.pfade.flatMap((p) => p.teilpfade.flatMap((t) => t.segmente.filter((s): s is Extract<Segment, { art: 'linie' }> => s.art === 'linie')));
}
const near = (a: { x: number; y: number }, b: { x: number; y: number }) => Math.hypot(a.x - b.x, a.y - b.y) < 0.01;
const onSegment = (segs: { von: { x: number; y: number }; bis: { x: number; y: number } }[], m: Markup) =>
  segs.some((s) => (near(s.von, m.punkte[0] as never) && near(s.bis, m.punkte[1] as never)) || (near(s.bis, m.punkte[0] as never) && near(s.von, m.punkte[1] as never)));

const handedPdf = (i = 0) => handed.filter((h) => h.name.endsWith('.pdf'))[i]?.content as Uint8Array;
const handedMarkings = (i = 0) => {
  const r = readMarkingFile(handed.filter((h) => h.name.endsWith('.markierungen.json'))[i]?.content as string);
  if (!r.ok) throw new Error(r.reason);
  return r.file;
};

describe('Seiten bearbeiten: the working copy written, with its markings', () => {
  it('turn: a marking on a turned page lies on the same drawn line in the new PDF; /Rotate turned, points unchanged', async () => {
    const desk = new PlanDesk();
    const bytes = await plans();
    const s = await opened(desk, 'Plansatz.pdf', bytes);
    // a marking on the outline of page 2, set on its drawn line (from the vector model the tool snaps to)
    const seg = (await segments(bytes, 2))[0];
    if (!seg) throw new Error('keine Linie');
    s.add(line('m1', 2, seg.von, seg.bis));
    s.choosePages([1]);
    s.turnPages(90);
    s.movePagesTo(0); // page 2 first
    const r = await savePagesAs(s, words);
    expect(r.said).toContain('Plansatz_bearbeitet.pdf gespeichert');
    const out = handedPdf();
    const pages = await readPagesJs(out);
    expect(pages.map((p) => p.rotate)).toEqual([90, 0, 0, 0]);
    const file = handedMarkings();
    expect(file.pdf).toEqual({ name: 'Plansatz_bearbeitet.pdf', pages: 4 });
    const m = file.state.markups[0] as Markup;
    expect(m.seite).toBe(1);
    expect(m.punkte).toEqual([seg.von, seg.bis]);
    // the new page 1's vector model: the same line, and the turn is the page's (the view turns it, not the points)
    expect(onSegment(await segments(out, 1), m)).toBe(true);
    const model = await planView(out, 1);
    expect(model.ok && model.ergebnis.drehung).toBe(90);
    // the original bytes the session holds are untouched
    expect(s.bytes).toEqual(bytes);
  });

  it('delete: the planner is told what goes; undo brings the page back, redo takes it again; the file says what was left out', async () => {
    const s = await opened(new PlanDesk(), 'Plansatz.pdf', await plans());
    s.add(line('m1', 1, { x: 1, y: 1 }, { x: 2, y: 2 }));
    s.add(line('m2', 3, { x: 1, y: 1 }, { x: 2, y: 2 }));
    s.add(line('m3', 3, { x: 3, y: 3 }, { x: 4, y: 4 }));
    s.choosePages([2]);
    expect(s.leavingWithPages()).toMatchObject({ markups: 2 });
    expect(words.deleteAsk(1, words.items(s.leavingWithPages()))).toBe('Auf der gewählten Seite stehen 2 Markierungen. Sie kommen nicht in die neue PDF; Rückgängig holt die Seiten mit ihnen zurück. Löschen?');
    s.deletePages();
    expect(s.pagePlan.map((p) => p.page)).toEqual([1, 2, 4]);
    // the markings stay in the session (the open PDF is unchanged); undo and redo act on the working copy
    expect(s.markings.markups).toHaveLength(3);
    s.undo();
    expect(s.pagePlan.map((p) => p.page)).toEqual([1, 2, 3, 4]);
    s.redo();
    expect(s.pagePlan.map((p) => p.page)).toEqual([1, 2, 4]);
    const r = await savePagesAs(s, words);
    expect(r.said).toContain('Nicht in der neuen Markierungsdatei, weil ihre Seite fehlt: 2 Markierungen.');
    expect((await readPagesJs(handedPdf())).length).toBe(3);
    expect(handedMarkings().state.markups.map((m) => [m.id, m.seite])).toEqual([['m1', 1]]);
    // „Schnitt“ opened page 3, which is gone: said, not hidden
    expect(r.said).toContain('Lesezeichen: 1 übernommen, 1 entfallen mit ihrer Seite.');
    expect(await readOutlineJs(handedPdf())).toEqual([{ title: 'Grundriss', page: 1, items: [] }]);
  });

  it('move: pages and their markings in the new order; the link follows its page', async () => {
    const s = await opened(new PlanDesk(), 'Plansatz.pdf', await plans());
    s.add(line('m1', 1, { x: 1, y: 1 }, { x: 2, y: 2 }));
    s.add(line('m4', 4, { x: 1, y: 1 }, { x: 2, y: 2 }));
    s.choosePages([0]);
    s.nudgePages(1);
    s.nudgePages(1);
    expect(s.pagePlan.map((p) => p.page)).toEqual([2, 3, 1, 4]);
    expect(s.get().pageSelection).toEqual([2]);
    const r = await savePagesAs(s, words);
    const out = handedPdf();
    expect((await readPagesJs(out)).map((p) => p.text.match(/Blatt \d/)?.[0])).toEqual(['Blatt 2', 'Blatt 1', 'Blatt 1', 'Blatt 2']);
    expect(handedMarkings().state.markups.map((m) => [m.id, m.seite])).toEqual([
      ['m1', 3],
      ['m4', 4],
    ]);
    // the link (on page 1, to page 1) now stands on page 3 and opens page 3
    expect((await readLinksJs(out))[2]).toEqual([{ page: 3, url: null }]);
    expect(r.said).toContain('Verweise auf Seiten: 1 zeigen auf die neue Stelle ihrer Seite.');
  });

  it('extract: the chosen pages as a new PDF with their markings; the working copy stays', async () => {
    const s = await opened(new PlanDesk(), 'Plansatz.pdf', await plans());
    s.add(line('m2', 2, { x: 1, y: 1 }, { x: 2, y: 2 }));
    s.add(line('m3', 3, { x: 1, y: 1 }, { x: 2, y: 2 }));
    s.choosePages([1, 3]);
    const said = await extractChosenPages(s, words);
    expect(handed.map((h) => h.name)).toEqual(['Plansatz_Seiten_2,4.pdf', 'Plansatz_Seiten_2,4.markierungen.json']);
    expect(said).toContain('Plansatz_Seiten_2,4.pdf gespeichert: 2 Seiten, mit Markierungsdatei.');
    expect((await readPagesJs(handedPdf())).length).toBe(2);
    expect(handedMarkings().state.markups.map((m) => [m.id, m.seite])).toEqual([['m2', 1]]);
    expect(s.pagePlan.length).toBe(4);
  });

  it('insert and merge: the other PDF’s pages and markings come along; undo takes the insert back', async () => {
    const desk = new PlanDesk();
    const s = await opened(desk, 'Plansatz.pdf', await plans());
    const other = await opened(desk, 'Ansichten.pdf', planPdf());
    other.add(line('a1', 1, { x: 5, y: 5 }, { x: 6, y: 6 }));
    s.add(line('m1', 1, { x: 1, y: 1 }, { x: 2, y: 2 }));
    expect(s.insertDocuments([other.id], 1)).toEqual([other.id]);
    expect(s.pagePlan.map((p) => `${p.doc === s.id ? 'P' : 'A'}${p.page}`)).toEqual(['P1', 'A1', 'A2', 'P2', 'P3', 'P4']);
    s.undo();
    expect(s.pagePlan).toHaveLength(4);
    s.redo();
    // merge = the other PDF at the end as well
    s.insertDocuments([other.id], s.pagePlan.length);
    await savePagesAs(s, words);
    expect((await readPagesJs(handedPdf())).length).toBe(8);
    expect(handedMarkings().state.markups.map((m) => [m.id, m.seite])).toEqual([
      ['m1', 1],
      ['a1', 2],
    ]);
  });

  it('split every n pages and at the bookmarks: one file after the other, each with its markings', async () => {
    const s = await opened(new PlanDesk(), 'Plansatz.pdf', await plans());
    s.add(line('m3', 3, { x: 1, y: 1 }, { x: 2, y: 2 }));
    await vi.waitFor(() => expect(s.get().bookmarks).toHaveLength(2), T_OUT);
    const said = await splitPagesEvery(s, 3, words);
    expect(handed.map((h) => h.name)).toEqual(['Plansatz_Teil_1.pdf', 'Plansatz_Teil_1.markierungen.json', 'Plansatz_Teil_2.pdf']);
    expect(said).toContain('2 Dateien gespeichert');
    expect((await readPagesJs(handedPdf(0))).length).toBe(3);
    expect((await readPagesJs(handedPdf(1))).length).toBe(1);
    expect(handedMarkings(0).state.markups.map((m) => [m.id, m.seite])).toEqual([['m3', 3]]);
    handed.length = 0;
    const cuts = await bookmarkCuts(s);
    expect(cuts).toEqual([
      { at: 0, title: 'Grundriss' },
      { at: 2, title: 'Schnitt' },
    ]);
    await splitPagesAtBookmarks(s, cuts, words);
    expect(handed.map((h) => h.name)).toEqual(['Plansatz_1_Grundriss.pdf', 'Plansatz_2_Schnitt.pdf', 'Plansatz_2_Schnitt.markierungen.json']);
    expect(handedMarkings(0).state.markups.map((m) => [m.id, m.seite])).toEqual([['m3', 1]]);
    // each part keeps the bookmark of its own pages
    expect(await readOutlineJs(handedPdf(1))).toEqual([{ title: 'Schnitt', page: 1, items: [] }]);
  });

  it('a result opened from „Speichern als …“ is a new tab with its markings, saved; the original tab is unchanged', async () => {
    const desk = new PlanDesk();
    const s = await opened(desk, 'Plansatz.pdf', await plans());
    s.add(line('m4', 4, { x: 1, y: 1 }, { x: 2, y: 2 }));
    s.choosePages([3]);
    s.movePagesTo(0);
    const r = await savePagesAs(s, words);
    if (!r.written) throw new Error(r.said);
    expect(s.get().pagesSaved?.name).toBe('Plansatz_bearbeitet.pdf');
    expect(s.openShown(r.written.name, r.written.bytes, r.written.markings)).toBe(true);
    const shown = desk.currentSession();
    expect(shown?.name).toBe('Plansatz_bearbeitet.pdf');
    expect(shown?.markings.markups.map((m) => [m.id, m.seite])).toEqual([['m4', 1]]);
    expect(shown?.unsaved()).toBe(false);
    expect(s.markings.markups[0]?.seite).toBe(4);
  });
});
