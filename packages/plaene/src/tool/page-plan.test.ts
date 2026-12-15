import { describe, expect, it } from 'vitest';
import type { Calibration } from '../quantities/calibration.js';
import type { TextComment } from './comment.js';
import type { PageComparison } from './compare.js';
import { EMPTY_MARKINGS, type MarkingState } from './history.js';
import { writeMarkingFile, readMarkingFile } from './marking-file.js';
import type { Markup } from './markup.js';
import {
  deletePages,
  editedPdfName,
  extractedPdfName,
  extractPages,
  identityPlan,
  insertPages,
  isIdentityPlan,
  itemsOnPages,
  leftOutAny,
  mergePlans,
  movePages,
  nudgePages,
  type PagePlan,
  pagesLeaving,
  partPdfName,
  planChanges,
  planMarkings,
  rotatePages,
  safeFilePart,
  splitAt,
  splitEvery,
  withPagePlan,
} from './page-plan.js';
import type { Region } from './region.js';

const pagesOf = (plan: PagePlan) => plan.map((p) => `${p.doc}${p.page}${p.turn ? `@${p.turn}` : ''}`);

const mark = (id: string, seite: number): Markup => ({ id, seite, art: 'strecke', punkte: [{ x: 100, y: 200 }, { x: 900, y: 200 }], fang: [null, null], bezeichnung: `Wand ${id}`, notiz: '' });
const cal = (seite: number): Calibration => ({ art: 'massstab', seite, meterJeEinheit: 0.0176, massstab: 50, quelle: 'planer', bestaetigt: true, satz: 'Maßstab 1:50' });
const region = (id: string, seite: number): Region => ({ id, seite, name: 'Detail A', rechteck: { x0: 100, y0: 100, x1: 300, y1: 300 } });
const note = (id: string, seite: number, nummer: number): TextComment => ({ id, nummer, art: 'notiz', seite, zitat: '', rechtecke: [], punkt: { x: 50, y: 50 }, titel: 'Notiz', text: 'prüfen', kuerzel: 'JA', datum: '2026-12-09', status: 'offen', antworten: [] });
const pair = (id: string, seite: number, dokument: string, andereSeite: number): PageComparison => ({ id, seite, dokument, andereSeite, offen: 'neu', ausrichtung: { a: 1, b: 0, e: 0, f: 0 }, wie: 'gleiche-groesse' });

/** A fictional plan set of four pages with something on each. */
const STATE: MarkingState = {
  markups: [mark('m1', 1), mark('m2', 2), mark('m3', 3), mark('m4', 3), { ...mark('m5', 4), ausPdf: '12R' }],
  calibrations: new Map([
    [1, cal(1)],
    [3, cal(3)],
  ]),
  comments: [note('k1', 2, 1), note('k2', 4, 2)],
  regions: [region('r1', 3)],
  comparisons: [pair('v1', 1, 'Grundriss_alt.pdf', 1), pair('v2', 3, 'Plansatz.pdf', 1)],
};

describe('the page plan: pure operations', () => {
  const four = identityPlan('a', 4);

  it('turns, deletes, takes out, inserts, merges', () => {
    expect(pagesOf(rotatePages(four, [0, 2], 90))).toEqual(['a1@90', 'a2', 'a3@90', 'a4']);
    expect(pagesOf(rotatePages(rotatePages(four, [0], -90), [0], -90))).toEqual(['a1@180', 'a2', 'a3', 'a4']);
    expect(pagesOf(rotatePages(rotatePages(four, [1], 90), [1], -90))).toEqual(['a1', 'a2', 'a3', 'a4']);
    expect(pagesOf(deletePages(four, [1, 3, 9]))).toEqual(['a1', 'a3']);
    expect(pagesOf(extractPages(four, [3, 1]))).toEqual(['a2', 'a4']);
    expect(pagesOf(insertPages(four, 1, identityPlan('b', 2)))).toEqual(['a1', 'b1', 'b2', 'a2', 'a3', 'a4']);
    expect(pagesOf(mergePlans([identityPlan('a', 2), identityPlan('b', 1)]))).toEqual(['a1', 'a2', 'b1']);
  });

  it('moves a selection as a block to stand before a page; nudges it by one; at the edge nothing moves', () => {
    const m = movePages(four, [0, 1], 4);
    expect(pagesOf(m.plan)).toEqual(['a3', 'a4', 'a1', 'a2']);
    expect(m.moved).toEqual([2, 3]);
    expect(pagesOf(movePages(four, [3], 0).plan)).toEqual(['a4', 'a1', 'a2', 'a3']);
    expect(pagesOf(movePages(four, [0, 3], 2).plan)).toEqual(['a2', 'a1', 'a4', 'a3']);
    expect(movePages(four, [1], 1).plan).toBe(four);
    expect(pagesOf(nudgePages(four, [1, 2], 1).plan)).toEqual(['a1', 'a4', 'a2', 'a3']);
    expect(nudgePages(four, [1, 2], 1).moved).toEqual([2, 3]);
    expect(pagesOf(nudgePages(four, [1], -1).plan)).toEqual(['a2', 'a1', 'a3', 'a4']);
    expect(nudgePages(four, [0], -1)).toEqual({ plan: four, moved: [0] });
  });

  it('splits every n pages and at given places', () => {
    const seven = identityPlan('a', 7);
    expect(splitEvery(seven, 3).map(pagesOf)).toEqual([['a1', 'a2', 'a3'], ['a4', 'a5', 'a6'], ['a7']]);
    expect(splitEvery(seven, 0).map(pagesOf)).toEqual([pagesOf(seven)]);
    expect(splitAt(seven, [0, 2, 5, 9]).map(pagesOf)).toEqual([['a1', 'a2'], ['a3', 'a4', 'a5'], ['a6', 'a7']]);
  });

  it('says what changed against the own pages; the own pages unchanged leave no plan in the state', () => {
    let plan = rotatePages(four, [0, 1, 2], 90);
    plan = deletePages(plan, [3]);
    expect(planChanges(plan, 'a', 4)).toEqual({ turned: 3, deleted: 1, inserted: 0, reordered: false });
    expect(planChanges(movePages(four, [3], 0).plan, 'a', 4)).toMatchObject({ reordered: true });
    expect(planChanges(insertPages(four, 4, identityPlan('b', 2)), 'a', 4)).toMatchObject({ inserted: 2 });
    expect(isIdentityPlan(four, 'a', 4)).toBe(true);
    const s = withPagePlan(EMPTY_MARKINGS, plan, 'a', 4);
    expect(s.pagePlan).toBe(plan);
    expect(withPagePlan(s, four, 'a', 4)).not.toHaveProperty('pagePlan');
  });

  it('counts what stands on pages that leave the plan (a page that stays elsewhere in the plan does not leave)', () => {
    expect(itemsOnPages(STATE, [3])).toEqual({ markups: 2, calibrations: 1, regions: 1, comments: 0, comparisons: 1 });
    const twice = insertPages(identityPlan('a', 4), 4, [{ doc: 'a', page: 3, turn: 0 }]);
    expect(pagesLeaving(twice, [2], 'a')).toEqual([]);
    expect(pagesLeaving(twice, [2, 4, 0], 'a')).toEqual([1, 3]);
  });

  it('proposes file names; a bookmark’s title is made safe', () => {
    expect(editedPdfName('Plansatz.pdf')).toBe('Plansatz_bearbeitet.pdf');
    expect(extractedPdfName('Plansatz.pdf', [2, 1, 3])).toBe('Plansatz_Seiten_2-4.pdf');
    expect(extractedPdfName('Plansatz.pdf', [0, 2])).toBe('Plansatz_Seiten_1,3.pdf');
    expect(extractedPdfName('Plansatz.pdf', [4])).toBe('Plansatz_Seite_5.pdf');
    expect(partPdfName('Plansatz.pdf', 2)).toBe('Plansatz_Teil_2.pdf');
    expect(partPdfName('Plansatz.pdf', 2, 'Schnitte: A/A <neu>')).toBe('Plansatz_2_Schnitte A A neu.pdf');
    expect(safeFilePart('..\u0001geheim')).toBe('geheim');
  });
});

describe('planMarkings: the markings follow their pages', () => {
  const src = [{ id: 'a', name: 'Plansatz.pdf', state: STATE }];

  it('a turn moves nothing: points stay in the page’s own units, only page numbers change', () => {
    const r = planMarkings(rotatePages(identityPlan('a', 4), [2], 90), src, 'Plansatz_bearbeitet.pdf');
    expect(r.state.markups.map((m) => [m.id, m.seite, m.punkte])).toEqual(STATE.markups.map((m) => [m.id, m.seite, m.punkte]));
    expect(leftOutAny(r.leftOut)).toBe(false);
  });

  it('moved pages: every item with a page goes to its page’s new number', () => {
    const plan = movePages(identityPlan('a', 4), [2], 0).plan; // 3, 1, 2, 4
    const r = planMarkings(plan, src, 'Neu.pdf');
    expect(r.state.markups.map((m) => [m.id, m.seite])).toEqual([
      ['m1', 2],
      ['m2', 3],
      ['m3', 1],
      ['m4', 1],
      ['m5', 4],
    ]);
    expect([...r.state.calibrations.entries()].map(([p, c]) => [p, c.seite])).toEqual([
      [2, 2],
      [1, 1],
    ]);
    expect(r.state.regions?.map((x) => x.seite)).toEqual([1]);
    expect(r.state.comments.map((c) => [c.id, c.seite, c.nummer])).toEqual([
      ['k1', 3, 1],
      ['k2', 4, 2],
    ]);
    // a comparison with a page of its own PDF follows that page into the new PDF
    expect(r.state.comparisons?.map((c) => [c.seite, c.dokument, c.andereSeite])).toEqual([
      [1, 'Neu.pdf', 2],
      [2, 'Grundriss_alt.pdf', 1],
    ]);
    // the link to an annotation of the old file does not hold in the new one
    expect(r.state.markups.find((m) => m.id === 'm5')).not.toHaveProperty('ausPdf');
  });

  it('a deleted page takes its items along: counted, the comparison named', () => {
    const r = planMarkings(deletePages(identityPlan('a', 4), [2]), src, 'Neu.pdf');
    expect(r.state.markups.map((m) => [m.id, m.seite])).toEqual([
      ['m1', 1],
      ['m2', 2],
      ['m5', 3],
    ]);
    expect(r.leftOut).toEqual({ markups: 2, calibrations: 1, regions: 1, comments: 0, comparisons: ['Vergleich von Seite 3 mit „Plansatz.pdf“, Seite 1 (Plansatz.pdf)'], columnValues: 0 });
    // the comparison of page 1 with page 1 of another PDF stays
    expect(r.state.comparisons?.map((c) => c.seite)).toEqual([1]);
  });

  it('taken out: only the pages chosen, numbered 1 … n', () => {
    const r = planMarkings(extractPages(identityPlan('a', 4), [1, 3]), src, 'Plansatz_Seiten_2,4.pdf');
    expect(r.state.markups.map((m) => [m.id, m.seite])).toEqual([
      ['m2', 1],
      ['m5', 2],
    ]);
    expect(r.state.comments.map((c) => c.seite)).toEqual([1, 2]);
    expect(r.state.calibrations.size).toBe(0);
  });

  it('merged and inserted: the other PDF’s markings come along when they are open; ids and comment numbers made unique', () => {
    const other: MarkingState = { ...EMPTY_MARKINGS, markups: [mark('m1', 1)], comments: [note('k9', 2, 1)], calibrations: new Map([[2, cal(2)]]) };
    const plan = insertPages(identityPlan('a', 2), 1, identityPlan('b', 2)); // a1, b1, b2, a2
    const r = planMarkings(plan, [...src, { id: 'b', name: 'Ansichten.pdf', state: other }], 'Neu.pdf');
    expect(r.state.markups.map((m) => [m.id, m.seite])).toEqual([
      ['m1', 1],
      ['m2', 4],
      ['m1-2', 2],
    ]);
    expect(r.state.comments.map((c) => [c.id, c.seite, c.nummer])).toEqual([
      ['k1', 4, 1],
      ['k9', 3, 2],
    ]);
    expect([...r.state.calibrations.keys()].sort()).toEqual([1, 3]);
    // without its markings open, only its pages come along, and the caller can say so
    const closed = planMarkings(plan, [...src, { id: 'b', name: 'Ansichten.pdf', state: null }], 'Neu.pdf');
    expect(closed.withoutMarkings).toEqual(['Ansichten.pdf']);
    expect(closed.state.markups.map((m) => m.id)).toEqual(['m1', 'm2']);
  });

  it('split: each part gets its own pages’ items, numbered from 1', () => {
    const parts = splitEvery(identityPlan('a', 4), 2).map((p, i) => planMarkings(p, src, `Teil_${i + 1}.pdf`).state);
    expect(parts.map((s) => s.markups.map((m) => [m.id, m.seite]))).toEqual([
      [
        ['m1', 1],
        ['m2', 2],
      ],
      [
        ['m3', 1],
        ['m4', 1],
        ['m5', 2],
      ],
    ]);
  });

  it('the result writes as a marking file of version 4 naming the new pages; the working copy is never in it', () => {
    const plan = deletePages(identityPlan('a', 4), [0]);
    const withPlan = withPagePlan(STATE, plan, 'a', 4);
    const text = writeMarkingFile({ pdf: { name: 'Plansatz.pdf', pages: 4 }, state: withPlan });
    expect(text).not.toContain('pagePlan');
    const r = planMarkings(plan, [{ id: 'a', name: 'Plansatz.pdf', state: withPlan }], 'Neu.pdf');
    expect(r.state).not.toHaveProperty('pagePlan');
    const file = readMarkingFile(writeMarkingFile({ pdf: { name: 'Neu.pdf', pages: plan.length }, state: r.state }));
    if (!file.ok) throw new Error(file.reason);
    expect(file.file.pdf).toEqual({ name: 'Neu.pdf', pages: 3 });
    expect(file.file.state.markups.map((m) => [m.id, m.seite])).toEqual([
      ['m2', 1],
      ['m3', 2],
      ['m4', 2],
      ['m5', 3],
    ]);
  });
});
