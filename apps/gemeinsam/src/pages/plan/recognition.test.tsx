// @vitest-environment jsdom
import {
  calibrationFromTitleBlock,
  type MarkingState,
  markupRow,
  type PictureReading,
  readLabels,
  readMarkingFile,
  RecognitionCancelled,
  selectText,
  type TextRecognition,
  writeMarkingFile,
  withRecognised,
  recognisedPage,
} from '@lv-studio/plaene';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildPdf } from '../../../../../packages/plaene/src/test-data/pdf-build.js';
import { DesignFrame } from '../../controls/design.js';
import { BARE } from '../../controls/test-design.js';
import { TEXTS_PLANVIEWER } from '../texts-planviewer.js';
import { PlanComments } from './comments.js';
import { saveMarkings, loadMarkings } from './file.js';
import { PlanPages, PlanSearch } from './pages.js';
import { PlanTipBox } from './plan-tip-box.js';
import { type PagePictures, PlanDesk, type PlanSession } from './session.js';
import { PlanWorkspace } from './workspace.js';

/*
 * „Text erkennen“ (PW15) with an invented scanned page and a FAKE recognition: pdf.js (legacy build) reads the PDF, the
 * page's picture and the recognition are stand-ins that return known words. The real engine is checked outside vitest,
 * on the built file in the installed browsers (`scripts/texterkennung-probe.mjs`).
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
  cleanup();
  handed.length = 0;
});

const one = (sel: string) => document.querySelector(sel) as HTMLElement;
const all = (sel: string) => Array.from(document.querySelectorAll(sel)) as HTMLElement[];
const T_OUT = { timeout: 30000 };
const W = TEXTS_PLANVIEWER.recognition;

/**
 * An invented scan: page 1 is one picture (grey bars where its lines of text stand, as a scanner gives them) and holds
 * no text; page 2 has text of its own. A4.
 */
function scanPdf(): Uint8Array {
  const w = 120;
  const h = 60;
  let img = '';
  for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) img += String.fromCharCode(y % 10 < 4 && x > 8 && x < 100 ? 20 : 250);
  return buildPdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R 6 0 R] /Count 2 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /XObject << /Im1 4 0 R >> >> /Contents 5 0 R >>',
    { dict: `<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceGray /BitsPerComponent 8 >>`, daten: img },
    { dict: '<< >>', daten: 'q 595 0 0 842 0 0 cm /Im1 Do Q' },
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> >> >> /Contents 7 0 R >>',
    { dict: '<< >>', daten: 'BT /F1 12 Tf 50 700 Td (Echter Text der Seite zwei) Tj ET' },
  ]);
}

/** A word at page units (x, top) of `w` × 12 points, in the picture's pixels (72 dpi, y down). */
const px = (text: string, x: number, top: number, w: number, confidence: number, line: number) => ({ text, box: { x0: x, y0: 842 - top, x1: x + w, y1: 842 - top + 12 }, confidence, line });

/** What the fake engine „reads“ on the scan (invented text; it cannot return ×, ² or ·, as the real model cannot). */
const READ: PictureReading = {
  words: [
    px('Raumbuch', 50, 800, 80, 96, 0),
    px('Grünwiese', 140, 800, 80, 94, 0),
    px('Büro', 50, 780, 40, 95, 1),
    px('15,08', 100, 780, 40, 93, 1),
    px('m?', 150, 780, 20, 41, 1),
    px('Maßstab', 50, 760, 60, 92, 2),
    px('1:50', 120, 760, 30, 90, 2),
  ],
  lines: 3,
  turn: 90,
};

/** A fake recognition: answers `READ`, or waits until cancelled (`hold`). */
function fakeRecognition(opts: { hold?: boolean; unavailable?: string } = {}): TextRecognition & { reads: number } {
  let cancel: (() => void) | null = null;
  const r = {
    engine: 'Testverfahren',
    reads: 0,
    unavailable: () => opts.unavailable ?? null,
    read: async (_p: unknown, o?: { onProgress?: (p: { step: 'lesen'; done: number; of: number }) => void }) => {
      r.reads += 1;
      o?.onProgress?.({ step: 'lesen', done: 0, of: 1 });
      if (opts.hold) await new Promise<void>((_, reject) => (cancel = () => reject(new RecognitionCancelled())));
      return READ;
    },
    cancel: () => cancel?.(),
  };
  return r;
}

/** The page's picture: white, 72 dpi, pdf.js's view at scale 1. */
const PICTURES: PagePictures = {
  picture: async () => ({ data: new Uint8ClampedArray(4), width: 595, height: 842, transform: [1, 0, 0, -1, 0, 842], dpi: 72 }),
};

async function open(recognition: TextRecognition | null, markings?: MarkingState): Promise<PlanSession> {
  const desk = new PlanDesk(recognition ? { recognition, pictures: PICTURES } : {});
  const s = desk.open('Raumbuch Scan.pdf', scanPdf(), markings);
  render(
    <DesignFrame value={BARE}>
      <div style={{ height: 600 }}>
        <PlanWorkspace session={s} keys />
        <PlanPages session={s} />
        <PlanSearch session={s} />
        <PlanComments session={s} />
        <PlanTipBox session={s} markingsShown={false} toolboxShown={false} />
      </div>
    </DesignFrame>,
  );
  await waitFor(() => expect(s.get().doc).not.toBeNull(), T_OUT);
  await waitFor(() => expect(s.modelNow()).not.toBeNull(), T_OUT);
  return s;
}

describe('Texterkennung mit einer Erkennung des Gastgebers (die Datei „mit Texterkennung“)', () => {
  it('„Text erkennen“: die Seite ohne Text wird gelesen, das Ergebnis in Worten; danach suchbar, markierbar, kommentierbar, überall „erkannt, nicht geprüft“', async () => {
    const rec = fakeRecognition();
    const s = await open(rec);
    await waitFor(() => expect(one('[data-plan-recognition-textless]')?.textContent).toBe('Seite 1 hat keinen eigenen Text (Scan).'), T_OUT);
    // before: the search finds nothing on the scan
    await act(() => s.search('Grünwiese'));
    expect(s.get().search.hits).toEqual([]);
    fireEvent.click(one('[data-plan-recognition-start="seite"]'));
    await waitFor(() => expect(one('[data-plan-recognition-said]')?.textContent).toBe('7 Wörter erkannt, 1 unsicher; Drehung 90°.'), T_OUT);
    expect(rec.reads).toBe(1);
    // one undo step; the „—“-free words in page units
    expect(s.recognised).toHaveLength(1);
    expect(s.recognised[0]?.woerter.map((w) => w.text)).toEqual(['Raumbuch', 'Grünwiese', 'Büro', '15,08', 'm?', 'Maßstab', '1:50']);
    expect(one('[data-plan-recognition-page]').textContent).toContain('erkannt, nicht geprüft');
    // the search finds it now (run again by itself), the hit says what it is
    await waitFor(() => expect(s.get().search.hits).toHaveLength(1), T_OUT);
    expect(s.get().search.hits[0]).toMatchObject({ page: 1, erkannt: true, how: 'text' });
    await waitFor(() => expect(one('[data-plan-hit-recognised]')?.textContent).toContain('erkannt, nicht geprüft'), T_OUT);
    expect(one('[data-plan-search-recognised] [data-plan-explain]').getAttribute('aria-description')).toContain('Die Texterkennung kennt die Zeichen ×, ² und · nicht.');
    // marking text: the page's runs are the recognised words, a selection says so, the comment's quote too
    act(() => s.setTool('hervorheben'));
    await waitFor(() => expect((s.get().pageTexts[1] ?? []).length).toBeGreaterThan(0), T_OUT);
    const runs = s.get().pageTexts[1] ?? [];
    expect(runs.every((r) => r.erkannt === true)).toBe(true);
    expect(one('[data-plan-recognition-note="erkannt"]').textContent).toBe(W.pageMark);
    const sel = selectText(runs, { x: 49, y: 772 }, { x: 175, y: 772 });
    expect(sel).toMatchObject({ text: 'Büro 15,08 m?', erkannt: true });
    act(() => {
      if (sel) s.addTextComment('hervorheben', sel);
    });
    expect(s.comments[0]?.ausErkennung).toBe(true);
    await waitFor(() => expect(one('[data-plan-comment-recognised]')?.textContent).toBe('erkannt, nicht geprüft'), T_OUT);
    // on the plan: thin boxes, the unsure word with a dotted line and „unsicher“ in its title
    expect(all('[data-plan-recognised-word]')).toHaveLength(7);
    const unsure = one('[data-plan-recognised-word="unsicher"]');
    expect(unsure.querySelector('[data-plan-recognised-unsure]')).not.toBeNull();
    expect(unsure.querySelector('title')?.textContent).toContain('unsicher');
    fireEvent.click(one('[data-plan-recognition-show]'));
    expect(all('[data-plan-recognised-word]')).toHaveLength(0);
    // the marking file keeps it (version 4) and gives it back
    const file = writeMarkingFile({ pdf: { name: s.name, pages: 2 }, state: s.markings });
    const back = readMarkingFile(file);
    expect(back.ok && back.file.state.recognised?.[0]?.woerter.length).toBe(7);
    expect(back.ok && back.file.state.comments[0]?.ausErkennung).toBe(true);
    // undo takes the comment back, then the reading
    act(() => s.undo());
    act(() => s.undo());
    expect(s.recognised).toEqual([]);
  }, 60000);

  it('ein Wort korrigieren macht es „geprüft“; „verwerfen“ nimmt den Text der Seite; nicht in der Datei speichern', async () => {
    const s = await open(fakeRecognition());
    fireEvent.click(one('[data-plan-recognition-start="ohne-text"]'));
    await waitFor(() => expect(s.recognised).toHaveLength(1), T_OUT);
    // only the unsure word is listed at first, with the word „unsicher“
    expect(all('[data-plan-recognition-word]').map((li) => li.textContent)).toEqual(['unsicher']);
    const field = one('[data-plan-recognition-word-field]') as HTMLInputElement;
    expect(field.value).toBe('m?');
    fireEvent.change(field, { target: { value: 'm²' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(s.recognised[0]?.woerter[4]).toMatchObject({ text: 'm²', geprueft: true });
    expect(one('[data-plan-recognition-page]').textContent).toContain('0 unsicher, 1 geprüft');
    // saved without the recognised text when switched off
    fireEvent.click(one('[data-plan-recognition-keep]'));
    act(() => {
      saveMarkings(s, TEXTS_PLANVIEWER);
    });
    expect(String(handed.at(-1)?.content)).not.toContain('recognisedText');
    fireEvent.click(one('[data-plan-recognition-keep]'));
    act(() => {
      saveMarkings(s, TEXTS_PLANVIEWER);
    });
    expect(String(handed.at(-1)?.content)).toContain('"recognisedText"');
    fireEvent.click(one('[data-plan-recognition-discard="seite"]'));
    expect(s.recognised).toEqual([]);
    expect(one('[data-plan-recognition]').getAttribute('data-plan-recognition')).toBe('bereit');
  }, 60000);

  it('eine Seite mit eigenem Text wird nicht erkannt; alle schon erkannt; abbrechen behält, was gelesen ist', async () => {
    const rec = fakeRecognition({ hold: true });
    const s = await open(rec);
    act(() => s.goPage(2));
    fireEvent.click(one('[data-plan-recognition-start="seite"]'));
    await waitFor(() => expect(one('[data-plan-recognition-said]')?.textContent).toBe('Seite 2 hat eigenen Text; erkannt wird nur eine Seite ohne Text.'), T_OUT);
    expect(rec.reads).toBe(0);
    fireEvent.click(one('[data-plan-recognition-start="ohne-text"]'));
    await waitFor(() => expect(one('[data-plan-recognition-progress]')?.textContent).toBe('Seite 1 wird gelesen · Text wird gelesen …'), T_OUT);
    fireEvent.click(one('[data-plan-recognition-cancel]'));
    await waitFor(() => expect(one('[data-plan-recognition-said]')?.textContent).toBe('Abgebrochen; keine Seite erkannt.'), T_OUT);
    expect(s.recognised).toEqual([]);
    // a browser that cannot: said in words, nothing read
    cleanup();
    const s2 = await open(fakeRecognition({ unavailable: 'Dieser Browser kann die Texterkennung nicht ausführen.' }));
    fireEvent.click(one('[data-plan-recognition-start="ohne-text"]'));
    await waitFor(() => expect(one('[data-plan-recognition-said="fehler"]')?.textContent).toBe('Die Erkennung ging nicht: Dieser Browser kann die Texterkennung nicht ausführen.'), T_OUT);
    expect(s2.recognised).toEqual([]);
  }, 60000);

  it('Zahlen aus erkanntem Text gehen nie in einen Maßstab oder eine Menge', async () => {
    const s = await open(fakeRecognition());
    fireEvent.click(one('[data-plan-recognition-start="seite"]'));
    await waitFor(() => expect(s.recognised).toHaveLength(1), T_OUT);
    // „Maßstab 1:50“ and „15,08“ are recognised, but the page's vector model — where scales and quantities come from — holds no text
    const model = s.modelNow();
    expect(model?.texte).toEqual([]);
    expect(calibrationFromTitleBlock(model as NonNullable<typeof model>, readLabels(model as NonNullable<typeof model>).beschriftungen).vorschlag).toBeNull();
    expect(s.markings.calibrations.size).toBe(0);
    // a length measured on the scan has no value: no scale, no quantity
    act(() => s.add({ id: 'm1', seite: 1, art: 'strecke', punkte: [{ x: 50, y: 500 }, { x: 150, y: 500 }], fang: [null, null], bezeichnung: 'Wand', notiz: '' }));
    const m = s.markings.markups[0];
    expect(m).toBeDefined();
    const row = markupRow(m as NonNullable<typeof m>, s.markings.calibrations.get(1), []);
    expect(row.wert).toBeNull();
    expect(row.grund).toContain('Maßstab');
    // the tip of the recognised page says it too
    expect(one('[data-tip-box]')?.getAttribute('data-tip-box')).toBe('pdf.texterkennung.erkannt');
  }, 60000);

  it('Seitennamen aus erkanntem Text sagen „erkannt, nicht geprüft“', async () => {
    const s = await open(fakeRecognition());
    fireEvent.click(one('[data-plan-recognition-start="seite"]'));
    await waitFor(() => expect(s.recognised).toHaveLength(1), T_OUT);
    act(() => s.startNaming());
    act(() => {
      s.apply((st) => ({ ...st, nameFields: { seite: 1, box: { x0: 0, y0: 0, x1: 595, y1: 842 }, plannummer: { x0: 40, y0: 790, x1: 300, y1: 815 }, titel: { x0: 40, y0: 740, x1: 300, y1: 765 } } }));
    });
    await act(() => s.readNames(true));
    expect(s.get().naming?.rows?.[0]).toMatchObject({ plannummer: 'Raumbuch Grünwiese', titel: 'Maßstab 1:50', erkannt: true });
    await waitFor(() => expect(one('[data-plan-name-recognised]')?.textContent).toBe(' · erkannt, nicht geprüft'), T_OUT);
    // page 2 has its own text: no mark
    expect(s.get().naming?.rows?.[1]?.erkannt).toBeUndefined();
  }, 60000);
});

describe('ohne Erkennung (die normale Datei, LV-Studio): wie bisher, und eine ehrliche Zeile', () => {
  it('kein Knopf, kein Feld; auf der Seite ohne Text die Zeile, welche Datei Scans liest', async () => {
    const s = await open(null);
    expect(document.querySelector('[data-plan-recognition]')).toBeNull();
    expect(document.querySelector('[data-plan-recognition-start]')).toBeNull();
    act(() => s.setTool('hervorheben'));
    await waitFor(() => expect(one('[data-plan-no-text]')?.textContent).toBe(TEXTS_PLANVIEWER.noTextWord), T_OUT);
    expect(one('[data-plan-no-text] [data-plan-explain]').getAttribute('aria-description')).toBe(TEXTS_PLANVIEWER.noTextOnPage);
    expect(one('[data-plan-recognition-elsewhere]').getAttribute('aria-description')).toBe(W.elsewhere);
    expect(all('[data-plan-recognition-elsewhere]')).toHaveLength(1);
    // the tip of the recognition never comes without it
    expect(document.querySelector('[data-tip-box^="pdf.texterkennung"]')).toBeNull();
  }, 60000);

  it('erkannter Text aus einer Markierungsdatei wird genutzt: suchbar, gekennzeichnet, ohne Knopf zum Erkennen', async () => {
    const page = recognisedPage(1, READ, [1, 0, 0, -1, 0, 842], 72, 'Testverfahren', '2026-12-10');
    const state = withRecognised({ markups: [], calibrations: new Map(), comments: [] }, page as NonNullable<typeof page>);
    const s = await open(null);
    const said = loadMarkings(s, writeMarkingFile({ pdf: { name: s.name, pages: 2 }, state }), TEXTS_PLANVIEWER, () => true);
    expect(said).toBeTruthy();
    await act(() => s.search('Raumbuch'));
    expect(s.get().search.hits[0]).toMatchObject({ page: 1, erkannt: true });
    await waitFor(() => expect(one('[data-plan-recognition]')).not.toBeNull(), T_OUT);
    expect(document.querySelector('[data-plan-recognition-start]')).toBeNull();
    expect(one('[data-plan-recognition-elsewhere]').getAttribute('aria-description')).toBe(W.elsewhere);
    expect(one('[data-plan-recognition-page]').textContent).toContain('erkannt, nicht geprüft');
  }, 60000);
});
