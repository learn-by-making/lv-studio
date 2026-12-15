// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { type PictureReading, setRedactionReleasedForTests, type TextRecognition, uncheckedKey } from '@lv-studio/plaene';
import { jpegFixture, PDFDocument, PDFName, StandardFonts } from '@lv-studio/pdf-aendern/test-support';
import { DesignFrame } from '../../controls/design.js';
import { BARE } from '../../controls/test-design.js';
import { TEXTS_PLANVIEWER } from '../texts-planviewer.js';
import { planNow, prepareRedaction, redactAndSave, type RedactionRenderer } from './redact.js';
import { textBoxPixels } from './redact-test-render.js';
import { ALL_LOOKED_FROM, PlanRedaction } from './redaction.js';
import { type PagePictures, PlanDesk, type PlanSession } from './session.js';

/*
 * Scanned pages before saving (fifth review), in the panel as the planner reads it: the list of the pages she looks at
 * herself with its three choices, „alle angesehen“ for many with one question that names their number, the words after
 * saving; and with a FAKE text recognition a scan with an invisible text layer whose IMAGE shows the term.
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
      return bound(doc, { getPage: async (n: number) => bound(await doc.getPage(n), { render: () => ({ promise: Promise.resolve(), cancel: () => undefined }) }) });
    },
  };
});
const handed = vi.hoisted(() => [] as { name: string; content: Uint8Array | string }[]);
vi.mock('../../controls/download.js', () => ({ download: (name: string, content: Uint8Array | string) => handed.push({ name, content }) }));

beforeAll(() => setRedactionReleasedForTests(true));
afterAll(() => setRedactionReleasedForTests(null));
afterEach(() => {
  cleanup();
  handed.length = 0;
  vi.restoreAllMocks();
});

const T_OUT = { timeout: 30000 };
const W = TEXTS_PLANVIEWER.redact;
const TERM = 'Mustermann';
const RENDER: RedactionRenderer = {
  pixels: (doc, page, opts) => textBoxPixels(doc, page, opts, 0.25),
  jpeg: async () => jpegFixture(true),
  decode: async () => ({ data: new Uint8ClampedArray(149 * 211 * 4).fill(255), width: 149, height: 211 }),
};
const one = (sel: string) => document.querySelector(`[data-test-panel] ${sel}`) as HTMLElement;
const all = (sel: string) => Array.from(document.querySelectorAll(`[data-test-panel] ${sel}`)) as HTMLElement[];
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });

/**
 * An invented PDF: `text` pages with real text (the first holds the term), then `scans` scanned pages — a picture over
 * the whole page, and, with `layer`, an invisible OCR text layer (rendering mode 3) of other words.
 */
async function document_(opts: { text: number; scans: number; layer?: string }): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 0; i < opts.text; i += 1) doc.addPage([595.28, 841.89]).drawText(i === 0 ? `Bauherr: Erika ${TERM}` : 'Anlage', { x: 60, y: 600, size: 12, font });
  const img = await doc.embedJpg(jpegFixture(true));
  const c = doc.context;
  const helv = c.register(c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
  for (let i = 0; i < opts.scans; i += 1) {
    const page = doc.addPage([595.28, 841.89]);
    page.node.set(PDFName.of('Resources'), c.obj({ XObject: { Im0: img.ref }, Font: { F1: helv } }));
    const ocr = opts.layer ? `\nBT 3 Tr /F1 12 Tf 60 700 Td (${opts.layer}) Tj ET` : '';
    page.node.set(PDFName.of('Contents'), c.register(c.flateStream(`q 595.28 0 0 841.89 0 0 cm /Im0 Do Q${ocr}`)));
  }
  return doc.save();
}

async function open(bytes: Uint8Array, recognition?: TextRecognition, pictures?: PagePictures): Promise<PlanSession> {
  const desk = new PlanDesk(recognition ? { recognition, ...(pictures ? { pictures } : {}) } : {});
  const s = desk.open('Akte.pdf', bytes);
  render(
    <DesignFrame value={{ ...BARE, services: { ...BARE.services, confirm: (q: string) => globalThis.confirm(q) } }}>
      <div data-test-panel="">
        <PlanRedaction session={s} render={RENDER} />
      </div>
    </DesignFrame>,
  );
  s.open();
  await waitFor(() => expect(s.get().doc).not.toBeNull(), T_OUT);
  return s;
}

describe('the scanned pages she looks at herself', () => {
  it('a term on page 1; pages 2–3 are scans without text: listed with the three choices; saving waits; each choice; the words after saving', async () => {
    const s = await open(await document_({ text: 1, scans: 2 }));
    await act(async () => {
      await s.markTermHits(TERM);
      await prepareRedaction(s, RENDER);
    });
    await settle();
    expect(all('[data-plan-redact-unchecked]').map((e) => [e.getAttribute('data-plan-redact-unchecked'), e.getAttribute('data-plan-redact-unchecked-why'), e.getAttribute('data-plan-redact-unchecked-state')])).toEqual([
      ['2', 'ohne-text', 'offen'],
      ['3', 'ohne-text', 'offen'],
    ]);
    expect(one('[data-plan-redact-uncheckeds]').textContent).toContain(
      'Gescannte Seiten, auf denen der Begriff nicht gefunden wurde: 2, 3. Das Werkzeug liest dort nur die Textschicht des Scanners (sie kann falsch gelesen sein) oder gar keinen Text. Bitte diese Seiten ansehen.',
    );
    // the summary's line on the term: „in jedem lesbaren Text“, not „auf jeder Seite“
    expect(one('[data-plan-redact-summary]').textContent).toContain(W.termsEverywhere([TERM], true));
    expect(W.termsEverywhere([TERM], true)).toBe(`Der Begriff „${TERM}“ wird in jedem lesbaren Text geschwärzt; die neue Datei wird geprüft, dass er in keinem lesbaren Text mehr vorkommt. Text in Bildern und Scans liest das Werkzeug nicht.`);
    expect(one('[data-plan-redact-unchecked-open]').textContent).toBe(W.uncheckedOpen([2, 3]));
    expect((one('[data-plan-redact-run]') as HTMLButtonElement).disabled).toBe(true);
    // „alle angesehen“ only for many pages
    expect(one('[data-plan-redact-all-looked]')).toBeNull();
    // „angesehen“ on page 2, „ganz schwärzen“ on page 3
    fireEvent.click(one('[data-plan-redact-unchecked-looked="2"]'));
    fireEvent.click(one('[data-plan-redact-unchecked-whole="3"]'));
    await settle();
    expect(s.get().redact.keep).toMatchObject({ [uncheckedKey(2)]: true, [uncheckedKey(3)]: false });
    expect(all('[data-plan-redact-unchecked]').map((e) => e.getAttribute('data-plan-redact-unchecked-state'))).toEqual(['angesehen', 'ganz']);
    expect(planNow(s)?.map((p) => [p.page, p.whole])).toEqual([
      [1, false],
      [3, true],
    ]);
    await waitFor(() => expect(s.get().redact.results.drawing).toBeNull(), T_OUT);
    const r = await redactAndSave(s, W);
    expect(r.ok).toBe(true);
    expect(r.text).toContain('Text in Bildern und Scans liest das Werkzeug nicht. Seite 2: von Ihnen angesehen. Seite 3: ganz geschwärzt.');
  }, 60000);

  it('„Bereich setzen“ shows the page and chooses „Schwärzen“: her area there decides it', async () => {
    const s = await open(await document_({ text: 1, scans: 2 }));
    await act(async () => {
      await s.markTermHits(TERM);
      await prepareRedaction(s, RENDER);
    });
    await settle();
    fireEvent.click(one('[data-plan-redact-unchecked-area="3"]'));
    expect(s.get().page).toBe(3);
    expect(s.get().tool).toBe('schwaerzen');
    s.addRedactionArea(3, { x0: 50, y0: 50, x1: 300, y1: 300 });
    await act(async () => {
      await prepareRedaction(s, RENDER);
    });
    await settle();
    expect(s.get().redact.check?.summary?.unchecked.map((u) => [u.page, u.area])).toEqual([
      [2, false],
      [3, true],
    ]);
    expect(one('[data-plan-redact-unchecked="3"]').getAttribute('data-plan-redact-unchecked-state')).toBe('bereich');
  }, 60000);

  it(`a document of scans only (${ALL_LOOKED_FROM + 1} pages), an area on page 1: „alle angesehen“ with one question naming the number; her check, said so`, async () => {
    const s = await open(await document_({ text: 0, scans: ALL_LOOKED_FROM + 1 }));
    s.addRedactionArea(1, { x0: 50, y0: 50, x1: 300, y1: 300 });
    await act(async () => {
      await prepareRedaction(s, RENDER);
    });
    await settle();
    expect(all('[data-plan-redact-unchecked]')).toHaveLength(ALL_LOOKED_FROM);
    expect(one('[data-plan-redact-uncheckeds]').textContent).toContain('Gescannte Seiten, auf denen der Text des Bereichs nicht gefunden wurde: 2, 3, 4');
    const ask = vi.spyOn(globalThis, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    fireEvent.click(one('[data-plan-redact-all-looked]'));
    expect(ask).toHaveBeenLastCalledWith(W.allLookedQuestion(ALL_LOOKED_FROM));
    expect(W.allLookedQuestion(21)).toBe(
      'Haben Sie alle 21 Seiten selbst angesehen, und steht der Begriff auf keiner davon? Das ist Ihre Prüfung, nicht die des Werkzeugs: Es liest auf diesen Seiten nur die Textschicht des Scanners oder gar keinen Text.',
    );
    await settle();
    // „no“: nothing changed
    expect(all('[data-plan-redact-unchecked-state="offen"]')).toHaveLength(ALL_LOOKED_FROM);
    fireEvent.click(one('[data-plan-redact-all-looked]'));
    await settle();
    expect(all('[data-plan-redact-unchecked-state="angesehen"]')).toHaveLength(ALL_LOOKED_FROM);
    expect(one('[data-plan-redact-all-looked]')).toBeNull();
    await waitFor(() => expect(s.get().redact.results.drawing).toBeNull(), T_OUT);
    const r = await redactAndSave(s, W);
    expect(r.ok).toBe(true);
    expect(r.text).toContain('Seiten 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21 und 22: von Ihnen angesehen.');
  }, 120000);
});

describe('with the host’s text recognition (FAKE): a scan with an invisible text layer whose image shows the term', () => {
  /** Reads the term in a scanned page's picture (595 px wide), nothing outside the bars of a result picture (149 px). */
  const fake = (): TextRecognition & { reads: number[] } => {
    const word = (text: string, x0: number) => ({ text, box: { x0, y0: 100, x1: x0 + 80, y1: 112 }, confidence: 90, line: 0 });
    const r = {
      engine: 'Testverfahren',
      reads: [] as number[],
      unavailable: () => null,
      read: async (p: { width: number }): Promise<PictureReading> => {
        r.reads.push(p.width);
        return p.width === 149 ? { words: [], lines: 0, turn: 0 } : { words: [word('Frau', 50), word(TERM, 140)], lines: 1, turn: 0 };
      },
      cancel: () => undefined,
    };
    return r;
  };
  const PICTURES: PagePictures = { picture: async () => ({ data: new Uint8ClampedArray(4), width: 595, height: 842, transform: [1, 0, 0, -1, 0, 842], dpi: 72 }) };

  it('the layer reads „Ansicht Nord“, the recognition reads the term in the image: page 2 is not kept — blackened as a whole; the list says so', async () => {
    const rec = fake();
    const s = await open(await document_({ text: 1, scans: 1, layer: 'Ansicht Nord' }), rec, PICTURES);
    await act(async () => {
      await s.markTermHits(TERM);
      await prepareRedaction(s, RENDER);
    });
    await waitFor(() => expect(s.get().redact.read?.reading).toBe(false), T_OUT);
    await settle();
    expect(s.get().redact.check?.summary?.scans).toEqual([{ page: 2, kind: 'textschicht' }]);
    // the result picture of page 1 and the IMAGE of page 2 (a scan with a layer, no longer only scans without text) were read
    expect(rec.reads).toEqual([149, 595]);
    expect(s.get().redact.read?.untouched).toEqual({ 2: [TERM] });
    expect(one('[data-plan-redact-unchecked="2"]').getAttribute('data-plan-redact-unchecked-state')).toBe('ganz');
    expect(one('[data-plan-redact-unchecked-read]').textContent).toBe(W.uncheckedReadFound([TERM]));
    expect(planNow(s)?.find((p) => p.page === 2)).toMatchObject({ whole: true, wholeAsked: true });
    const r = await redactAndSave(s, W);
    expect(r.ok).toBe(true);
    expect(r.text).toContain(W.wholeWritten([2]));
  }, 60000);

  it('the recognition does not read the term in the image: „vom Werkzeug gelesen, Begriff nicht gefunden“ — and she still decides', async () => {
    const rec = { ...fake(), read: async (): Promise<PictureReading> => ({ words: [], lines: 0, turn: 0 }) };
    const s = await open(await document_({ text: 1, scans: 1, layer: 'Ansicht Nord' }), rec, PICTURES);
    await act(async () => {
      await s.markTermHits(TERM);
      await prepareRedaction(s, RENDER);
    });
    await waitFor(() => expect(s.get().redact.read?.reading).toBe(false), T_OUT);
    await settle();
    expect(one('[data-plan-redact-unchecked-read]').textContent).toBe('vom Werkzeug gelesen, Begriff nicht gefunden');
    expect(await redactAndSave(s, W)).toEqual({ ok: false, text: W.uncheckedOpen([2]) });
    s.setRedact({ keep: { ...s.get().redact.keep, [uncheckedKey(2)]: true } });
    const r = await redactAndSave(s, W);
    expect(r.ok).toBe(true);
    expect(r.text).toContain('Die Bilder der Scans (Seite 2) hat das Werkzeug mit der Texterkennung gelesen; diese kann Text übersehen. Seite 2: von Ihnen angesehen.');
  }, 60000);
});
