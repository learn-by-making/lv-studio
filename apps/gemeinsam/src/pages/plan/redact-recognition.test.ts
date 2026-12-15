// @vitest-environment jsdom
import { type PictureReading, setRedactionReleasedForTests, takeOverKey, type TextRecognition, uncheckedKey } from '@lv-studio/plaene';
import { waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { jpegFixture, PDFDocument, StandardFonts } from '@lv-studio/pdf-aendern/test-support';
import { TEXTS_PLANVIEWER } from '../texts-planviewer.js';
import { drawResults, planNow, prepareRedaction, redactAndSave, type RedactionRenderer } from './redact.js';
import { textBoxPixels } from './redact-test-render.js';
import { type PagePictures, PlanDesk, type PlanSession } from './session.js';

/*
 * „Schwärzen“ with the host's text recognition (PW15), with a FAKE recognition: the self-check reads the result pictures
 * (and, for a term, the scanned pages left as they are) and handles a redacted text read outside the bars like a hit not
 * covered. Without the recognition nothing changes (the redaction's own tests are the proof; one case here too).
 */

vi.mock('../../pdf-display.js', async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const bound = <T extends object>(o: T, over: Record<string, unknown>): T =>
    new Proxy(o, {
      get: (t, k) => {
        if (typeof k === 'string' && k in over) return over[k];
        const v = (t as Record<string | symbol, unknown>)[k];
        return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
      },
    });
  return {
    openPdf: async (bytes: Uint8Array) => {
      const doc = await pdfjs.getDocument({ data: bytes.slice(), verbosity: 0 }).promise;
      return bound(doc, {
        getPage: async (n: number) => bound(await doc.getPage(n), { render: () => ({ promise: Promise.resolve(), cancel: () => undefined }) }),
      });
    },
  };
});
const handed = vi.hoisted(() => [] as { name: string; content: Uint8Array | string }[]);
vi.mock('../../controls/download.js', () => ({ download: (name: string, content: Uint8Array | string) => handed.push({ name, content }) }));

afterEach(() => {
  handed.length = 0;
});

// „Schwärzen“ switched on for these tests, whatever the release switch says (`release.ts` of plaene)
beforeAll(() => setRedactionReleasedForTests(true));
afterAll(() => setRedactionReleasedForTests(null));

const T_OUT = { timeout: 30000 };
const W = TEXTS_PLANVIEWER.redact;
const TERM = 'Mustermann';

/** An invented PDF: page 1 has text with the term, page 2 is a scan (a picture only, no text). A4. */
async function twoPages(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const p1 = doc.addPage([595.28, 841.89]);
  p1.drawText('Grundriss EG (erfunden)', { x: 60, y: 780, size: 16, font });
  p1.drawText(`Bauherr: Erika ${TERM}`, { x: 60, y: 600, size: 12, font });
  const p2 = doc.addPage([595.28, 841.89]);
  const img = await doc.embedJpg(jpegFixture(true));
  p2.drawImage(img, { x: 0, y: 0, width: 595.28, height: 841.89 });
  return doc.save();
}

/**
 * The result pictures as the canvas would draw them, without a canvas: white, a quarter point per pixel, a black box
 * over each text item (in the proof's second drawing without the hidden ones: `textBoxPixels`); decoded as white.
 */
const whitePixels = (doc: unknown, page: number, opts?: { optionalContent?: unknown }) => textBoxPixels(doc, page, opts, 0.25);
const RENDER: RedactionRenderer = {
  pixels: whitePixels,
  jpeg: async () => jpegFixture(true),
  decode: async () => ({ data: new Uint8ClampedArray(149 * 211 * 4).fill(255), width: 149, height: 211 }),
};

/** A scanned page's picture for the recognition (72 dpi). */
const PICTURES: PagePictures = {
  picture: async () => ({ data: new Uint8ClampedArray(4), width: 595, height: 842, transform: [1, 0, 0, -1, 0, 842], dpi: 72 }),
};

/**
 * A fake recognition: in a result picture (149 px wide) it reads the term at the top left, outside every bar, when
 * `leak`; on a scanned page's picture (595 px) it reads the term when `onScan`.
 */
function fakeRecognition(opts: { leak: boolean; onScan: boolean }): TextRecognition & { reads: number[] } {
  const word = (text: string, x0: number, y0: number, x1: number, y1: number) => ({ text, box: { x0, y0, x1, y1 }, confidence: 90, line: 0 });
  const r = {
    engine: 'Testverfahren',
    reads: [] as number[],
    unavailable: () => null,
    read: async (p: { width: number }): Promise<PictureReading> => {
      r.reads.push(p.width);
      if (p.width === 149) return { words: opts.leak ? [word('Erika', 2, 2, 14, 6), word(TERM, 15, 2, 40, 6)] : [word('Grundriss', 15, 10, 50, 15)], lines: 1, turn: 0 };
      return { words: opts.onScan ? [word('Ansprechpartnerin', 50, 100, 200, 112), word(TERM, 210, 100, 300, 112)] : [word('Ansicht', 50, 100, 120, 112)], lines: 1, turn: 0 };
    },
    cancel: () => undefined,
  };
  return r;
}

/**
 * (fifth review) The planner's word on the scan of page 2, which the term was not found on: she looked at it, the term is
 * not there (`uncheckedKey`) — saving waits for it.
 */
const lookedAtScan = (s: PlanSession) => s.setRedact({ keep: { ...s.get().redact.keep, [uncheckedKey(2)]: true } });

async function openWith(recognition: TextRecognition | null): Promise<PlanSession> {
  const desk = new PlanDesk(recognition ? { recognition, pictures: PICTURES } : {});
  const s = desk.open('Privat.pdf', await twoPages());
  s.open();
  await waitFor(() => expect(s.get().doc).not.toBeNull(), T_OUT);
  return s;
}

describe('Schwärzen mit der Texterkennung des Gastgebers (PW15)', () => {
  it('nichts außerhalb der Balken gelesen: gespeichert, mit dem Satz, dass die Bilder gelesen wurden und das Lesen Text übersehen kann', async () => {
    const rec = fakeRecognition({ leak: false, onScan: false });
    const s = await openWith(rec);
    expect(await s.markTermHits(TERM)).toBeGreaterThan(0);
    await prepareRedaction(s, RENDER);
    await waitFor(() => expect(s.get().redact.read?.reading).toBe(false), T_OUT);
    // the result picture of page 1 and the scan of page 2 (left as it is) were read
    expect(rec.reads).toEqual([149, 595]);
    expect(planNow(s)?.find((p) => p.page === 1)).toMatchObject({ whole: false, overhang: null });
    // (fifth review) the scan of page 2, read by the recognition, the term not found there: listed so, and she decides
    expect(s.get().redact.check?.summary?.unchecked).toEqual([{ page: 2, key: uncheckedKey(2), why: 'ohne-text', area: false }]);
    expect(await redactAndSave(s, W)).toEqual({ ok: false, text: W.uncheckedOpen([2]) });
    lookedAtScan(s);
    const r = await redactAndSave(s, W);
    expect(r.ok).toBe(true);
    expect(r.text).toContain('hat zusätzlich die Texterkennung gelesen');
    expect(r.text).toContain('kann Text übersehen');
    expect(r.text).toContain(W.scansSaid({ looked: [2], whole: [], areas: [], read: [2] }));
    expect(W.scansSaid({ looked: [2], whole: [], areas: [], read: [2] })).toBe('Die Bilder der Scans (Seite 2) hat das Werkzeug mit der Texterkennung gelesen; diese kann Text übersehen. Seite 2: von Ihnen angesehen.');
  }, 60000);

  it('der Begriff im Ergebnisbild außerhalb der Balken: die Seite wird ganz geschwärzt, oder ihre eigenen Bereiche erst nach dem Ansehen', async () => {
    const s = await openWith(fakeRecognition({ leak: true, onScan: false }));
    await s.markTermHits(TERM);
    await prepareRedaction(s, RENDER);
    await waitFor(() => expect(s.get().redact.read?.reading).toBe(false), T_OUT);
    const p1 = planNow(s)?.find((p) => p.page === 1);
    expect(p1).toMatchObject({ whole: true, overhang: 'erkannt' });
    expect(W.overhang(1, 'erkannt')).toBe('Auf dem Ergebnisbild von Seite 1 liest die Texterkennung geschwärzten Text außerhalb der Balken; die Seite wird ganz geschwärzt.');
    // her own area, taken over: drawn and read again, written only once she looked at it
    s.addRedactionArea(1, { x0: 50, y0: 590, x1: 300, y1: 620 });
    await prepareRedaction(s, RENDER);
    s.setRedact({ keep: { [takeOverKey(1)]: true } });
    await drawResults(s, RENDER);
    const taken = planNow(s)?.find((p) => p.page === 1);
    expect(taken).toMatchObject({ whole: false, takenOver: true, overhang: 'erkannt' });
    lookedAtScan(s);
    const refused = await redactAndSave(s, W);
    expect(refused).toEqual({ ok: false, text: W.lookFirst([1]) });
    const key = s.get().redact.results.images.find((i) => i.page === 1)?.key as string;
    s.setRedact({ looked: { 1: key } });
    const r = await redactAndSave(s, W);
    expect(r.ok).toBe(true);
  }, 60000);

  // (fifth review) changed: a term the recognition reads in a scan left as it is no longer stops saving with a sentence;
  // that page is not kept — blackened as a whole by default, or her own areas on it and the picture looked at
  it('der Begriff auf einem Scan, der nicht geschwärzt würde: die Seite wird ganz geschwärzt (oder ihre Bereiche, angesehen), nicht behalten', async () => {
    const s = await openWith(fakeRecognition({ leak: false, onScan: true }));
    await s.markTermHits(TERM);
    await prepareRedaction(s, RENDER);
    await waitFor(() => expect(s.get().redact.read?.reading).toBe(false), T_OUT);
    expect(s.get().redact.read?.untouched).toEqual({ 2: [TERM] });
    // no question left for page 2: the recognition decided it is not kept
    expect(planNow(s)?.find((p) => p.page === 2)).toMatchObject({ whole: true, unplaced: true, wholeAsked: true });
    const r = await redactAndSave(s, W);
    expect(r.ok).toBe(true);
    expect(r.text).toContain(W.wholeWritten([2]));
    expect(handed.map((h) => h.name)).toEqual(['Privat_geschwaerzt.pdf']);
    // „Bereich setzen“ instead: with her own area on page 2 the page is a picture with that area (decided: „Ihr Bereich“),
    // and its result picture is what the recognition reads
    const t = await openWith(fakeRecognition({ leak: false, onScan: true }));
    await t.markTermHits(TERM);
    t.addRedactionArea(2, { x0: 40, y0: 700, x1: 300, y1: 760 });
    await prepareRedaction(t, RENDER);
    await waitFor(() => expect(t.get().redact.read?.reading).toBe(false), T_OUT);
    expect(t.get().redact.check?.summary?.unchecked).toEqual([{ page: 2, key: uncheckedKey(2), why: 'ohne-text', area: true }]);
    expect(planNow(t)?.find((p) => p.page === 2)).toMatchObject({ whole: false, own: [{ x0: 40, y0: 700, x1: 300, y1: 760 }] });
    const w = await redactAndSave(t, W);
    expect(w.ok).toBe(true);
    expect(w.text).toContain('Seite 2: Ihre Bereiche.');
  }, 60000);

  it('Lesen fehlgeschlagen (viertes Gutachten): gespeichert mit dem Satz — der Nachweis in Bildpunkten gilt trotzdem; ohne ihn wird die Seite ganz geschwärzt', async () => {
    const broken = { ...RENDER, decode: async () => 'ohne-leinwand' as const };
    const s = await openWith(fakeRecognition({ leak: false, onScan: false }));
    await s.markTermHits(TERM);
    await prepareRedaction(s, broken);
    await waitFor(() => expect(s.get().redact.read?.reading).toBe(false), T_OUT);
    expect(s.get().redact.read?.failed).toBe('ohne-leinwand');
    expect(planNow(s)?.find((p) => p.page === 1)).toMatchObject({ whole: false, pixelProof: true, pixelChecked: true, overhang: null });
    lookedAtScan(s);
    const r = await redactAndSave(s, W);
    expect(r.ok).toBe(true);
    expect(r.text).toContain('konnte die Bilder nicht lesen');
    // the same with a second drawing that hides nothing (the proof cannot be made): the page goes whole, reading or not
    const blind = { ...broken, pixels: (doc: unknown, page: number) => whitePixels(doc, page) };
    const t = await openWith(fakeRecognition({ leak: false, onScan: false }));
    await t.markTermHits(TERM);
    await prepareRedaction(t, blind);
    await waitFor(() => expect(t.get().redact.read?.reading).toBe(false), T_OUT);
    expect(planNow(t)?.find((p) => p.page === 1)).toMatchObject({ whole: true, pixelChecked: false, overhang: 'nicht-zuordenbar' });
    lookedAtScan(t);
    const w = await redactAndSave(t, W);
    expect(w.ok).toBe(true);
    expect(w.text).toContain(W.wholeWritten([1]));
  }, 60000);

  it('ohne Erkennung: nichts gelesen, kein Satz dazu, gespeichert wie bisher', async () => {
    const s = await openWith(null);
    await s.markTermHits(TERM);
    await prepareRedaction(s, RENDER);
    await waitFor(() => expect(s.get().redact.results.drawing).toBeNull(), T_OUT);
    expect(s.get().redact.read).toBeUndefined();
    lookedAtScan(s);
    const r = await redactAndSave(s, W);
    expect(r.ok).toBe(true);
    expect(r.text).not.toContain('Texterkennung');
  }, 60000);
});
