// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { type Calibration, type MarkingState, type Markup, planView, type TextComment } from '@lv-studio/plaene';
import { floorPlanPdf } from '../../../../../packages/plaene/src/test-data/floor-plan.js';
import { DesignFrame } from '../../controls/design.js';
import { BARE } from '../../controls/test-design.js';
import { TEXTS_PLANVIEWER } from '../texts-planviewer.js';
import { PlanComments } from './comments.js';
import { PlanMarkings } from './markings.js';
import { writePlanReport } from './report.js';
import { PlanDesk, type PlanSession } from './session.js';

/*
 * „Bericht (PDF)“ in both windows. pdf.js is a stand-in (an A3 landscape page, nothing drawn); jsdom has no 2D canvas,
 * so a report is written without pictures and its head says why — unless a test hands the canvas a JPEG.
 */
const pdf = vi.hoisted(() => ({
  drawn: 0,
  doc: {
    numPages: 1,
    destroy: async () => undefined,
    getPage: async () => ({
      view: [0, 0, 1190.55, 841.89],
      getViewport: ({ scale }: { scale: number }) => ({
        width: 1190.55 * scale,
        height: 841.89 * scale,
        convertToViewportPoint: (x: number, y: number) => [x, 841.89 - y],
      }),
      render: () => {
        pdf.drawn += 1;
        return { promise: Promise.resolve(), cancel: () => undefined };
      },
      getTextContent: async () => ({ items: [] }),
    }),
  },
}));
vi.mock('../../pdf-display.js', () => ({ openPdf: async () => pdf.doc }));
const handed = vi.hoisted(() => [] as { name: string; content: Uint8Array | string }[]);
vi.mock('../../controls/download.js', () => ({
  download: (name: string, content: Uint8Array | string) => handed.push({ name, content }),
}));

afterEach(() => {
  cleanup();
  handed.length = 0;
  pdf.drawn = 0;
  vi.restoreAllMocks();
});

const one = (sel: string) => document.querySelector(sel) as HTMLElement;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
/*
 * A click on „Bericht (PDF)“ writes a real PDF (the first import of pdf-aendern and @cantoo/pdf-lib, the plan with its
 * markings, the report pages): testing-library's default 1 s holds alone, not under the full parallel run, so the waits
 * for it get 30 s.
 */
const T_OUT = { timeout: 30000 };

/** 1 page unit = 1 cm at 1:100, fictional. */
const CAL: Calibration = { art: 'massstab', seite: 1, meterJeEinheit: 0.01, massstab: 100, quelle: 'planer', bestaetigt: true, satz: 'Maßstab 1:100 (vom Planer angegeben)' };
const mark = (id: string, extra: Partial<Markup>): Markup => ({ id, seite: 1, art: 'strecke', punkte: [{ x: 200, y: 300 }, { x: 500, y: 300 }], fang: [null, null], bezeichnung: 'Sockelleiste', notiz: '', status: 'offen', ...extra });
const comment = (n: number, status: TextComment['status']): TextComment => ({
  id: `k${n}`,
  nummer: n,
  art: 'notiz',
  seite: 1,
  zitat: '',
  rechtecke: [],
  punkt: { x: 300, y: 400 },
  titel: `Notiz ${n}`,
  text: 'Anschluss an die Fassade klären.',
  kuerzel: 'JA',
  datum: '2026-12-08',
  status,
  antworten: [],
});
const STATE: MarkingState = {
  markups: [mark('m1', { ebene: 'Boden', oz: '01.04.0010' }), mark('m2', { ebene: 'Wand', oz: '01.04.0010', seite: 1, bezeichnung: 'Fuge → Flur', punkte: [{ x: 10, y: 10 }, { x: 900, y: 700 }] })],
  calibrations: new Map([[1, CAL]]),
  comments: [comment(1, 'offen'), comment(2, 'erledigt')],
};

function open(): PlanSession {
  const desk = new PlanDesk();
  desk.setInitials('JA');
  const session = desk.open('Grundriss EG.pdf', floorPlanPdf());
  session.replace(STATE);
  render(
    <DesignFrame value={BARE}>
      <div data-test-markings="">
        <PlanMarkings session={session} />
      </div>
      <div data-test-comments="">
        <PlanComments session={session} />
      </div>
    </DesignFrame>,
  );
  return session;
}

/** The text runs of every page of a written PDF. */
async function textsOf(bytes: Uint8Array): Promise<string[]> {
  const r = await planView(bytes, 1);
  if (!r.ok) throw new Error(r.fehler);
  return r.ergebnis.texte.map((t) => t.text);
}

const WORDS = TEXTS_PLANVIEWER.report;

describe('„Bericht (PDF)“ in „Markierungen“ und „Kommentare“', () => {
  it('in beiden Leisten; schreibt, was die Liste zeigt, als neue PDF; ohne Zeichenfläche ohne Bilder, und der Kopf sagt warum', async () => {
    const session = open();
    await settle();
    const button = one('[data-test-markings] [data-plan-report="markierungen"]');
    expect(button.textContent).toBe('Bericht (PDF)');
    expect(button.getAttribute('data-tip-anchor')).toBe('bericht');
    expect(one('[data-test-comments] [data-plan-report="kommentare"]').textContent).toBe('Bericht (PDF)');
    const original = session.bytes.slice();
    fireEvent.click(button);
    await waitFor(() => expect(one('[data-test-markings] [data-plan-report-said]').textContent).toBe('Grundriss EG_Bericht_Markierungen.pdf gespeichert: 2 Einträge auf 1 Seite.'), T_OUT);
    expect(handed).toHaveLength(1);
    expect(handed[0]?.name).toBe('Grundriss EG_Bericht_Markierungen.pdf');
    const texts = await textsOf(handed[0]?.content as Uint8Array);
    expect(texts).toContain('Grundriss EG.pdf');
    expect(texts).toContain('alle Markierungen (2)');
    expect(texts).toContain(`Ohne Bildausschnitte: ${WORDS.noCanvas}`);
    // the marking text outside WinAnsi in its plain form
    expect(texts).toContain('Fuge -> Flur');
    expect(texts).toContain('Summen je Betreff');
    // the PDF the session shows and its markings stay as they are
    expect(session.bytes).toEqual(original);
    expect(session.markings.markups).toHaveLength(2);
  });

  it('der Filter gilt: nur die gezeigten Einträge, und der Kopf nennt ihn', async () => {
    const session = open();
    session.set({ filter: { layer: 'Boden' } });
    await settle();
    fireEvent.click(one('[data-test-markings] [data-plan-report="markierungen"]'));
    await waitFor(() => expect(handed).toHaveLength(1), T_OUT);
    const texts = await textsOf(handed[0]?.content as Uint8Array);
    expect(texts).toContain('Ebene „Boden“: 1 von 2 Markierungen');
    expect(texts).not.toContain('Fuge -> Flur');
  });

  it('Kommentare: der Filter „Offen“, der Name „_Bericht_Kommentare.pdf“', async () => {
    const session = open();
    session.set({ commentFilter: 'offen' });
    await settle();
    fireEvent.click(one('[data-test-comments] [data-plan-report="kommentare"]'));
    await waitFor(() => expect(handed).toHaveLength(1), T_OUT);
    expect(handed[0]?.name).toBe('Grundriss EG_Bericht_Kommentare.pdf');
    const texts = await textsOf(handed[0]?.content as Uint8Array);
    expect(texts).toContain('Status „offen“: 1 von 2 Kommentaren');
    expect(texts).toContain('Notiz 1');
    expect(texts).not.toContain('Notiz 2');
  });

  it('mit Zeichenfläche: je Eintrag ein Bild der Stelle, nacheinander gezeichnet, der Fortschritt in Worten', async () => {
    const session = open();
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xc0, 0x00, 0x11, 8, 0x01, 0xe0, 0x02, 0x80, 3, 1, 0x11, 0, 2, 0x11, 0, 3, 0x11, 0, 0x12, 0x34, 0xff, 0xd9]);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({} as never);
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done: BlobCallback) => done({ arrayBuffer: async () => jpeg.buffer } as Blob));
    const steps: string[] = [];
    const said = await writePlanReport(session, 'markierungen', WORDS, { owner: document, progress: (d, n) => steps.push(WORDS.progress(d, n)) });
    expect(said).toBe('Grundriss EG_Bericht_Markierungen.pdf gespeichert: 2 Einträge auf 1 Seite.');
    expect(pdf.drawn).toBe(2);
    expect(steps).toEqual(['Bericht wird geschrieben: 0 von 2', 'Bericht wird geschrieben: 0 von 2', 'Bericht wird geschrieben: 1 von 2', 'Bericht wird geschrieben: 2 von 2']);
    const r = await planView(handed[0]?.content as Uint8Array, 1);
    if (!r.ok) throw new Error(r.fehler);
    expect(r.ergebnis.bilder).toHaveLength(2);
    expect(r.ergebnis.texte.map((t) => t.text)).not.toContain(`Ohne Bildausschnitte: ${WORDS.noCanvas}`);
  });

  it('abgebrochen: nichts wird ausgegeben; eine leere Liste: nichts zu berichten', async () => {
    const session = open();
    expect(await writePlanReport(session, 'markierungen', WORDS, { owner: document, cancelled: () => true })).toBe(WORDS.cancelled);
    expect(handed).toHaveLength(0);
    session.set({ filter: { layer: 'Dach' } });
    expect(await writePlanReport(session, 'markierungen', WORDS, { owner: document })).toBe(WORDS.nothing);
    expect(handed).toHaveLength(0);
  });
});
