import { writeAnnotations, annotationNames, type PdfAnnotationDraft } from '@lv-studio/pdf-aendern';
import { EMPTY_MARKINGS, examplePdf, exampleMarkingFile, foreignToList, markupRow, othersSentence, pdfAnnotationDrafts, readForeign, takeOverForeign } from '@lv-studio/plaene';
import { describe, expect, it } from 'vitest';
import { operatorCount, readAnnotations, withLink } from '@lv-studio/pdf-aendern/test-support';

/*
 * PW8 end to end, as the PDF tool does it: the markings of the example plan (every kind of marking, fictional) become
 * drafts (plaene), are written into a new PDF (pdf-aendern), read back by pdf.js — the reader the tool shows with —
 * and read again as the tool reads an opened PDF's annotations (plaene's `readForeign`).
 */

const DAY = '2026-12-09';

async function readBack(bytes: Uint8Array) {
  const pages = await readAnnotations(bytes);
  const names = await annotationNames(bytes);
  return { pages, names, read: readForeign(pages.map((annotations, i) => ({ page: i + 1, annotations })), names) };
}

describe('Als PDF mit Markierungen speichern: write → read', () => {
  it('every marking of the example comes back as its annotation, with its value in the text; the original stays as it was', async () => {
    const pdf = examplePdf();
    const before = pdf.slice();
    const state = exampleMarkingFile().state;
    const out = pdfAnnotationDrafts(state, { author: 'JA', day: DAY });
    expect(out.markings).toBe(state.markups.length);
    const r = await writeAnnotations(pdf, out.drafts, { flatten: false });
    if (!r.ok) throw new Error(r.reason);
    expect(r.skipped).toEqual([]);
    expect(pdf).toEqual(before);
    const { pages, names } = await readBack(r.bytes);
    const all = pages.flat();
    expect(all).toHaveLength(out.drafts.length);
    const byName = new Map(all.map((a) => [names.get(a.id) as string, a]));
    for (const d of out.drafts) {
      const a = byName.get(d.name);
      expect(a?.subtype, d.name).toBe(d.subtype);
      if (!d.groupWith) expect(a?.contentsObj?.str, d.name).toBe(d.contents.join('\r'));
      expect(a?.titleObj?.str ?? '', d.name).toBe(d.author);
      expect(a?.modificationDate, d.name).toBe(`D:${d.day.replaceAll('-', '')}`);
    }
    // a measured value stands in the text, with its unit and Rechenweg; a missing one with its reason, never 0
    for (const m of state.markups) {
      const row = markupRow(m, state.calibrations.get(m.seite), state.regions);
      const text = byName.get(`lvstudio:${m.id}`)?.contentsObj?.str ?? '';
      if (row.wert !== null && row.einheit !== '') expect(text, m.id).toMatch(/: \d[\d.,]* (m|m²|m³|St)\r|: \d+,\d°\r/);
      if (row.wert === null && row.grund) expect(text, m.id).toContain('ohne Wert');
    }
  });

  it('with the marking file loaded, the tool’s own annotations are not listed again; without it, each is listed once', async () => {
    const state = exampleMarkingFile().state;
    const out = pdfAnnotationDrafts(state, { author: 'JA', day: DAY });
    const r = await writeAnnotations(examplePdf(), out.drafts, { flatten: false });
    if (!r.ok) throw new Error(r.reason);
    const { read } = await readBack(r.bytes);
    expect(foreignToList(read, state, 'markierungen')).toEqual([]);
    expect(foreignToList(read, state, 'kommentare')).toEqual([]);
    // grouped count marks are one entry; everything else one each
    const grouped = out.drafts.filter((d) => d.groupWith).length;
    const listed = [...foreignToList(read, EMPTY_MARKINGS, 'markierungen'), ...foreignToList(read, EMPTY_MARKINGS, 'kommentare')];
    expect(listed).toHaveLength(out.drafts.length - grouped);
  });

  it('fest eingebrannt: no annotation is left, and the page draws the markings in its content', async () => {
    const pdf = examplePdf();
    const out = pdfAnnotationDrafts(exampleMarkingFile().state, { author: 'JA', day: DAY });
    const r = await writeAnnotations(pdf, out.drafts, { flatten: true });
    if (!r.ok) throw new Error(r.reason);
    expect((await readAnnotations(r.bytes)).flat()).toEqual([]);
    expect(await operatorCount(r.bytes, 1)).toBeGreaterThan((await operatorCount(pdf, 1)) + out.drafts.length);
  });
});

/** An invented PDF as another office sends it: its notes, marks and drawings, by other people, and a link. */
async function foreignPdf(): Promise<Uint8Array> {
  const look = { colour: [0.8, 0.1, 0.1] as const, width: 1, dash: [] as number[] };
  const drafts: PdfAnnotationDraft[] = [
    { name: 'fremd-1', page: 1, subtype: 'Line', subject: 'Length Measurement', contents: ['12,40 m (Maßstab des anderen Programms)'], author: 'M. Berger', day: '2026-12-01', stroke: look, points: [{ x: 100, y: 100 }, { x: 400, y: 100 }] },
    { name: 'fremd-2', page: 1, subtype: 'Polygon', subject: 'Cloud', contents: ['Index b'], author: 'M. Berger', day: '2026-12-01', stroke: look, points: [{ x: 500, y: 300 }, { x: 600, y: 300 }, { x: 600, y: 380 }], cloud: true },
    { name: 'fremd-3', page: 1, subtype: 'Text', subject: 'Note', contents: ['Bitte Höhe prüfen'], author: 'K. Sommer', day: '2026-12-02', stroke: look, points: [{ x: 700, y: 400 }] },
    { name: 'fremd-4', page: 1, subtype: 'Text', subject: 'Reply', contents: ['geprüft, 2,75 m'], author: 'M. Berger', day: '2026-12-03', stroke: look, points: [{ x: 700, y: 400 }], replyTo: 'fremd-3' },
    { name: 'fremd-5', page: 1, subtype: 'Highlight', subject: 'Highlight', contents: ['Güte?'], author: '', day: '2026-12-02', stroke: look, points: [], boxes: [{ x0: 100, y0: 500, x1: 300, y1: 512 }] },
  ];
  const r = await writeAnnotations(examplePdf(), drafts, { flatten: false });
  if (!r.ok) throw new Error(r.reason);
  return withLink(r.bytes);
}

describe('Kommentare aus der PDF lesen', () => {
  it('reads author, date and text; names the link it does not show; reading changes nothing', async () => {
    const pdf = await foreignPdf();
    const before = pdf.slice();
    const { read } = await readBack(pdf);
    expect(pdf).toEqual(before);
    expect(foreignToList(read, EMPTY_MARKINGS, 'markierungen').map((f) => [f.art, f.verfasser, f.datum, f.wolke])).toEqual([
      ['Line', 'M. Berger', '2026-12-01', false],
      ['Polygon', 'M. Berger', '2026-12-01', true],
    ]);
    const comments = foreignToList(read, EMPTY_MARKINGS, 'kommentare');
    expect(comments.map((f) => [f.art, f.inhalt, f.verfasser])).toEqual([
      ['Text', 'Bitte Höhe prüfen', 'K. Sommer'],
      ['Highlight', 'Güte?', ''],
    ]);
    expect(comments[0]?.antworten.map((a) => [a.text, a.verfasser, a.datum])).toEqual([['geprüft, 2,75 m', 'M. Berger', '2026-12-03']]);
    expect(othersSentence(read)).toBe('Eine weitere Anmerkung (Link) wird nicht gezeigt.');
  });

  it('a foreign measurement taken over is never a quantity of its own: its value is ours, from our scale, or none', async () => {
    const { read } = await readBack(await foreignPdf());
    const line = foreignToList(read, EMPTY_MARKINGS, 'markierungen')[0];
    if (!line) throw new Error('keine Linie');
    const t = takeOverForeign(line, EMPTY_MARKINGS, 'm1', DAY);
    if (t.kind !== 'markierung') throw new Error('keine Markierung');
    expect(t.markup.art).toBe('strecke');
    expect(t.markup.punkte).toEqual([{ x: 100, y: 100 }, { x: 400, y: 100 }]);
    expect(t.markup.notiz).toContain('12,40 m (Maßstab des anderen Programms)');
    // the example's page is 1:50 (1 pt = 0.3528 mm × 50): 300 pt are 5,29 m on our scale, not the 12,40 m of the text
    const cal = exampleMarkingFile().state.calibrations.get(1);
    const ours = markupRow(t.markup, cal);
    expect(ours.wert).toBeCloseTo(300 * (cal?.meterJeEinheit ?? 0), 6);
    expect(ours.wert).not.toBeCloseTo(12.4, 1);
    const none = markupRow(t.markup, undefined);
    expect(none.wert).toBeNull();
    expect(none.grund).toBeTruthy();
    // taken over, it is not listed again
    const state = { ...EMPTY_MARKINGS, markups: [t.markup] };
    expect(foreignToList(read, state, 'markierungen').map((f) => f.art)).toEqual(['Polygon']);
  });
});
