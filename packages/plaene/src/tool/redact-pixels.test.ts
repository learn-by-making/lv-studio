import { PROOF_HIDE_TAG as WRITER_HIDE_TAG, PROOF_TAG as WRITER_TAG, unprovenPages as writerUnproven } from '@lv-studio/pdf-aendern';
import type { PageRect } from './comment.js';
import { describe, expect, it } from 'vitest';
import { EMPTY_MARKINGS } from './history.js';
import {
  columnChains,
  directionGroups,
  directionOf,
  findTerm,
  itemBox,
  orderByPlace,
  padRect,
  type PixelBox,
  pixelBoxes,
  proofPages,
  REDACTION_PAD,
  type RedactionFactsIn,
  type RedactionMark,
  redactionPlan,
  redactionSummary,
  splitKey,
  splitPages,
  splitState,
  rectsMeet,
  takeOverKey,
  termOccurrences,
  termWords,
  uncoveredHits,
  unprovenPages,
  wordRuns,
  wordsSingly,
} from './redact.js';
import {
  GROW_MAX_SHARE,
  hiddenAsSelected,
  hitsWithoutDifference,
  itemsWithOps,
  mappingProblem,
  mergeNear,
  opsOfHit,
  opsUnderBars,
  PROOF_HIDE_TAG,
  PROOF_TAG,
  pageRectsOf,
  proofOpKey,
  proveCover,
  sameText,
  textsOverlap,
  uncoveredPixels,
} from './redact-pixels.js';

/* Schwärzen, third review: the pixel proof (pure), the readings of the search by direction and down columns, and the single-words fallback. Fictional names only. */

const item = (str: string, x: number, y: number, width: number, size = 10) => ({ str, transform: [size, 0, 0, size, x, y], width, height: size });
/** A run turned by `deg` degrees at (x, y). */
const turned = (str: string, deg: number, x: number, y: number, width: number, size = 10) => {
  const c = Math.cos((deg * Math.PI) / 180);
  const s = Math.sin((deg * Math.PI) / 180);
  return { str, transform: [size * c, size * s, -size * s, size * c, x, y], width, height: size };
};

/** White RGBA pixels of `w` × `h`, with `dark` boxes painted in `rgb`. */
function canvas(w: number, h: number, dark: PixelBox[] = [], rgb: [number, number, number] = [0, 0, 0], ground: [number, number, number] = [255, 255, 255]) {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i += 1) data.set([...ground, 255], i * 4);
  for (const b of dark) for (let y = b.y; y < b.y + b.h; y += 1) for (let x = b.x; x < b.x + b.w; x += 1) data.set([...rgb, 255], (y * w + x) * 4);
  return { data, width: w, height: h };
}

describe('the pixel proof: every pixel the hidden text paints lies under a bar', () => {
  it('glyphs under the bar: nothing outside, nothing grown, proven', () => {
    const before = canvas(100, 50, [{ x: 20, y: 20, w: 30, h: 10 }]);
    const after = canvas(100, 50);
    const bar = [{ x: 15, y: 15, w: 40, h: 20 }];
    expect(uncoveredPixels(before, after, bar)).toEqual({ count: 0, differing: 300, clusters: [] });
    expect(proveCover(before, after, bar)).toMatchObject({ covered: true, outside: 0, grown: [], why: null });
  });

  it('glyphs shifted beside their bar (a Type 3 glyph drawn away, wrong widths): found, the bar grown over them by a pixel, proven again', () => {
    // the run's box is at x 15…55, the glyphs are painted at x 60…80
    const before = canvas(100, 50, [{ x: 60, y: 20, w: 20, h: 10 }]);
    const after = canvas(100, 50);
    const bar = [{ x: 15, y: 15, w: 40, h: 20 }];
    expect(uncoveredPixels(before, after, bar)).toMatchObject({ count: 200, clusters: [{ x: 60, y: 20, w: 20, h: 10 }] });
    const p = proveCover(before, after, bar);
    expect(p).toMatchObject({ covered: true, outside: 200, grown: [{ x: 59, y: 19, w: 22, h: 12 }], why: null });
    expect(uncoveredPixels(before, after, [...bar, ...p.grown]).count).toBe(0);
  });

  it('two clusters far apart are two grown bars; pixels two apart are one cluster, three apart two', () => {
    const before = canvas(200, 50, [
      { x: 10, y: 10, w: 2, h: 2 },
      { x: 13, y: 10, w: 2, h: 2 },
      { x: 18, y: 10, w: 2, h: 2 },
      { x: 150, y: 30, w: 3, h: 3 },
    ]);
    const c = uncoveredPixels(before, canvas(200, 50), []);
    expect(c.clusters).toEqual([
      { x: 10, y: 10, w: 5, h: 2 },
      { x: 18, y: 10, w: 2, h: 2 },
      { x: 150, y: 30, w: 3, h: 3 },
    ]);
  });

  it('the letters of a word become one grown bar, not one per letter (which would show how many letters and how wide); far clusters stay apart', () => {
    // five letters 10 px high, 3 px apart, beside the bar; another word 100 px away
    const letters = [0, 1, 2, 3, 4].map((k) => ({ x: 40 + k * 9, y: 20, w: 6, h: 10 }));
    const before = canvas(300, 50, [...letters, { x: 200, y: 20, w: 6, h: 10 }]);
    const p = proveCover(before, canvas(300, 50), [{ x: 0, y: 15, w: 30, h: 20 }]);
    expect(p.grown).toEqual([
      { x: 39, y: 19, w: 44, h: 12 },
      { x: 199, y: 19, w: 8, h: 12 },
    ]);
    // a gap of up to 0.6 heights joins, more does not
    expect(mergeNear([{ x: 0, y: 0, w: 5, h: 10 }, { x: 11, y: 0, w: 5, h: 10 }])).toEqual([{ x: 0, y: 0, w: 16, h: 10 }]);
    expect(mergeNear([{ x: 0, y: 0, w: 5, h: 10 }, { x: 12, y: 0, w: 5, h: 10 }])).toHaveLength(2);
  });

  it('any difference counts, however faint (threshold 0): light grey text and antialiased edges are text', () => {
    const before = canvas(50, 20, [{ x: 30, y: 5, w: 5, h: 5 }], [254, 254, 254]);
    expect(uncoveredPixels(before, canvas(50, 20), []).count).toBe(25);
    // with a threshold (not used by the tool), a faint difference would be overlooked
    expect(uncoveredPixels(before, canvas(50, 20), [], 8).count).toBe(0);
  });

  it('light text on a dark fill counts as well (the difference is absolute)', () => {
    const before = canvas(60, 20, [{ x: 40, y: 5, w: 5, h: 5 }], [255, 255, 255], [20, 20, 20]);
    const after = canvas(60, 20, [], [0, 0, 0], [20, 20, 20]);
    expect(uncoveredPixels(before, after, []).count).toBe(25);
  });

  it('growing that would cover more than the share allowed: not proven, `zu-gross` (the page is blackened as a whole)', () => {
    expect(GROW_MAX_SHARE).toBe(0.6);
    const before = canvas(100, 100, [{ x: 0, y: 0, w: 90, h: 80 }]);
    const p = proveCover(before, canvas(100, 100), [{ x: 0, y: 0, w: 10, h: 10 }]);
    expect(p.covered).toBe(false);
    expect(p.why).toBe('zu-gross');
    expect(p.share).toBeGreaterThan(0.6);
    // a large bar of her own alone is no reason: nothing had to grow
    expect(proveCover(canvas(100, 100), canvas(100, 100), [{ x: 0, y: 0, w: 100, h: 100 }]).covered).toBe(true);
  });

  it('two drawings of different sizes prove nothing', () => {
    expect(proveCover(canvas(10, 10), canvas(10, 11), []).covered).toBe(false);
  });

  it('grown boxes go back to page units through the view, and burnt in again they cover at least the same pixels', () => {
    // pdf.js's view of an A4 page at 2 px/pt: y down
    const t = [2, 0, 0, -2, 0, 1684];
    const box = { x: 120, y: 300, w: 40, h: 20 };
    const [r] = pageRectsOf([box], t);
    expect(r).toEqual({ x0: 60, y0: 682, x1: 80, y1: 692 });
    const [again] = pixelBoxes([r as never], t, 1191, 1684);
    expect(again && again.x <= box.x && again.y <= box.y && again.x + again.w >= box.x + box.w && again.y + again.h >= box.y + box.h).toBe(true);
  });
});

describe('which text operators to hide (the marked copy, fourth review)', () => {
  /** A marked section of the copy around `inner`: `/LVSop<page> <</MCID index>> BDC … EMC` as pdf.js reports it. */
  const sec = (page: number, index: number, ...inner: unknown[]) => [{ type: 'beginMarkedContentProps', tag: `${PROOF_TAG}${page}`, id: `p${page}R_mc${index}` }, ...inner, { type: 'endMarkedContent' }];
  /** The hiding of the hidden copy around a section: `/LVShide BMC /OC /LVSaus BDC … EMC EMC`. */
  const hid = (...inner: unknown[]) => [{ type: 'beginMarkedContent', tag: PROOF_HIDE_TAG }, { type: 'beginMarkedContentProps', tag: 'OC', id: null }, ...inner, { type: 'endMarkedContent' }, { type: 'endMarkedContent' }];
  const bar = (it: ReturnType<typeof item>) => padRect(itemBox(it) as PageRect, REDACTION_PAD);
  const hit = (text: string, it: ReturnType<typeof item>) => ({ text, how: 'text', place: itemBox(it) as PageRect });

  it('each text item gets the pair (page, index) of the innermost section of the copy’s tag; other marked content is passed through', () => {
    expect(PROOF_TAG).toBe(WRITER_TAG);
    expect(PROOF_HIDE_TAG).toBe(WRITER_HIDE_TAG);
    const raw = [{ type: 'beginMarkedContentProps', tag: 'Span', id: 'p1_mc900' }, ...sec(2, 0, item('Bauherr: Erika', 60, 700, 70)), { type: 'endMarkedContent' }, ...sec(2, 1, item('Mustermann', 60, 688, 60)), item('Fremd', 300, 600, 30), ...sec(1, 7, item('Geteilt', 60, 300, 40))];
    const r = itemsWithOps(raw);
    expect(r.items.map((i) => i.str)).toEqual(['Bauherr: Erika', 'Mustermann', 'Fremd', 'Geteilt']);
    expect(r.ops).toEqual([{ page: 2, index: 0 }, { page: 2, index: 1 }, null, { page: 1, index: 7 }]);
    expect(r.sections.map((s) => [proofOpKey(s.op), s.hidden])).toEqual([
      ['2:0', false],
      ['2:1', false],
      ['1:7', false],
    ]);
    // the tag alone (`LVSop`, no page) or another number pattern is not the copy's
    expect(itemsWithOps([{ type: 'beginMarkedContentProps', tag: PROOF_TAG, id: 'p_mc0' }, item('x', 0, 0, 5), { type: 'endMarkedContent' }]).ops).toEqual([null]);
  });

  it('the hidden copy: a section opened right inside its hiding is hidden; the PDF’s own optional content is not', () => {
    const raw = [...hid(...sec(1, 0, item('Mustermann', 60, 700, 60))), { type: 'beginMarkedContentProps', tag: 'OC', id: null }, ...sec(1, 1, item('Ebene', 60, 600, 30)), { type: 'endMarkedContent' }];
    const r = itemsWithOps(raw);
    expect(r.sections.map((s) => [proofOpKey(s.op), s.hidden])).toEqual([
      ['1:0', true],
      ['1:1', false],
    ]);
    expect(hiddenAsSelected(r, [{ page: 1, index: 0 }], 2)).toBe(true);
    // more, fewer, other operators hidden, or another count of sections: not as chosen
    expect(hiddenAsSelected(r, [], 2)).toBe(false);
    expect(hiddenAsSelected(r, [{ page: 1, index: 0 }, { page: 1, index: 1 }], 2)).toBe(false);
    expect(hiddenAsSelected(r, [{ page: 1, index: 1 }], 2)).toBe(false);
    expect(hiddenAsSelected(r, [{ page: 1, index: 0 }], 3)).toBe(false);
    expect(hiddenAsSelected(r, [{ page: 1, index: 0 }], null)).toBe(false);
  });

  it('V: the bars choose, however the copy splits the runs — the view joins label and first name into one run, the copy reads each Tj apart; both Tj and the wrapped surname are hidden, the cell beside and the lines above and below are not', () => {
    // the view: „Ansprechpartnerin: Erika“ as one run (two Tj joined), the cell beside, „Mustermann“ wrapped below; a line above and below
    const view = [item('Kopfzeile', 60, 714, 50), item('Ansprechpartnerin: Erika', 60, 700, 150), item('Datum: 01.02.2026', 380, 700, 110), item('Mustermann', 60, 686, 80), item('Index: B', 380, 686, 50), item('Fusszeile', 60, 672, 50)];
    const hits = [hit('Erika Mustermann', view[1] as never), hit('Erika Mustermann', view[3] as never)];
    const bars = hits.map((h) => padRect(h.place, REDACTION_PAD));
    // the copy: the two Tj apart
    const raw = [
      ...sec(1, 0, item('Kopfzeile', 60, 714, 50)),
      ...sec(1, 1, item('Ansprechpartnerin: ', 60, 700, 120)),
      ...sec(1, 2, item('Erika', 180, 700, 30)),
      ...sec(1, 3, item('Datum: 01.02.2026', 380, 700, 110)),
      ...sec(1, 4, item('Mustermann', 60, 686, 80)),
      ...sec(1, 5, item('Index: B', 380, 686, 50)),
      ...sec(1, 6, item('Fusszeile', 60, 672, 50)),
    ];
    const reading = itemsWithOps(raw);
    const selected = opsUnderBars(reading, bars);
    expect(selected.map(proofOpKey)).toEqual(['1:1', '1:2', '1:4']);
    expect(mappingProblem({ reading, view, expected: { sections: 7, reach: ['1:0', '1:1', '1:2', '1:3', '1:4', '1:5', '1:6'] }, hits, selected })).toBeNull();
    expect(opsOfHit(reading, selected, hits[0]?.place as PageRect, 'Erika Mustermann').map(proofOpKey)).toEqual(['1:1', '1:2']);
    // touching is not enough: the box of the line below reaches into the bar, its centre does not
    expect(rectsMeet(itemBox(view[5] as never) as PageRect, bars[1] as PageRect)).toBe(true);
    // her own areas: any item they touch
    expect(opsUnderBars(reading, [], [{ x0: 375, y0: 699, x1: 380, y1: 701 }]).map(proofOpKey)).toEqual(['1:3']);
  });

  it('each fail-closed condition of the reading', () => {
    const view = [item('Bauherr: Erika Mustermann', 60, 700, 150), item('Blatt 1', 60, 600, 40)];
    const hits = [hit('Erika Mustermann', view[0] as never)];
    const bars = [bar(view[0] as never)];
    const good = itemsWithOps([...sec(1, 0, view[0]), ...sec(1, 1, view[1])]);
    const expected = { sections: 2, reach: ['1:0', '1:1'] };
    const selected = opsUnderBars(good, bars);
    const problem = (over: Partial<Parameters<typeof mappingProblem>[0]>) => mappingProblem({ reading: good, view, expected, hits, selected, ...over });
    expect(problem({})).toBeNull();
    // other text than the page (content, not the split into items)
    expect(problem({ view: [item('Bauherr: Erika Mustermann', 60, 700, 150), item('Blatt 2', 60, 600, 40)] })).toBe('anderer-text');
    expect(problem({ reading: itemsWithOps([...sec(1, 0, item('Bauherr: Erika', 60, 700, 90)), ...sec(1, 2, item(' Mustermann', 150, 700, 60)), ...sec(1, 1, view[1])]), expected: { sections: 3, reach: expected.reach } })).toBe('fremde-nummer');
    // text without a pair
    expect(problem({ reading: itemsWithOps([...sec(1, 0, view[0]), view[1]]) })).toBe('ohne-nummer');
    // another count of sections (an inline image or a form read differently), or a form that draws itself
    expect(problem({ expected: { sections: 3, reach: expected.reach } })).toBe('abschnitte');
    expect(problem({ expected: { sections: null, reach: expected.reach } })).toBe('abschnitte');
    // a section of an operator the page does not draw
    expect(problem({ expected: { sections: 2, reach: ['1:0'] } })).toBe('fremde-nummer');
    // a text hit and nothing chosen
    expect(problem({ selected: [] })).toBe('nichts-verborgen');
    // a hit with no item of the copy at its place
    expect(problem({ hits: [...hits, { text: 'Erika Mustermann', how: 'text', place: { x0: 400, y0: 100, x1: 480, y1: 120 } }] })).toBe('treffer-ohne-befehl');
    expect(problem({ hits: [{ text: 'Erika Mustermann', how: 'text', place: null }] })).toBe('treffer-ohne-befehl');
    // a hit whose place holds only an operator chosen that does not share its letters (one hit, both counted distinct)
    expect(problem({ hits: [...hits, { text: 'Erika Mustermann', how: 'text', place: itemBox(view[1] as never) }], selected: [...selected, { page: 1, index: 1 }] })).toBe('treffer-ohne-text');
    expect(problem({ hits: [...hits, { text: 'Erika Mustermann', how: 'text', place: itemBox(view[1] as never) }] })).toBe('treffer-ohne-text');
  });

  it('her own area over a picture, and hits in annotations or data only: no text hit, nothing to refuse', () => {
    const view = [item('Grundriss', 60, 700, 60)];
    const reading = itemsWithOps(sec(1, 0, view[0]));
    const expected = { sections: 1, reach: ['1:0'] };
    expect(mappingProblem({ reading, view, expected, hits: [], selected: [] })).toBeNull();
    expect(mappingProblem({ reading, view, expected, hits: [{ text: 'Mustermann', how: 'anmerkung' }, { text: 'Mustermann', how: 'daten' }], selected: [] })).toBeNull();
  });

  it('the letters of an item and of a hit', () => {
    expect(textsOverlap('Datum: 01.02.2026', 'Erika Mustermann')).toBe(false);
    expect(textsOverlap('Erika', 'Erika Mustermann')).toBe(true);
    expect(textsOverlap('Bauherr: Erika Mustermann, Musterweg 3', 'Erika Mustermann')).toBe(true);
    expect(textsOverlap('M', 'Mustermann')).toBe(true);
    expect(textsOverlap('Mann', 'Mustermann')).toBe(true);
    expect(textsOverlap('  ', 'Mustermann')).toBe(false);
  });

  it('the copy must read as the page reads', () => {
    expect(sameText([item('Bauherr: Erika Mustermann', 0, 0, 1)], [item('Bauherr: Erika', 0, 0, 1), item(' ', 0, 0, 1), item('Mustermann', 0, 0, 1)])).toBe(true);
    expect(sameText([item('Bauherr', 0, 0, 1)], [item('Bauherr Erika', 0, 0, 1)])).toBe(false);
  });
});

describe('what the words may say per page (fourth review)', () => {
  const base = { bars: [], hits: [{ text: 'Mustermann', how: 'text' as const, place: { x0: 0, y0: 0, x1: 1, y1: 1 } }], own: [], looked: false, unplaced: false, takenOver: false, pixelProof: true, pixelChecked: true, grown: [], overhang: null };
  it('proven only where two drawings were compared; whole pages; her own areas she looked at, with or without the found text compared', () => {
    const plan = [
      { ...base, page: 1, whole: false },
      { ...base, page: 2, whole: true, pixelChecked: false, overhang: 'nicht-zuordenbar' as const },
      { ...base, page: 3, whole: false, hits: [], pixelChecked: false },
      { ...base, page: 4, whole: false, own: [{ x0: 0, y0: 0, x1: 9, y1: 9 }], takenOver: true, looked: true, unplaced: true },
      { ...base, page: 5, whole: false, own: [{ x0: 0, y0: 0, x1: 9, y1: 9 }], takenOver: true, looked: true, pixelChecked: false, overhang: 'zu-gross' as const },
    ];
    expect(proofPages(plan)).toEqual({ proven: [1], whole: [2], looked: [4, 5], lookedChecked: [4] });
  });
  it('redactionPlan: a proof that was not drawn (nothing under a bar) proves nothing in pixels', () => {
    const FACTS: RedactionFactsIn = { pages: [{ annotations: 0 }], outline: [], labels: null, info: [], xmp: false, documentParts: [] };
    const texts = [{ page: 1, items: [item('Bauherr Mustermann', 60, 700, 100)] }];
    const mark: RedactionMark = { id: 't', seite: 1, rechteck: itemBox(texts[0]?.items[0] as never) as never, begriff: 'Mustermann' };
    const s = redactionSummary({ marks: [mark], texts, facts: FACTS, state: EMPTY_MARKINGS });
    expect(redactionPlan(s, [mark], {}, () => false, () => ({ covered: true, grown: [], why: null, checked: true }))[0]?.pixelChecked).toBe(true);
    expect(redactionPlan(s, [mark], {}, () => false, () => ({ covered: true, grown: [], why: null }))[0]?.pixelChecked).toBe(false);
    expect(redactionPlan(s, [mark], {}, () => false, () => ({ covered: true, grown: [], why: null, checked: true }), () => true)[0]).toMatchObject({ whole: true, pixelChecked: false, overhang: 'erkannt' });
  });
});

describe('the last line: every hit’s own pixels changed (hitsWithoutDifference)', () => {
  const W = 40;
  const H = 20;
  const white = () => new Uint8ClampedArray(W * H * 4).fill(255);
  const dot = (d: Uint8ClampedArray, x: number, y: number) => d.fill(0, (y * W + x) * 4, (y * W + x) * 4 + 3);
  it('a hit whose bar shows a difference passes; one whose bar shows none is named; drawings of other sizes name every hit', () => {
    const before = white();
    dot(before, 5, 5);
    dot(before, 30, 15);
    const after = white();
    const bars = [
      { x: 2, y: 2, w: 8, h: 8 },
      { x: 20, y: 2, w: 8, h: 8 },
      { x: 25, y: 10, w: 10, h: 8 },
    ];
    expect(hitsWithoutDifference({ data: before, width: W, height: H }, { data: after, width: W, height: H }, bars)).toEqual([1]);
    // nothing hidden at all (the vacuous proof): every hit is named
    expect(hitsWithoutDifference({ data: before, width: W, height: H }, { data: before, width: W, height: H }, bars)).toEqual([0, 1, 2]);
    expect(hitsWithoutDifference({ data: before, width: W, height: H }, { data: after, width: W, height: H - 1 }, bars)).toEqual([0, 1, 2]);
    // a bar outside the picture holds no pixel
    expect(hitsWithoutDifference({ data: before, width: W, height: H }, { data: after, width: W, height: H }, [{ x: 0, y: 0, w: 0, h: 0 }])).toEqual([0]);
  });
});

describe('the readings of the search: each writing direction by place, and down each column', () => {
  it('a run’s direction from its transform, in steps of 5°', () => {
    expect([0, 90, 180, 270, 45, 33].map((d) => directionOf(turned('x', d, 0, 0, 5)))).toEqual([0, 90, 180, 270, 45, 35]);
    expect(directionOf({ str: 'x' })).toBeNull();
    expect([...directionGroups([turned('a', 90, 0, 0, 5), turned('b', 0, 0, 0, 5), turned('c', 91, 0, 0, 5), turned(' ', 0, 0, 0, 5)]).entries()]).toEqual([
      [90, [0, 2]],
      [0, [1]],
    ]);
  });

  for (const deg of [90, 270, 45]) {
    it(`a name drawn glyph by glyph, last letter first, turned ${deg}°: read along its direction`, () => {
      const c = Math.cos((deg * Math.PI) / 180);
      const s = Math.sin((deg * Math.PI) / 180);
      const glyphs = [...'Mustermann'].map((ch, i) => turned(ch, deg, 300 + i * 8 * c, 300 + i * 8 * s, 7)).reverse();
      expect(orderByPlace(glyphs, glyphs.map((_, i) => i), deg)).toEqual([9, 8, 7, 6, 5, 4, 3, 2, 1, 0]);
      expect(termOccurrences(glyphs, 'Mustermann')).toEqual([[0, 1, 2, 3, 4, 5, 6, 7, 8, 9]]);
      // beside a horizontal title that does not take part
      expect(findTerm([{ page: 1, items: [item('Grundriss EG', 60, 700, 60), ...glyphs] }], 'Mustermann')).toHaveLength(1);
    });
  }

  it('a name wrapped in a table cell, the cell beside it drawn between its lines: read down the column (F1)', () => {
    const cells = [item('Bauherr: Erika', 60, 700, 70), item('Datum: 01.02.2026', 300, 700, 90), item('Mustermann', 60, 688, 60), item('Index: B', 300, 688, 40)];
    expect(columnChains(cells)).toEqual([
      [0, 2],
      [1, 3],
    ]);
    expect(termOccurrences(cells, 'Erika Mustermann')).toEqual([[0, 2]]);
  });

  it('a wrap over three lines, and a two-column page whose reading order interleaves the columns', () => {
    const three = [item('Bauherrin: Frau', 60, 700, 70), item('Rechnungsadresse', 300, 700, 90), item('Erika', 60, 688, 30), item('Musterweg 1', 300, 688, 60), item('Mustermann-Beispiel', 60, 676, 90)];
    expect(termOccurrences(three, 'Frau Erika Mustermann-Beispiel')).toEqual([[0, 2, 4]]);
    // left column „Erika“ / „Mustermann“, right column at the same baselines
    const two = [item('Erika', 60, 700, 30), item('Datum', 300, 700, 30), item('Mustermann', 60, 688, 60), item('Index', 300, 688, 30)];
    expect(termOccurrences(two, 'Erika Mustermann')).toEqual([[0, 2]]);
    // a run far below, or not overlapping, is no continuation
    expect(termOccurrences([item('Erika', 60, 700, 30), item('Mustermann', 60, 640, 60)], 'Erika Mustermann')).toEqual([[0, 1]]);
    expect(columnChains([item('Erika', 60, 700, 30), item('Mustermann', 60, 640, 60)])).toEqual([]);
    expect(columnChains([item('Erika', 60, 700, 30), item('Mustermann', 200, 688, 60)])).toEqual([]);
  });
});

describe('a term of several words whose words stand singly: the honest fallback', () => {
  const FACTS: RedactionFactsIn = { pages: [{ annotations: 0 }, { annotations: 0 }, { annotations: 0 }], outline: [], labels: null, info: [], xmp: false, documentParts: [] };
  const texts = [
    { page: 1, items: [item('Bauherr Erika Mustermann', 60, 700, 140)] },
    // the words apart, in a way no reading joins: another page's list of names
    { page: 2, items: [item('Erika Beispiel', 60, 700, 80), item('Max Mustermann', 300, 500, 80)] },
    { page: 3, items: [item('Schnitt A-A', 60, 700, 60)] },
  ];
  const term: RedactionMark = { id: 't', seite: 1, rechteck: itemBox(texts[0]?.items[0] as never) as never, begriff: 'Erika Mustermann' };

  it('the words of a term of several words: those of three letters or more (fourth review: one is enough, the shorter ones do not count)', () => {
    expect(termWords('Erika Mustermann')).toEqual(['Erika', 'Mustermann']);
    expect(termWords('Dr. Erika Mustermann')).toEqual(['Erika', 'Mustermann']);
    expect(termWords('Mustermann')).toEqual([]);
    expect(termWords('Am Bach')).toEqual(['Bach']);
    expect(termWords('Al Sayed')).toEqual(['Sayed']);
    expect(termWords('Dr. Li Mustermann')).toEqual(['Mustermann']);
    expect(termWords('Li Xu')).toEqual([]);
    expect(wordsSingly('Erika Beispiel Max Mustermann', 'Erika Mustermann')).toBe(true);
    expect(wordsSingly('Erika Mustermann', 'Erika Mustermann')).toBe(false);
    expect(wordsSingly('Herr Sayed, Datum', 'Al Sayed')).toBe(true);
    expect(wordsSingly('Herr Al Sayed', 'Al Sayed')).toBe(false);
    expect(wordsSingly('Mustermann', 'Mustermann')).toBe(false);
  });

  it('„Al Sayed“ with „Sayed“ alone on page 2: the page is asked', () => {
    const pages = [
      { page: 1, items: [item('Ansprechpartner Herr Al Sayed', 60, 700, 140)] },
      { page: 2, items: [item('Ansprechpartner Herr Al', 60, 700, 120), item('Datum: 01.02.2026', 300, 700, 90), item('Sayed', 400, 640, 30)] },
      { page: 3, items: [item('Schnitt A-A', 60, 700, 60)] },
    ];
    expect(splitPages(pages, 'Al Sayed')).toEqual([{ page: 2, term: 'Al Sayed', words: ['Sayed'] }]);
  });

  it('a page where the term is not found but every word is: listed; a page with the term or without a word: not', () => {
    expect(splitPages(texts, 'Erika Mustermann')).toEqual([{ page: 2, term: 'Erika Mustermann', words: ['Erika', 'Mustermann'] }]);
    expect(wordRuns(texts[1]?.items ?? [], ['Erika', 'Mustermann'])).toEqual([0, 1]);
  });

  it('three states before saving: open, the words barred („Wörter einzeln schwärzen“), not meant', () => {
    const open = redactionSummary({ marks: [term], texts, facts: FACTS, state: EMPTY_MARKINGS });
    expect(open.split.map((s) => [s.page, s.covered])).toEqual([[2, false]]);
    expect(splitState(open.split[0] as never, {})).toBe('offen');
    expect(splitState(open.split[0] as never, { [splitKey(2, 'Erika Mustermann')]: true })).toBe('nicht-gemeint');
    // the words' runs marked as areas on page 2
    const areas: RedactionMark[] = (texts[1]?.items ?? []).map((it, k) => ({ id: `w${k}`, seite: 2, rechteck: itemBox(it) as never }));
    const barred = redactionSummary({ marks: [term, ...areas], texts, facts: FACTS, state: EMPTY_MARKINGS });
    expect(barred.split.map((s) => [s.page, s.covered])).toEqual([[2, true]]);
    expect(splitState(barred.split[0] as never, {})).toBe('geschwaerzt');
    // one word left uncovered: still open
    const half = redactionSummary({ marks: [term, areas[0] as RedactionMark], texts, facts: FACTS, state: EMPTY_MARKINGS });
    expect(splitState(half.split[0] as never, {})).toBe('offen');
  });
});

describe('the plan with the pixel proof', () => {
  const FACTS: RedactionFactsIn = { pages: [{ annotations: 0 }], outline: [], labels: null, info: [], xmp: false, documentParts: [] };
  const texts = [{ page: 1, items: [item('Bauherr Erika Mustermann', 60, 700, 140)] }];
  const term: RedactionMark = { id: 't', seite: 1, rechteck: itemBox(texts[0]?.items[0] as never) as never, begriff: 'Mustermann' };
  const area: RedactionMark = { id: 'a', seite: 1, rechteck: { x0: 50, y0: 300, x1: 400, y1: 500 } };
  const s = redactionSummary({ marks: [term, area], texts, facts: FACTS, state: EMPTY_MARKINGS });

  it('without a proof a page with a text hit is not proven; the writer’s copy says the same', () => {
    const plan = redactionPlan(s, [term, area], {});
    expect(plan[0]).toMatchObject({ whole: false, pixelProof: false, grown: [], overhang: null });
    expect(uncoveredHits(plan)).toEqual([]);
    expect(unprovenPages(plan)).toEqual([1]);
    expect(writerUnproven(plan)).toEqual([1]);
  });

  it('a proof that covers (bars grown): proven, the grown bars in the plan', () => {
    const grown = [{ x0: 200, y0: 710, x1: 230, y1: 730 }];
    const plan = redactionPlan(s, [term, area], {}, () => false, () => ({ covered: true, grown, why: null }));
    expect(plan[0]).toMatchObject({ whole: false, pixelProof: true, grown, overhang: null });
    expect(unprovenPages(plan)).toEqual([]);
    expect(writerUnproven(plan)).toEqual([]);
  });

  it('a proof that fails: the page is blackened as a whole, with the reason; her own areas and her look take it over', () => {
    const failed = () => ({ covered: false, grown: [], why: 'zu-gross' as const });
    const plan = redactionPlan(s, [term, area], {}, () => false, failed);
    expect(plan[0]).toMatchObject({ whole: true, overhang: 'zu-gross', unplaced: false });
    expect(unprovenPages(plan)).toEqual([]);
    const taken = redactionPlan(s, [term, area], { [takeOverKey(1)]: true }, () => false, failed);
    expect(taken[0]).toMatchObject({ whole: false, takenOver: true, looked: false });
    expect(unprovenPages(taken)).toEqual([1]);
    const looked = redactionPlan(s, [term, area], { [takeOverKey(1)]: true }, () => true, failed);
    expect(unprovenPages(looked)).toEqual([]);
    expect(writerUnproven(looked)).toEqual([]);
  });

  it('a page with areas only (no text hit) needs no proof', () => {
    const only = redactionSummary({ marks: [area], texts: [{ page: 1, items: [] }], facts: FACTS, state: EMPTY_MARKINGS });
    expect(unprovenPages(redactionPlan(only, [area], {}))).toEqual([]);
  });
});
