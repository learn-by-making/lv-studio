// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { imageKey, readMarkingFile, setRedactionReleasedForTests } from '@lv-studio/plaene';
import { bytesHold, decodedStreams, encryptedCopy, jpegFixture, PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PRIVATE, pageText, privatePdf, readAnnotations, withStampAndAttachment } from '@lv-studio/pdf-aendern/test-support';
import { DesignFrame } from '../../controls/design.js';
import { BARE } from '../../controls/test-design.js';
import { saveMarkings } from './file.js';
import { PlanSearch } from './pages.js';
import type { RedactionRenderer } from './redact.js';
import { textBoxPixels } from './redact-test-render.js';
import { PlanRedaction } from './redaction.js';
import { PlanDesk, type PlanSession } from './session.js';
import { PlanWorkspace } from './workspace.js';

/*
 * „Schwärzen“ (PW12) as far as jsdom goes: the PDF is parsed by the real pdf.js (its legacy build; only drawing a page
 * is a stand-in, jsdom has no canvas), the vector model the plan maps clicks with is the real one, and the redacted PDF
 * is written and checked for real by pdf-aendern. The picture of a redacted page comes from an injected renderer that
 * hands in a real JPEG (the canvas's own drawing and the black pixels are tested in plaene, on pixels).
 */

vi.mock('../../pdf-display.js', async () => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  // pdf.js's own objects, each method bound to it; a page draws nothing (jsdom has no canvas)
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

/** The fictional private PDF, written once per file by the library (each test takes a copy). */
let privateBytes: Uint8Array;
beforeAll(async () => {
  // „Schwärzen“ switched on for these tests, whatever the release switch says (`release.ts` of plaene); its OFF state: `redaction-preparing.test.tsx`
  setRedactionReleasedForTests(true);
  privateBytes = await privatePdf();
});
afterAll(() => setRedactionReleasedForTests(null));

afterEach(() => {
  cleanup();
  handed.length = 0;
});

const one = (sel: string) => document.querySelector(sel) as HTMLElement;
const all = (sel: string) => Array.from(document.querySelectorAll(sel)) as HTMLElement[];
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });
/*
 * Every wait here is on real PDF work: pdf.js (with its fake worker) opening the file and searching its text, the vector
 * model, the first import of pdf-aendern, writing the redacted PDF and reading it back to check it. Alone these take
 * well under 5 s; under the full parallel run they did not, so each wait gets 30 s.
 */
const T_OUT = { timeout: 30000 };

/**
 * A drawing as the canvas would give it, without a canvas: white pixels of the page's shape at a quarter of a point per
 * pixel, through pdf.js's own view of the page, with a black box over each text item — in the proof's second drawing
 * without the items the hidden copy hides (`textBoxPixels`): the two drawings differ exactly under the bars (the proof
 * on real pixels is the adversarial tests' and plaene's).
 */
const whitePixels = (doc: unknown, page: number, opts?: { optionalContent?: unknown }) => textBoxPixels(doc, page, opts, 0.25);

/** A renderer as the canvas would be: a real JPEG of the page's sides (A4 upright), counted per picture made. */
const fixture = (calls: number[]): RedactionRenderer => ({
  pixels: whitePixels,
  jpeg: async (p) => {
    calls.push(p.page);
    return jpegFixture(true);
  },
});

/** The same, a picture of the page's own shape (upright or lying: page 3 of the private PDF lies). */
const fitting = (calls: number[]): RedactionRenderer => ({
  pixels: whitePixels,
  jpeg: async (p) => {
    calls.push(p.page);
    return jpegFixture(p.height >= p.width);
  },
});

async function open(bytes?: Uint8Array, renderer: RedactionRenderer = fixture([]), model = true, name = 'Privat.pdf'): Promise<PlanSession> {
  const desk = new PlanDesk();
  desk.setInitials('JA');
  const s = desk.open(name, bytes ?? privateBytes.slice());
  render(
    <DesignFrame value={BARE}>
      <div style={{ height: 600 }}>
        <PlanWorkspace session={s} keys />
      </div>
      <PlanSearch session={s} />
      <div data-test-own-render="">
        <PlanRedaction session={s} render={renderer} />
      </div>
    </DesignFrame>,
  );
  await waitFor(() => expect(s.get().doc).not.toBeNull(), T_OUT);
  if (model) await waitFor(() => expect(s.modelNow()).not.toBeNull(), T_OUT);
  return s;
}

/** The result pictures are drawn and proven (or one could not be drawn): only then may saving run. */
const pictured = (s: PlanSession) =>
  waitFor(() => {
    const r = s.get().redact.results;
    expect(r.drawing === null && (r.images.length > 0 || r.failed !== null)).toBe(true);
  }, T_OUT);

const tool = (w: string) => fireEvent.click(one(`[data-plan-tool="${w}"]`));
const clickAt = (x: number, y: number) => fireEvent.click(one('[data-plan-canvas]'), { clientX: x, clientY: y });
/** The panel the test hands its renderer to (the workspace's own uses the canvas). */
const panel = (sel = '') => one(`[data-test-own-render] [data-plan-redact]${sel ? ` ${sel}` : ''}`);
const inPanel = (sel: string) => Array.from(document.querySelectorAll(`[data-test-own-render] ${sel}`)) as HTMLElement[];

describe('Schwärzen: marking on the plan, with undo', () => {
  it('the tool in „Markieren“ takes two corners; the mark is listed with its page, drawn hatched with „Schwärzen“, a solid bar in the preview; undo takes it back', async () => {
    const s = await open();
    fireEvent.click(one('[data-plan-mode="markieren"]'));
    expect(one('[data-plan-tool="schwaerzen"]').getAttribute('aria-label')).toBe('Schwärzen');
    // the tip points at the tool and at the panel, in both hosts (the same parts)
    expect(one('[data-tip-anchor="werkzeug:schwaerzen"]')).not.toBeNull();
    tool('schwaerzen');
    expect(panel().textContent).toContain('Noch nichts vorgemerkt.');
    clickAt(60, 120);
    clickAt(260, 150);
    await settle();
    expect(s.redactions).toHaveLength(1);
    expect(s.redactions[0]?.seite).toBe(1);
    expect(inPanel('[data-plan-redact-item="bereich"]').map((li) => li.textContent)).toEqual(['Bereich auf Seite 1entfernen']);
    expect(panel('[data-plan-redact-count]').textContent).toBe('1 Bereich auf 1 Seite');
    expect(one('[data-plan-redaction="vorgemerkt"] [data-plan-redaction-mark]').textContent).toBe('Schwärzen');
    fireEvent.click(panel('[data-plan-redact-preview]'));
    expect(one('[data-plan-redaction="vorschau"] [data-plan-redaction-bar]')).not.toBeNull();
    expect(one('[data-plan-redaction-mark]')).toBeNull();
    // marked, the markings count as unsaved: the marking file keeps the rectangle
    expect(s.unsaved()).toBe(true);
    fireEvent.keyDown(one('[data-plan-canvas]'), { key: 'z', ctrlKey: true });
    await settle();
    expect(s.redactions).toHaveLength(0);
    fireEvent.keyDown(one('[data-plan-canvas]'), { key: 'y', ctrlKey: true });
    await settle();
    expect(s.redactions).toHaveLength(1);
    fireEvent.click(panel('[data-plan-redact-remove]'));
    expect(s.redactions).toHaveLength(0);
  });

  it('the marking file keeps a mark’s rectangle but never the term it was made for', async () => {
    const s = await open();
    await act(async () => {
      await s.markTermHits(PRIVATE.term);
    });
    const r = saveMarkings(s, { saved: (n) => n, loaded: () => '', loadRefused: () => '', loadOther: () => '', loadReplace: () => '' });
    expect(r).toBe('Privat.markierungen.json');
    const text = handed[0]?.content as string;
    expect(text).not.toContain(PRIVATE.term);
    const back = readMarkingFile(text);
    if (!back.ok) throw new Error(back.reason);
    expect(back.file.state.redactions?.map((m) => m.seite)).toEqual(s.redactions.map((m) => m.seite));
  });
});

describe('Schwärzen: every hit of a term, the summary, saving', () => {
  it('„Alle Treffer schwärzen“ marks the term on every page; the summary says what happens; the info refusal; then written, checked and handed out', async () => {
    const calls: number[] = [];
    const source = privateBytes.slice();
    const before = source.slice();
    const s = await open(source, fixture(calls));
    fireEvent.change(one('[data-plan-search] input'), { target: { value: PRIVATE.term } });
    await waitFor(() => expect(s.get().search.hits.length).toBeGreaterThan(0), T_OUT);
    // the one search lists every hit the redaction finds: the two lines of text and, on page 1, the three annotations
    // (said so); a hit in the text can be marked as an area of its own
    expect(s.get().search.hits.map((h) => [h.page, h.how])).toEqual([
      [1, 'text'],
      [1, 'anmerkung'],
      [1, 'anmerkung'],
      [1, 'anmerkung'],
      [2, 'text'],
    ]);
    expect(all('[data-plan-hit-where="anmerkung"]')).toHaveLength(3);
    expect(all('[data-plan-hit-where="anmerkung"]')[0]?.textContent).toContain('in einer Anmerkung');
    expect(all('[data-plan-redact-hit]').length).toBe(2);
    fireEvent.click(one('[data-plan-redact-hits]'));
    // the two lines of text, and on page 1 the note, its pop-up and the free text whose words name her
    await waitFor(() => expect(one('[data-plan-redact-hits-said]')?.textContent).toBe('„Mustermann“: 5 Stellen zum Schwärzen vorgemerkt.'), T_OUT);
    // the note, its pop-up and the free text are hits in annotations, and said so
    expect(inPanel('[data-plan-redact-item="begriff"]').map((li) => li.textContent)).toEqual(['Begriff „Mustermann“: 5 Treffer auf Seiten 1, 2, überallTreffer in einer Anmerkung auf Seite 1entfernen']);
    fireEvent.click(panel('[data-plan-redact-save]'));
    await waitFor(() => expect(panel('[data-plan-redact-check]')).not.toBeNull(), T_OUT);
    await pictured(s);
    const summary = inPanel('[data-plan-redact-summary] li').map((li) => li.textContent);
    expect(summary[0]).toBe('2 Seiten werden als Bild neu geschrieben. Sie sind danach nicht mehr durchsuchbar und nicht mehr vektoriell; Messen mit Fang geht dort nicht mehr. Die anderen Seiten behalten ihr Aussehen.');
    expect(summary).toContain('Auflösung des Bildes: 200 dpi, als JPEG mit Qualität 90 %. Jeder Balken reicht 2 pt (0,7 mm) über seinen Rahmen hinaus.');
    expect(summary).toContain('4 Anmerkungen auf den geschwärzten Seiten werden entfernt.');
    expect(summary).toContain('Der Begriff „Mustermann“ wird auf jeder Seite geschwärzt; die neue Datei wird geprüft, dass er nirgends mehr vorkommt.');
    expect(summary).toContain('Die XMP-Metadaten der PDF werden nie übernommen.');
    expect(summary.find((l) => l?.startsWith('Nicht in die neue Datei kommen:'))).toContain('das Formular mit seinen Werten');
    // the bookmark and the page label that hold the term go; the planner cannot keep them
    const held = inPanel('[data-plan-redact-choice]').filter((li) => li.querySelector('[data-plan-redact-choice-why]'));
    expect(held.map((li) => li.querySelector('[data-plan-redact-choice-text]')?.textContent)).toEqual(['Unterlagen Mustermann', 'Mustermann']);
    expect(held.every((li) => (li.querySelector('input') as HTMLInputElement).disabled && !(li.querySelector('input') as HTMLInputElement).checked)).toBe(true);
    // kept, the document information would carry the term: refused until it is cleared
    fireEvent.click(panel('[data-plan-redact-clear-info]'));
    expect(panel('[data-plan-redact-refusal]').textContent).toMatch(/^Die Dokumentinformationen \(\w+\) enthalten „Mustermann“\. So wird nicht gespeichert/);
    expect((panel('[data-plan-redact-run]') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(panel('[data-plan-redact-clear-info]'));
    expect((panel('[data-plan-redact-run]') as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(panel('[data-plan-redact-run]'));
    await waitFor(() => expect(panel('[data-plan-redact-said]')?.getAttribute('data-plan-redact-said')).toBe('geprueft'), T_OUT);
    expect(calls).toEqual([1, 2]);
    expect(panel('[data-plan-redact-said]').textContent).toBe(
      'Privat_geschwaerzt.pdf gespeichert. Geprüft: Auf den geschwärzten Seiten steht kein Text mehr. Der gesuchte Begriff steht in keinem Text, keiner Anmerkung und keinen Daten der neuen Datei mehr, soweit das Werkzeug ihn als Buchstaben lesen kann. Die Ergebnisbilder der geschwärzten Seiten bitte ansehen: Text, den das Werkzeug nicht als Text erkennt (als Linien gezeichnet, in Mustern), kann dort noch lesbar sein. 1 Verweis auf andere Seiten bleibt als Sprung zur Seite.',
    );
    expect(handed.map((h) => h.name)).toEqual(['Privat_geschwaerzt.pdf']);
    const out = handed[0]?.content as Uint8Array;
    expect([out, ...(await decodedStreams(out))].some((b) => bytesHold(b, PRIVATE.term))).toBe(false);
    // the open PDF is not changed; its marks stay until the planner removes them
    expect(s.bytes).toEqual(before);
    expect(s.redactions.length).toBe(5);
  });

  it('a browser that cannot draw the page: nothing is handed out, and it says why', async () => {
    const s = await open(undefined, { pixels: async () => 'ohne-leinwand', jpeg: async () => 'ohne-leinwand' });
    await act(async () => {
      s.addRedactionArea(1, { x0: 55, y0: 690, x1: 220, y1: 715 });
    });
    fireEvent.click(panel('[data-plan-redact-save]'));
    await waitFor(() => expect(panel('[data-plan-redact-run]')).not.toBeNull(), T_OUT);
    await pictured(s);
    fireEvent.click(panel('[data-plan-redact-run]'));
    await waitFor(() => expect(panel('[data-plan-redact-said]')?.getAttribute('data-plan-redact-said')).toBe('abgelehnt'), T_OUT);
    expect(panel('[data-plan-redact-said]').textContent).toBe('Dieser Browser zeichnet hier keine Seite als Bild; so lässt sich nicht schwärzen.');
    expect(handed).toEqual([]);
  });

  it('an area: a comment quoting it goes from the new marking file, a note elsewhere on the page stays, and it is said', async () => {
    const s = await open();
    await act(async () => {
      s.addRedactionArea(1, { x0: 55, y0: 690, x1: 300, y1: 715 });
      s.addTextComment('hervorheben', { text: PRIVATE.areaLine, rects: [{ x0: 60, y0: 697, x1: 200, y1: 712 }] });
      s.addPointComment('notiz', { x: 400, y: 100 });
    });
    fireEvent.click(panel('[data-plan-redact-save]'));
    await waitFor(() => expect(panel('[data-plan-redact-run]')).not.toBeNull(), T_OUT);
    await pictured(s);
    fireEvent.click(panel('[data-plan-redact-run]'));
    await waitFor(() => expect(panel('[data-plan-redact-said]')?.getAttribute('data-plan-redact-said')).toBe('geprueft'), T_OUT);
    expect(handed.map((h) => h.name)).toEqual(['Privat_geschwaerzt.pdf', 'Privat_geschwaerzt.markierungen.json']);
    const file = readMarkingFile(handed[1]?.content as string);
    if (!file.ok) throw new Error(file.reason);
    expect(file.file.state.comments).toHaveLength(1);
    expect(file.file.state.comments[0]?.art).toBe('notiz');
    expect(panel('[data-plan-redact-said]').textContent).toContain('Nicht in der neuen Markierungsdatei, weil sie geschwärzten Text zitieren, darauf stehen oder einen geschwärzten Text oder ein Wort daraus nennen: 1 Kommentar.');
  });

  it('a term drawn only by a stamp’s appearance on page 3 is a hit there, said as „Treffer in einer Anmerkung“; the file’s name holding the term becomes neutral', async () => {
    const calls: number[] = [];
    const bytes = await withStampAndAttachment(privateBytes.slice(), 3, 'Kundin Mustermann', 'Vertrag (erfunden)');
    const s = await open(bytes, fitting(calls), true, 'Mustermann_Akte.pdf');
    fireEvent.change(one('[data-plan-search] input'), { target: { value: PRIVATE.term } });
    await waitFor(() => expect(s.get().search.hits.length).toBeGreaterThan(0), T_OUT);
    fireEvent.click(one('[data-plan-redact-hits]'));
    await waitFor(() => expect(one('[data-plan-redact-hits-said]')?.textContent).toBe('„Mustermann“: 6 Stellen zum Schwärzen vorgemerkt.'), T_OUT);
    expect(inPanel('[data-plan-redact-places]').map((x) => x.textContent)).toEqual(['Treffer in einer Anmerkung auf den Seiten 1, 3']);
    expect(s.redactions.filter((m) => m.seite === 3).map((m) => m.ort)).toEqual(['anmerkung']);
    fireEvent.click(panel('[data-plan-redact-save]'));
    await waitFor(() => expect(panel('[data-plan-redact-check]')).not.toBeNull(), T_OUT);
    await pictured(s);
    const summary = inPanel('[data-plan-redact-summary] li').map((li) => li.textContent);
    expect(summary[0]).toMatch(/^3 Seiten werden als Bild neu geschrieben\./);
    expect(summary).toContain('Der Dateiname der geöffneten PDF enthält „Mustermann“; die neue Datei heißt deshalb Dokument_geschwaerzt.pdf.');
    fireEvent.click(panel('[data-plan-redact-run]'));
    await waitFor(() => expect(panel('[data-plan-redact-said]')?.getAttribute('data-plan-redact-said')).toBe('geprueft'), T_OUT);
    expect(calls).toEqual([1, 2, 3]);
    expect(handed.map((h) => h.name)).toEqual(['Dokument_geschwaerzt.pdf']);
    expect(panel('[data-plan-redact-said]').textContent).toContain('Der Name Dokument_geschwaerzt.pdf ist neutral, weil der Name der geöffneten PDF geschwärzten Text enthielt.');
  });

  it('an area’s text drawn on another page (by a stamp) is named there; redacted by default, or kept knowingly — then the result says it is still in the file; the attachment of a kept page is named and goes', async () => {
    const bytes = await withStampAndAttachment(privateBytes.slice(), 3, PRIVATE.areaLine, 'Vertrag (erfunden)');
    const area = async (keepIt: boolean) => {
      const calls: number[] = [];
      const s = await open(bytes.slice(), fitting(calls));
      await act(async () => {
        s.addRedactionArea(1, { x0: 55, y0: 690, x1: 300, y1: 715 });
      });
      fireEvent.click(panel('[data-plan-redact-save]'));
      await waitFor(() => expect(panel('[data-plan-redact-run]')).not.toBeNull(), T_OUT);
      await pictured(s);
      const row = panel('[data-plan-redact-extra="3"]');
      expect(row.querySelector('[data-plan-redact-extra-head]')?.textContent).toBe('Der Text aus dem geschwärzten Bereich steht auch auf Seite 3.');
      expect(row.querySelector('[data-plan-redact-extra-found]')?.textContent).toBe(`„${PRIVATE.areaLine}“ in einer Anmerkung`);
      const box = row.querySelector('[data-plan-redact-keep="seite:3"]') as HTMLInputElement;
      expect(box.checked).toBe(false);
      expect(inPanel('[data-plan-redact-summary] li')[0]?.textContent).toMatch(/^2 Seiten werden/);
      if (keepIt) {
        fireEvent.click(box);
        const summary = inPanel('[data-plan-redact-summary] li').map((li) => li.textContent);
        expect(summary[0]).toMatch(/^1 Seite wird/);
        expect(summary).toContain('Von den nicht geschwärzten Seiten werden entfernt: 1 Dateianhang („Anlage.txt“).');
      }
      fireEvent.click(panel('[data-plan-redact-run]'));
      await waitFor(() => expect(panel('[data-plan-redact-said]')?.getAttribute('data-plan-redact-said')).toBe('geprueft'), T_OUT);
      const out = handed.find((h) => h.name === 'Privat_geschwaerzt.pdf')?.content as Uint8Array;
      const said = panel('[data-plan-redact-said]').textContent ?? '';
      cleanup();
      handed.length = 0;
      return { calls, out, said };
    };
    const redacted = await area(false);
    expect(redacted.calls).toEqual([1, 3]);
    expect(redacted.said).not.toContain('Bewusst behalten');
    expect((await readAnnotations(redacted.out))[2]).toEqual([]);
    const kept = await area(true);
    // the result pictures are drawn when the summary opens (page 3 is redacted by default then); keeping page 3 draws
    // nothing anew, and saving draws nothing: it writes the picture of page 1 shown
    expect(kept.calls).toEqual([1, 3]);
    expect(kept.said).toContain(`Bewusst behalten: „${PRIVATE.areaLine}“ steht weiterhin auf Seite 3 in der Datei.`);
    expect(kept.said).toContain('Von den nicht geschwärzten Seiten werden entfernt: 1 Dateianhang („Anlage.txt“).');
    // the stamp stays on page 3, the attachment does not
    expect((await readAnnotations(kept.out))[2]?.map((a) => a.subtype)).toEqual(['Link', 'Stamp']);
    expect(await pageText(kept.out, 1)).toBe('');
  });

  it('a term shorter than three letters or digits is refused, with what to do instead', async () => {
    const s = await open();
    fireEvent.change(one('[data-plan-search] input'), { target: { value: 'EG' } });
    await waitFor(() => expect(s.get().search.hits.length).toBeGreaterThan(0), T_OUT);
    fireEvent.click(one('[data-plan-redact-hits]'));
    await waitFor(() => expect(one('[data-plan-redact-hits-said]')?.textContent).toBe('„EG“ ist zu kurz, um überall geschwärzt zu werden: ein Begriff braucht mindestens 3 Buchstaben oder Ziffern. Eine kürzere Stelle bitte als Bereich schwärzen.'), T_OUT);
    expect(s.redactions).toEqual([]);
  });

  it('an encrypted PDF is refused with its reason before anything is drawn', async () => {
    // pdf.js opens it (no password to open), the library refuses to write from it; the plan's own reader has no model of it
    const s = await open(await encryptedCopy(privateBytes.slice()), fixture([]), false);
    await act(async () => {
      s.addRedactionArea(1, { x0: 55, y0: 690, x1: 220, y1: 715 });
    });
    fireEvent.click(panel('[data-plan-redact-save]'));
    await waitFor(() => expect(panel('[data-plan-redact-refusal]')).not.toBeNull(), T_OUT);
    expect(panel('[data-plan-redact-refusal]').textContent).toBe('Nicht geschwärzt: Die PDF ist verschlüsselt; aus ihr schreibt das Werkzeug keine geschwärzte Fassung. Bitte zuerst eine unverschlüsselte Fassung öffnen.');
    expect(panel('[data-plan-redact-run]')).toBeNull();
  });
});

/** A fictional PDF: page 1 a title and a tiling pattern whose cell draws „Kundin Mustermann“ (no text run shows it), page 2 the name in its text. */
async function patternPdf(): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context;
  const helv = c.register(c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
  const pat = c.register(c.flateStream('BT /F1 14 Tf 2 6 Td (Kundin Mustermann) Tj ET', { Type: 'Pattern', PatternType: 1, PaintType: 1, TilingType: 1, BBox: [0, 0, 200, 24], XStep: 200, YStep: 24, Resources: { Font: { F1: helv } } }));
  const [p1, p2] = [doc.addPage([595.28, 841.89]), doc.addPage([595.28, 841.89])];
  p1.node.set(PDFName.of('Resources'), c.obj({ Font: { F1: helv }, Pattern: { P1: pat } }));
  p1.node.set(PDFName.of('Contents'), c.register(c.flateStream('BT /F1 12 Tf 60 700 Td (Lageplan Haus 3) Tj ET q /Pattern cs /P1 scn 100 400 200 24 re f Q')));
  p2.node.set(PDFName.of('Resources'), c.obj({ Font: { F1: helv } }));
  p2.node.set(PDFName.of('Contents'), c.register(c.flateStream('BT /F1 12 Tf 60 700 Td (Bauherr Erika Mustermann) Tj ET')));
  return doc.save({ useObjectStreams: false });
}

/** A renderer as the canvas would be, each picture different (a byte after the JPEG's end), counted: to tell the pictures apart. */
const distinct = (calls: number[]): RedactionRenderer => ({
  pixels: whitePixels,
  jpeg: async (p) => {
    calls.push(p.page);
    const base = jpegFixture(true);
    const out = new Uint8Array(base.length + 1);
    out.set(base);
    out[base.length] = calls.length;
    return out;
  },
});

/** The bytes of the image a written page draws (its one XObject's stream, as written: a JPEG is embedded as it is). */
async function pageImage(bytes: Uint8Array, page: number): Promise<Uint8Array | null> {
  const doc = await PDFDocument.load(bytes.slice(), { updateMetadata: false });
  const xo = doc.getPage(page - 1).node.Resources()?.lookupMaybe(PDFName.of('XObject'), PDFDict);
  const [, ref] = xo?.entries()[0] ?? [];
  const s = doc.context.lookup(ref);
  return s instanceof PDFRawStream ? s.getContents() : null;
}

/** Whether a written page is one black area (no image, no annotation). */
async function blackPage(bytes: Uint8Array, page: number): Promise<boolean> {
  const doc = await PDFDocument.load(bytes.slice(), { updateMetadata: false });
  const node = doc.getPage(page - 1).node;
  const c = doc.context.lookup(node.get(PDFName.of('Contents')));
  return node.Resources() === undefined && !node.has(PDFName.of('Annots')) && (c instanceof PDFArray || c instanceof PDFRawStream);
}

describe('Schwärzen, second review: one search, pages blackened whole, the result pictures', () => {
  it('the search uses the redaction’s matching and sources; no hit says what it cannot find', async () => {
    const s = await open(await patternPdf());
    fireEvent.change(one('[data-plan-search] input'), { target: { value: 'Mustermann' } });
    await waitFor(() => expect(s.get().search.hits.length).toBe(2), T_OUT);
    // page 1 draws it in a pattern: listed with its page, and said so
    expect(s.get().search.hits.map((h) => [h.page, h.how])).toEqual([
      [1, 'ohne-ort'],
      [2, 'text'],
    ]);
    expect(one('[data-plan-hit-where="ohne-ort"]').textContent).toBe('an einer Stelle, die das Werkzeug nicht zeigen kann (sie kann sichtbar sein)');
    expect(one('[data-plan-redact-hits]')).not.toBeNull();
    fireEvent.change(one('[data-plan-search] input'), { target: { value: 'Musterweg' } });
    await waitFor(() => expect(one('[data-plan-search]').textContent).toContain('Das Werkzeug findet „Musterweg“ in keinem lesbaren Text dieser PDF.'), T_OUT);
    // what the search cannot find is the tip beside it (PF)
    expect(one('[data-plan-search-limits]').getAttribute('aria-description')).toContain('Text, der als Linien gezeichnet oder Teil eines Bildes ist, findet keine Suche; in CAD-Plänen ist das häufig.');
    expect(one('[data-plan-redact-hits]')).toBeNull();
  });

  it('a hit without a place: the page is blackened whole and said so; the result pictures are shown and are what is written', async () => {
    const calls: number[] = [];
    await open(await patternPdf(), distinct(calls));
    fireEvent.change(one('[data-plan-search] input'), { target: { value: 'Mustermann' } });
    await waitFor(() => expect(one('[data-plan-redact-hits]')).not.toBeNull(), T_OUT);
    fireEvent.click(one('[data-plan-redact-hits]'));
    await waitFor(() => expect(inPanel('[data-plan-redact-places]')[0]?.textContent).toBe('Treffer an einer Stelle, die das Werkzeug nicht zeigen kann (sie kann sichtbar sein), auf Seite 1: sie wird ganz geschwärzt'), T_OUT);
    fireEvent.click(panel('[data-plan-redact-save]'));
    await waitFor(() => expect(panel('[data-plan-redact-result-image]')).not.toBeNull(), T_OUT);
    const row = panel('[data-plan-redact-whole="1"]');
    expect(row.getAttribute('data-plan-redact-whole-state')).toBe('ganz');
    expect(row.querySelector('[data-plan-redact-whole-head]')?.textContent).toBe('Seite 1 wird ganz geschwärzt.');
    // no area of her own on page 1: nothing to take it over with, and she is told how
    expect(row.querySelector('[data-plan-redact-take-over]')).toBeNull();
    expect(row.querySelector('[data-plan-redact-whole-how]')?.textContent).toBe('Um Seite 1 nicht ganz zu schwärzen: dort eigene Bereiche einzeichnen und „Schwärzen und speichern als …“ neu wählen.');
    // the result pictures: page 1 whole, page 2 its picture — drawn once, before saving
    expect(panel('[data-plan-redact-result="1"]').hasAttribute('data-plan-redact-result-whole')).toBe(true);
    const shown = panel('[data-plan-redact-result="2"] img');
    expect(shown.getAttribute('src')?.startsWith('data:image/jpeg;base64,')).toBe(true);
    expect(calls).toEqual([2]);
    expect(inPanel('[data-plan-redact-results] [data-plan-redact-rule]')[0]?.textContent).toBe(
      'Die Bilder hier sind genau die Bilder, die gespeichert werden. Die Ergebnisbilder der geschwärzten Seiten bitte ansehen: Text, den das Werkzeug nicht als Text erkennt (als Linien gezeichnet, in Mustern), kann dort noch lesbar sein.',
    );
    fireEvent.click(panel('[data-plan-redact-run]'));
    await waitFor(() => expect(panel('[data-plan-redact-said]')?.getAttribute('data-plan-redact-said')).toBe('geprueft'), T_OUT);
    // saving drew nothing anew: it wrote the picture shown, byte for byte, and page 1 as one black area
    expect(calls).toEqual([2]);
    const out = handed[0]?.content as Uint8Array;
    const written = await pageImage(out, 2);
    expect(written && imageKey(written)).toBe(shown.getAttribute('data-plan-redact-result-image'));
    expect(await blackPage(out, 1)).toBe(true);
    expect(panel('[data-plan-redact-said]').textContent).toContain('Seite 1 ist ganz geschwärzt.');
    expect([out, ...(await decodedStreams(out))].some((b) => bytesHold(b, 'Mustermann'))).toBe(false);
  });

  it('with her own area on that page she may take it over: not saved until she confirms she looked at that picture', async () => {
    const calls: number[] = [];
    const s = await open(await patternPdf(), distinct(calls));
    await act(async () => {
      await s.markTermHits('Mustermann');
      s.addRedactionArea(1, { x0: 95, y0: 395, x1: 305, y1: 429 });
    });
    fireEvent.click(panel('[data-plan-redact-save]'));
    await waitFor(() => expect(panel('[data-plan-redact-take-over="1"]')).not.toBeNull(), T_OUT);
    expect(panel('[data-plan-redact-whole="1"]').getAttribute('data-plan-redact-whole-state')).toBe('ganz');
    expect(calls).toEqual([2]);
    fireEvent.click(panel('[data-plan-redact-take-over="1"]'));
    // her area instead: page 1's picture is drawn now and shown; saving waits for her word
    await waitFor(() => expect(panel('[data-plan-redact-result="1"] img')).not.toBeNull(), T_OUT);
    expect(calls).toEqual([2, 1]);
    expect(panel('[data-plan-redact-whole="1"]').getAttribute('data-plan-redact-whole-state')).toBe('offen');
    expect(panel('[data-plan-redact-look-first]').textContent).toBe('Seite 1: bitte das Ergebnisbild ansehen und bestätigen, oder die Seite ganz schwärzen lassen. So wird noch nicht gespeichert.');
    expect((panel('[data-plan-redact-run]') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(panel('[data-plan-redact-looked="1"]'));
    expect(panel('[data-plan-redact-whole="1"]').getAttribute('data-plan-redact-whole-state')).toBe('angesehen');
    expect((panel('[data-plan-redact-run]') as HTMLButtonElement).disabled).toBe(false);
    const shown = panel('[data-plan-redact-result="1"] img').getAttribute('data-plan-redact-result-image');
    fireEvent.click(panel('[data-plan-redact-run]'));
    await waitFor(() => expect(panel('[data-plan-redact-said]')?.getAttribute('data-plan-redact-said')).toBe('geprueft'), T_OUT);
    const out = handed[0]?.content as Uint8Array;
    expect(calls).toEqual([2, 1]);
    const written = await pageImage(out, 1);
    expect(written && imageKey(written)).toBe(shown);
    expect(await blackPage(out, 1)).toBe(false);
  });
});

/** A fictional PDF of two pages of text, each page's lines as given (one text operator each, at 60 / 700, 680 …). */
async function linesPdf(pages: string[][]): Promise<Uint8Array> {
  const doc = await PDFDocument.create({ updateMetadata: false });
  const c = doc.context;
  const helv = c.register(c.obj({ Type: 'Font', Subtype: 'Type1', BaseFont: 'Helvetica', Encoding: 'WinAnsiEncoding' }));
  for (const lines of pages) {
    const p = doc.addPage([595.28, 841.89]);
    p.node.set(PDFName.of('Resources'), c.obj({ Font: { F1: helv } }));
    p.node.set(PDFName.of('Contents'), c.register(c.flateStream(lines.map((l, k) => `BT /F1 12 Tf 60 ${700 - k * 200} Td (${l}) Tj ET`).join(' '))));
  }
  return doc.save({ useObjectStreams: false });
}

describe('Schwärzen, third review: the pixel proof and the words of a term standing singly', () => {
  it('text beyond its bar that growing cannot cover: the page is blackened whole, said with the reason; the summary says what the proof is', async () => {
    const calls: number[] = [];
    // the second drawing (without the hit's text) differs over most of the page: as if the text painted far beyond its bar
    const spread: RedactionRenderer = {
      pixels: async (doc, page, opts) => {
        const p = await whitePixels(doc, page);
        if (opts?.optionalContent) p.data.fill(0, 0, Math.floor(p.data.length * 0.8));
        return p;
      },
      jpeg: async (p) => {
        calls.push(p.page);
        return jpegFixture(true);
      },
    };
    const s = await open(await linesPdf([['Bauherr Erika Mustermann'], ['Schnitt A-A']]), spread);
    await act(async () => {
      await s.markTermHits('Mustermann');
    });
    fireEvent.click(panel('[data-plan-redact-save]'));
    await waitFor(() => expect(panel('[data-plan-redact-check]')).not.toBeNull(), T_OUT);
    await pictured(s);
    await waitFor(() => expect(panel('[data-plan-redact-whole="1"]')).not.toBeNull(), T_OUT);
    // fourth review: the line about the proof says per page what holds — here nothing was proven, the page goes whole
    expect(inPanel('[data-plan-redact-summary] li').map((li) => li.textContent)).toContain('In Bildpunkten geprüft wurde keine Seite. Seite 1: ganz geschwärzt.');
    const row = panel('[data-plan-redact-whole="1"]');
    expect(row.getAttribute('data-plan-redact-whole-state')).toBe('ganz');
    expect(row.getAttribute('data-plan-redact-whole-why')).toBe('zu-gross');
    expect(row.querySelector('[data-plan-redact-whole-head]')?.textContent).toBe('Auf Seite 1 ragt Text über seinen Balken hinaus; die Seite wird ganz geschwärzt.');
    expect(panel('[data-plan-redact-result="1"]').hasAttribute('data-plan-redact-result-whole')).toBe(true);
    fireEvent.click(panel('[data-plan-redact-run]'));
    await waitFor(() => expect(panel('[data-plan-redact-said]')?.getAttribute('data-plan-redact-said')).toBe('geprueft'), T_OUT);
    expect(panel('[data-plan-redact-said]').textContent).toContain('Seite 1 ist ganz geschwärzt.');
    expect(await blackPage(handed[0]?.content as Uint8Array, 1)).toBe(true);
  });

  /** Page 1 holds the name; page 2 holds its two words in two other names, far apart (no reading joins them). */
  const singly = () => linesPdf([['Bauherr Erika Mustermann'], ['Erika Beispiel', 'Max Mustermann']]);

  it('the search offers „Wörter einzeln schwärzen“ for a page where only the words stand; that marks their runs there as areas', async () => {
    const s = await open(await singly());
    fireEvent.change(one('[data-plan-search] input'), { target: { value: 'Erika Mustermann' } });
    await waitFor(() => expect(s.get().search.hits.length).toBeGreaterThan(0), T_OUT);
    expect(s.get().search.hits.map((h) => h.page)).toEqual([1]);
    const row = one('[data-plan-search-split-page="2"]');
    expect(row.textContent).toContain('Die Wörter des Begriffs stehen einzeln auf Seite 2');
    expect(row.textContent).toContain('„Erika“, „Mustermann“');
    fireEvent.click(one('[data-plan-search-split-mark="2"]'));
    await waitFor(() => expect(one('[data-plan-redact-hits-said]')?.textContent).toBe('Seite 2: 2 Textstücke mit den Wörtern zum Schwärzen vorgemerkt.'), T_OUT);
    expect(s.redactions.map((m) => [m.seite, m.begriff ?? null])).toEqual([
      [2, null],
      [2, null],
    ]);
  });

  it('marked everywhere, that page stays open until she says „nicht gemeint“; the success message says where the words still stand', async () => {
    const s = await open(await singly());
    fireEvent.change(one('[data-plan-search] input'), { target: { value: 'Erika Mustermann' } });
    await waitFor(() => expect(one('[data-plan-redact-hits]')).not.toBeNull(), T_OUT);
    fireEvent.click(one('[data-plan-redact-hits]'));
    await waitFor(() => expect(s.redactions.length).toBe(1), T_OUT);
    fireEvent.click(panel('[data-plan-redact-save]'));
    await waitFor(() => expect(panel('[data-plan-redact-check]')).not.toBeNull(), T_OUT);
    await pictured(s);
    const row = panel('[data-plan-redact-split="2"]');
    expect(row.getAttribute('data-plan-redact-split-state')).toBe('offen');
    expect(panel('[data-plan-redact-split-open]').textContent).toBe('Auf Seite 2 stehen die Wörter eines Begriffs einzeln; bitte dort die Wörter schwärzen oder „diese Seite ist nicht gemeint“ wählen. So wird noch nicht gespeichert.');
    expect((panel('[data-plan-redact-run]') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(row.querySelector('[data-plan-redact-split-wave]') as HTMLInputElement);
    expect(panel('[data-plan-redact-split="2"]').getAttribute('data-plan-redact-split-state')).toBe('nicht-gemeint');
    expect((panel('[data-plan-redact-run]') as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(panel('[data-plan-redact-run]'));
    await waitFor(() => expect(panel('[data-plan-redact-said]')?.getAttribute('data-plan-redact-said')).toBe('geprueft'), T_OUT);
    const said = panel('[data-plan-redact-said]').textContent ?? '';
    expect(said).toContain('Der gesuchte Begriff steht als Ganzes in keinem Text, keiner Anmerkung und keinen Daten der neuen Datei mehr');
    expect(said).toContain('Die Wörter von „Erika Mustermann“ stehen einzeln weiter auf Seite 2; dort haben Sie bestätigt, dass der Begriff nicht gemeint ist.');
  });
});
