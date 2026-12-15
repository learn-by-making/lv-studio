import { PDFDocument, PDFName } from '@cantoo/pdf-lib';
import { describe, expect, it } from 'vitest';
import { annotationNames } from './names.js';
import type { PdfAnnotationDraft } from './draft.js';
import { operatorCount, pageText, planPdf, readAnnotations, type PdfJsAnnotation } from './test-read.js';
import { writeAnnotations } from './write.js';

const BLUE = [0.24, 0.44, 0.66] as const;
const stroke = { colour: BLUE, width: 1.5, dash: [] as number[] };
const base = { author: 'JA', day: '2026-12-09', stroke };

/** One draft of each subtype the PDF tool writes, on page 1 of the plan (fictional values). */
const DRAFTS: PdfAnnotationDraft[] = [
  { ...base, name: 'lvstudio:m1', page: 1, subtype: 'Line', subject: 'Länge', contents: ['Sockelleiste Flur', 'Länge: 12,40 m'], points: [{ x: 100, y: 200 }, { x: 400, y: 200 }], label: { text: '12,40 m', at: { x: 250, y: 200 } } },
  { ...base, name: 'lvstudio:m2', page: 1, subtype: 'PolyLine', subject: 'Polylinie', contents: ['Kabelweg'], points: [{ x: 100, y: 300 }, { x: 200, y: 350 }, { x: 300, y: 300 }], stroke: { ...stroke, dash: [6, 3] } },
  {
    ...base,
    name: 'lvstudio:m3',
    page: 1,
    subtype: 'Polygon',
    subject: 'Fläche',
    contents: ['Flur', 'Fläche: 24,60 m²'],
    points: [{ x: 100, y: 200 }, { x: 900, y: 200 }, { x: 900, y: 600 }, { x: 100, y: 600 }],
    fill: { colour: BLUE, opacity: 0.12 },
    inner: [{ points: [{ x: 200, y: 300 }, { x: 260, y: 300 }, { x: 260, y: 360 }], hole: true }],
  },
  { ...base, name: 'lvstudio:m4', page: 1, subtype: 'Polygon', subject: 'Wolke', contents: ['Index a'], points: [{ x: 500, y: 400 }, { x: 600, y: 400 }, { x: 600, y: 480 }, { x: 500, y: 480 }], cloud: true },
  { ...base, name: 'lvstudio:m5', page: 1, subtype: 'Circle', subject: 'Zählen', contents: ['Bodentank, 1 von 2'], points: [], box: { x0: 295, y0: 495, x1: 305, y1: 505 } },
  { ...base, name: 'lvstudio:m5#2', page: 1, subtype: 'Circle', subject: 'Zählen', contents: ['Bodentank, 2 von 2'], points: [], box: { x0: 395, y0: 495, x1: 405, y1: 505 }, groupWith: 'lvstudio:m5' },
  { ...base, name: 'lvstudio:m6', page: 1, subtype: 'FreeText', subject: 'Text', contents: ['Achtung Gefälle'], points: [{ x: 700, y: 300 }], text: { lines: ['Achtung Gefälle'], size: 10 } },
  { ...base, name: 'lvstudio:m7', page: 1, subtype: 'FreeText', subject: 'Legende', contents: ['Bodenbelag', 'Linoleum 2,5 mm'], points: [{ x: 950, y: 700 }], calloutTip: { x: 880, y: 580 }, text: { lines: ['Bodenbelag', 'Linoleum 2,5 mm'], size: 9, boldFirst: true } },
  { ...base, name: 'lvstudio:m8', page: 1, subtype: 'Stamp', subject: 'Stempel', contents: ['GEPRÜFT · JA · 09.12.2026'], points: [{ x: 1000, y: 150 }], text: { lines: ['GEPRÜFT · JA · 09.12.2026'], size: 10 } },
  { ...base, name: 'lvstudio:k1', page: 2, subtype: 'Highlight', subject: 'Hervorheben', contents: ['Raumname prüfen'], points: [], boxes: [{ x0: 118, y0: 606, x1: 200, y1: 618 }], fill: { colour: [0.98, 0.91, 0.65], opacity: 1 } },
  { ...base, name: 'lvstudio:k2', page: 2, subtype: 'Underline', subject: 'Unterstreichen', contents: ['unterstrichen'], points: [], boxes: [{ x0: 118, y0: 606, x1: 200, y1: 618 }, { x0: 118, y0: 590, x1: 160, y1: 602 }] },
  { ...base, name: 'lvstudio:k3', page: 2, subtype: 'StrikeOut', subject: 'Durchstreichen', contents: ['entfällt'], points: [], boxes: [{ x0: 118, y0: 606, x1: 200, y1: 618 }] },
  { ...base, name: 'lvstudio:k4', page: 2, subtype: 'Text', subject: 'Notiz', contents: ['Notiz 4', 'Höhe vor Ort messen'], points: [{ x: 500, y: 500 }], fill: { colour: [1, 0.97, 0.84], opacity: 1 } },
  { ...base, author: 'MB', name: 'lvstudio:k4/antwort-1', page: 2, subtype: 'Text', subject: 'Antwort', contents: ['erledigt am 10.12.'], points: [{ x: 500, y: 500 }], replyTo: 'lvstudio:k4' },
  { ...base, author: '', name: 'lvstudio:m9', page: 2, subtype: 'Square', subject: 'Rechteck', contents: ['ohne Kürzel'], points: [], box: { x0: 600, y0: 300, x1: 700, y1: 360 } },
];

const byName = async (bytes: Uint8Array) => {
  const pages = await readAnnotations(bytes);
  const names = await annotationNames(bytes);
  const found = new Map<string, PdfJsAnnotation & { page: number }>();
  pages.forEach((list, i) => {
    for (const a of list) found.set(names.get(a.id) ?? a.id, { ...a, page: i + 1 });
  });
  return found;
};

const inside = (rect: number[], x: number, y: number) => x >= (rect[0] as number) - 0.01 && x <= (rect[2] as number) + 0.01 && y >= (rect[1] as number) - 0.01 && y <= (rect[3] as number) + 0.01;

describe('writeAnnotations: written, then read back by pdf.js', () => {
  it('every kind comes back with its type, place, text, author and date', async () => {
    const original = planPdf();
    const copy = original.slice();
    const r = await writeAnnotations(original, DRAFTS, { flatten: false });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.written).toBe(DRAFTS.length);
    expect(r.skipped).toEqual([]);
    // the original is never changed
    expect(original).toEqual(copy);
    const found = await byName(r.bytes);
    expect(found.size).toBe(DRAFTS.length);
    for (const d of DRAFTS) {
      const a = found.get(d.name);
      expect(a, d.name).toBeDefined();
      if (!a) continue;
      expect(a.page).toBe(d.page);
      expect(a.subtype).toBe(d.subtype);
      // a grouped annotation shows its group's text (Table 170: Contents is a group attribute of the primary)
      const primary = d.groupWith ? DRAFTS.find((x) => x.name === d.groupWith) : d;
      expect(a.contentsObj?.str).toBe(primary?.contents.join('\r'));
      expect(a.titleObj?.str ?? '').toBe(d.author);
      expect(a.creationDate).toBe('D:20261209');
      expect(a.modificationDate).toBe('D:20261209');
      expect(a.hasAppearance).toBe(true);
      for (const p of d.points) expect(inside(a.rect, p.x, p.y), `${d.name} rect`).toBe(true);
    }
    const line = found.get('lvstudio:m1') as PdfJsAnnotation;
    expect(line.lineCoordinates).toEqual([100, 200, 400, 200]);
    expect(line.borderStyle?.width).toBe(1.5);
    const poly = found.get('lvstudio:m2') as PdfJsAnnotation;
    expect(Array.from(poly.vertices ?? [])).toEqual([100, 300, 200, 350, 300, 300]);
    expect(poly.borderStyle?.dashArray).toEqual([6, 3]);
    expect(Array.from((found.get('lvstudio:m3') as PdfJsAnnotation).vertices ?? [])).toEqual([100, 200, 900, 200, 900, 600, 100, 600]);
    expect((found.get('lvstudio:m4') as PdfJsAnnotation).it).toBe('PolygonCloud');
    expect((found.get('lvstudio:m7') as PdfJsAnnotation).it).toBe('FreeTextCallout');
    const second = found.get('lvstudio:m5#2') as PdfJsAnnotation;
    expect(second.inReplyTo).toBe((found.get('lvstudio:m5') as PdfJsAnnotation).id);
    expect(second.replyType).toBe('Group');
    const reply = found.get('lvstudio:k4/antwort-1') as PdfJsAnnotation;
    expect(reply.inReplyTo).toBe((found.get('lvstudio:k4') as PdfJsAnnotation).id);
    expect(reply.replyType).toBe('R');
    const under = found.get('lvstudio:k2') as PdfJsAnnotation;
    expect(Array.from(under.quadPoints ?? [])).toEqual([118, 618, 200, 618, 118, 606, 200, 606, 118, 602, 160, 602, 118, 590, 160, 590]);
    const square = found.get('lvstudio:m9') as PdfJsAnnotation;
    expect(square.rect[0]).toBeLessThanOrEqual(600);
    expect(square.rect[2]).toBeGreaterThanOrEqual(700);
  });

  it('a draft that cannot be written is named with its reason; the others are written', async () => {
    const r = await writeAnnotations(planPdf(), [DRAFTS[0] as PdfAnnotationDraft, { ...(DRAFTS[0] as PdfAnnotationDraft), name: 'lvstudio:x', page: 7 }, { ...(DRAFTS[1] as PdfAnnotationDraft), name: 'lvstudio:y', points: [{ x: 1, y: 1 }] }], { flatten: false });
    expect(r.ok && r.written).toBe(1);
    expect(r.ok && r.skipped).toEqual([
      { name: 'lvstudio:x', reason: 'Seite 7 gibt es in dieser PDF nicht.' },
      { name: 'lvstudio:y', reason: 'Eine Polylinie braucht mindestens zwei Punkte.' },
    ]);
  });

  it('what is not a PDF is refused in words, never thrown', async () => {
    const r = await writeAnnotations(new TextEncoder().encode('kein PDF'), DRAFTS, { flatten: false });
    expect(r.ok).toBe(false);
    expect(!r.ok && r.reason).toMatch(/^Die PDF ließ sich nicht zum Schreiben öffnen/);
  });
});

describe('fest eingebrannt', () => {
  it('has no annotation, and the page draws more than before: the appearances are in its content', async () => {
    const original = planPdf();
    const before = await operatorCount(original, 1);
    const r = await writeAnnotations(original, DRAFTS, { flatten: true });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const pages = await readAnnotations(r.bytes);
    expect(pages.flat()).toEqual([]);
    expect(await operatorCount(r.bytes, 1)).toBeGreaterThan(before + 50);
    // the words of a stamp and of a text are on the page now (Helvetica, WinAnsi)
    const text = await pageText(r.bytes, 1);
    expect(text).toContain('GEPRÜFT');
    expect(text).toContain('Achtung Gefälle');
    expect(text).toContain('12,40 m');
  });

  it('a letter Helvetica cannot write becomes its nearest or „?“, never an error', async () => {
    const d: PdfAnnotationDraft = { ...(DRAFTS[6] as PdfAnnotationDraft), text: { lines: ['24,60 m² − 2 Abzüge ≈ 20 → ok'], size: 10 } };
    const r = await writeAnnotations(planPdf(), [d], { flatten: true });
    expect(r.ok).toBe(true);
    if (r.ok) expect(await pageText(r.bytes, 1)).toContain('24,60 m² - 2 Abzüge ? 20 -> ok');
  });
});

describe('what the written dictionaries hold (read with the library)', () => {
  it('a cloud has its border effect, a line its BS, every annotation the Print flag and a name', async () => {
    const r = await writeAnnotations(planPdf(), DRAFTS.slice(0, 4), { flatten: false });
    if (!r.ok) throw new Error(r.reason);
    const doc = await PDFDocument.load(r.bytes);
    const annots = doc.getPage(0).node.Annots();
    const dicts = (annots?.asArray() ?? []).map((ref) => doc.context.lookup(ref) as import('@cantoo/pdf-lib').PDFDict);
    const cloud = dicts[3];
    const be = cloud?.lookup(PDFName.of('BE')) as import('@cantoo/pdf-lib').PDFDict;
    expect(be.get(PDFName.of('S'))?.toString()).toBe('/C');
    expect(be.get(PDFName.of('I'))?.toString()).toBe('1');
    for (const d of dicts) {
      expect(d.get(PDFName.of('F'))?.toString()).toBe('4');
      expect(d.get(PDFName.of('Type'))?.toString()).toBe('/Annot');
    }
    expect([...(await annotationNames(r.bytes)).values()]).toEqual(DRAFTS.slice(0, 4).map((d) => d.name));
  });
});
