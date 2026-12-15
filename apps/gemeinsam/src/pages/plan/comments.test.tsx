// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readMarkingFile } from '@lv-studio/plaene';
import { floorPlanPdf } from '../../../../../packages/plaene/src/test-data/floor-plan.js';
import { DesignFrame } from '../../controls/design.js';
import { BARE } from '../../controls/test-design.js';
import { PlanComments, PlanCommentsCount } from './comments.js';
import { loadMarkings, saveMarkings } from './file.js';
import { PlanMarkings } from './markings.js';
import { PlanDesk, type PlanSession } from './session.js';
import { StudioPlanParts } from './studio.js';
import { PlanWorkspace } from './workspace.js';

/*
 * The comment view on a fictional text page: pdf.js gives the picture and the text (page 1: two lines of
 * the Baubeschreibung Kita Lindenhof; page 2: no text, as a scan); the vector model is the real one of
 * the test plan (A3 landscape, so page units map to screen pixels as x·zoom, (841,89 − y)·zoom).
 */
const pdf = vi.hoisted(() => ({
  doc: {
    numPages: 2,
    getPage: async (n: number) => ({
      getViewport: ({ scale }: { scale: number }) => ({
        width: 1190.55 * scale,
        height: 841.89 * scale,
        convertToViewportPoint: (x: number, y: number) => [x, 841.89 - y],
      }),
      render: () => ({ promise: Promise.resolve(), cancel: () => undefined }),
      getTextContent: async () => ({
        items:
          n === 1
            ? [
                // „2.2 Die CM-Messung ist je angefangene 200 m² durchzuführen“, 5 pt per character
                {
                  str: '2.2 Die CM-Messung ist je angefangene 200 m²',
                  transform: [10, 0, 0, 10, 100, 700],
                  width: 44 * 5,
                  height: 10,
                },
                {
                  str: 'durchzuführen und zu protokollieren.',
                  transform: [10, 0, 0, 10, 100, 685],
                  width: 36 * 5,
                  height: 10,
                },
              ]
            : [],
      }),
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
});

const one = (sel: string) => document.querySelector(sel) as HTMLElement;
const all = (sel: string) => Array.from(document.querySelectorAll(sel)) as HTMLElement[];
const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
/*
 * A wait on real PDF work (pdf.js reading the vector model of the test plan, the first import of pdf-aendern and
 * @cantoo/pdf-lib writing „Als PDF mit Markierungen speichern“) gets 30 s: testing-library's default of 1 s holds
 * alone, not under the full parallel run.
 */
const T_OUT = { timeout: 30000 };

/** Screen pixels of a point in page units at the start zoom (0,5; jsdom measures no window to fit into). */
const screen = (x: number, y: number) => ({ clientX: x * 0.5, clientY: (841.89 - y) * 0.5 });

async function open(initials = 'JA'): Promise<{ desk: PlanDesk; session: PlanSession }> {
  const desk = new PlanDesk();
  desk.setInitials(initials);
  const session = desk.open('Baubeschreibung.pdf', floorPlanPdf());
  render(
    <DesignFrame value={BARE}>
      <div style={{ height: 600 }}>
        <PlanWorkspace session={session} keys />
      </div>
      <div data-test-comments="">
        <PlanCommentsCount session={session} />
        <PlanComments session={session} />
      </div>
    </DesignFrame>,
  );
  await settle();
  await waitFor(() => expect(session.modelNow()).not.toBeNull(), T_OUT);
  return { desk, session };
}

const tool = (w: string) => fireEvent.click(one(`[data-plan-tool="${w}"]`));

/** Drag over the text from one page point to another with the tool chosen. */
function drag(from: [number, number], to: [number, number]) {
  const canvas = one('[data-plan-canvas]');
  fireEvent.pointerDown(canvas, { button: 0, pointerId: 1, ...screen(...from) });
  fireEvent.pointerMove(canvas, { pointerId: 1, ...screen(...to) });
  fireEvent.pointerUp(canvas, { pointerId: 1, ...screen(...to) });
}

async function commenting() {
  fireEvent.click(one('[data-plan-mode="kommentieren"]'));
  await settle();
}

describe('Kommentaransicht: Modus und Werkzeuge', () => {
  it('„Kommentieren“ ist der vierte Modus; seine Leiste: Auswählen …, Hervorheben, Unterstreichen, Durchstreichen, Notiz, Text', async () => {
    await open();
    expect(all('[data-plan-mode]').map((b) => b.textContent)).toEqual([
      'Ansehen',
      'Markieren',
      'Messen',
      'Kommentieren',
    ]);
    await commenting();
    expect(all('[data-plan-tool]').map((b) => b.getAttribute('aria-label'))).toEqual([
      'Auswählen',
      'Verschieben',
      'Zoom',
      'Hervorheben',
      'Unterstreichen',
      'Durchstreichen',
      'Notiz',
      'Text',
    ]);
    expect(one('[data-plan-tool="hervorheben"]').getAttribute('title')).toContain(
      'über den Text ziehen',
    );
  });
});

describe('Kommentaransicht: Text markieren, kommentieren, antworten', () => {
  it('Ziehen über Text legt beim Loslassen einen Kommentar an: Nummer, Zitat, Titel, Kürzel, Seite', async () => {
    const { session } = await open('JA');
    await commenting();
    tool('hervorheben');
    await settle();
    // from before „Die“ (x 120) to after „durchzuführen“ on the next line (13 characters from 100)
    drag([119, 703], [166, 688]);
    const c = session.comments[0];
    expect(c).toMatchObject({
      nummer: 1,
      art: 'hervorheben',
      seite: 1,
      zitat: 'Die CM-Messung ist je angefangene 200 m² durchzuführen',
      kuerzel: 'JA',
      status: 'offen',
    });
    expect(c?.rechtecke).toHaveLength(2);
    expect(c?.titel).toBe('Die CM-Messung ist je angefangene 200 …');
    // on the page: two highlighted lines and the number after them
    expect(all('[data-plan-highlights] [data-plan-highlight]')).toHaveLength(2);
    expect(one('[data-plan-comment="hervorheben"] [data-plan-badge]').textContent).toBe('1');
    // in the window: chosen, with its meta line, and its note box beside the page
    expect(one('[data-plan-comment-item]').getAttribute('data-plan-selected')).toBe('');
    expect(one('[data-plan-comment-meta]').textContent).toMatch(/^JA · S\. 1 · \d\d\.\d\d\.\d{4}$/);
    expect(one('[data-plan-note-box]').textContent).toContain('1 · JA');
    expect(one('[data-plan-ground]').hasAttribute('data-plan-margin')).toBe(true);
    expect(session.unsaved()).toBe(true);
  });

  it('Unterstreichen und Durchstreichen; ein Klick ohne Ziehen legt nichts an', async () => {
    const { session } = await open();
    await commenting();
    tool('unterstreichen');
    await settle();
    drag([100, 703], [136, 703]);
    tool('durchstreichen');
    drag([150, 688], [150.5, 688]);
    expect(session.comments.map((c) => c.art)).toEqual(['unterstreichen']);
    expect(session.comments[0]?.zitat).toBe('2.2 Die');
    drag([160, 703], [190, 703]);
    expect(session.comments.map((c) => [c.art, c.nummer])).toEqual([
      ['unterstreichen', 1],
      ['durchstreichen', 2],
    ]);
    expect(all('[data-plan-comment="durchstreichen"] path:not([data-plan-badge-leader])')).toHaveLength(1);
    // its number stands in the margin right of the sheet, tied to the passage by a leader: it covers no word
    const sheet = document.querySelector('[data-plan-sheet]') as HTMLElement;
    const badge = document.querySelector('[data-plan-comment="durchstreichen"] [data-plan-badge] rect') as SVGRectElement;
    expect(Number(badge.getAttribute('x'))).toBeGreaterThanOrEqual(Number.parseFloat(sheet.style.width));
    expect(all('[data-plan-comment="durchstreichen"] [data-plan-badge-leader]')).toHaveLength(1);
  });

  it('Titel und Text bearbeiten, erledigt setzen (Wort und Haken), filtern, antworten, löschen; alles über Rückgängig', async () => {
    const { session } = await open('JA');
    await commenting();
    tool('hervorheben');
    await settle();
    drag([119, 703], [325, 703]);
    const w = one('[data-test-comments]');
    fireEvent.change(
      w.querySelector('[data-plan-comment-field="titel"] input') as HTMLInputElement,
      { target: { value: 'CM-Messung je angefangene 200 m²' } },
    );
    fireEvent.change(w.querySelector('[data-plan-comment-text]') as HTMLTextAreaElement, {
      target: { value: 'Abweichung zu LV 1.01.0010.' },
    });
    expect(one('[data-plan-comment-title]').textContent).toBe('CM-Messung je angefangene 200 m²');
    fireEvent.click(one('[data-plan-comment-set-status="erledigt"]'));
    expect(one('[data-plan-comment-status-word]').textContent).toBe('erledigt');
    expect(one('[data-plan-comment] [data-plan-badge]').textContent).toBe('1 ✓');
    expect(all('[data-plan-comment-filter-choice]').map((b) => b.textContent)).toEqual([
      'Alle (1)',
      'Offen (0)',
      'Erledigt (1)',
    ]);
    fireEvent.click(one('[data-plan-comment-filter-choice="offen"]'));
    expect(w.textContent).toContain('Kein Kommentar passt zum Filter.');
    expect(one('[data-plan-comments-count]').textContent).toBe('0 von 1');
    fireEvent.click(one('[data-plan-comment-filter-choice="alle"]'));
    // a reply to the chosen comment, by the button and by Ctrl+Enter
    const field = one('[data-plan-reply-field]') as HTMLTextAreaElement;
    expect(field.getAttribute('aria-label')).toBe('Antwort auf Kommentar 1');
    fireEvent.change(field, { target: { value: 'Mit der Bauleitung geklärt.' } });
    fireEvent.click(one('[data-plan-reply-send]'));
    fireEvent.change(field, { target: { value: 'Bleibt so.' } });
    fireEvent.keyDown(field, { key: 'Enter', ctrlKey: true });
    expect(
      all('[data-plan-reply-item]').map(
        (r) => r.querySelector('[data-plan-reply-text]')?.textContent,
      ),
    ).toEqual(['Mit der Bauleitung geklärt.', 'Bleibt so.']);
    expect(one('[data-plan-reply-item] [data-plan-comment-meta]').textContent).toMatch(
      /^JA · \d\d\.\d\d\.\d{4}$/,
    );
    // undo takes the steps back one by one: the replies, the status, the typing, the comment
    session.undo();
    session.undo();
    await settle();
    expect(all('[data-plan-reply-item]')).toHaveLength(0);
    session.undo();
    await settle();
    expect(one('[data-plan-comment-status-word]').textContent).toBe('offen');
    session.undo();
    session.undo();
    await settle();
    expect(session.comments[0]?.titel).toBe('Die CM-Messung ist je angefangene 200 …');
    // delete, and undo brings it back
    fireEvent.click(one('[data-plan-comment-choose]'));
    if (!session.get().selectedComment) fireEvent.click(one('[data-plan-comment-choose]'));
    fireEvent.click(one('[data-plan-comment-delete]'));
    expect(session.comments).toHaveLength(0);
    expect(w.textContent).toContain('Noch keine Kommentare.');
    fireEvent.keyDown(one('[data-plan-canvas]'), { key: 'z', ctrlKey: true });
    expect(session.comments).toHaveLength(1);
  });

  it('„alle als erledigt markieren“ oben im Fenster: jeder offene Kommentar des Filters, ohne Rückfrage, ein Schritt Rückgängig; ohne offenen ausgegraut mit Grund', async () => {
    const { session } = await open('JA');
    const button = () => one('[data-plan-comments-resolve-all]') as HTMLButtonElement;
    // at the top: in the filter's bar, before the list
    expect(button().closest('[data-plan-comment-filter]')).not.toBeNull();
    expect(button().textContent).toBe('alle als erledigt markieren');
    expect(button().disabled).toBe(true);
    expect(button().getAttribute('title')).toBe('Die Liste zeigt keinen offenen Kommentar.');
    act(() => {
      session.addPointComment('notiz', { x: 50, y: 700 });
      session.addPointComment('notiz', { x: 80, y: 650 });
      session.addPointComment('text', { x: 120, y: 600 });
    });
    act(() => session.setCommentStatus(session.comments[1]?.id ?? '', 'erledigt'));
    expect(button().disabled).toBe(false);
    expect(button().getAttribute('title')).toContain('Die 2 offenen Kommentare, die die Liste zeigt, auf „erledigt“ setzen, ohne Rückfrage');
    const ask = vi.spyOn(globalThis, 'confirm');
    fireEvent.click(button());
    expect(ask).not.toHaveBeenCalled();
    ask.mockRestore();
    expect(session.comments.map((c) => c.status)).toEqual(['erledigt', 'erledigt', 'erledigt']);
    expect(all('[data-plan-comment-filter-choice]').map((b) => b.textContent)).toEqual(['Alle (3)', 'Offen (0)', 'Erledigt (3)']);
    expect(button().disabled).toBe(true);
    // one undo step takes all of them back
    session.undo();
    await settle();
    expect(session.comments.map((c) => c.status)).toEqual(['offen', 'erledigt', 'offen']);
    // „Erledigt“ shows no open one: nothing to do
    fireEvent.click(one('[data-plan-comment-filter-choice="erledigt"]'));
    expect(button().disabled).toBe(true);
    fireEvent.click(one('[data-plan-comment-filter-choice="offen"]'));
    expect(button().getAttribute('title')).toContain('Die 2 offenen Kommentare');
  });

  it('Notiz und Text per Klick; die Notiz zeigt „Nummer · Kürzel“ und ihren Text am Rand', async () => {
    const { session } = await open('JA');
    await commenting();
    tool('notiz');
    fireEvent.click(one('[data-plan-canvas]'), screen(600, 650));
    tool('freitext');
    fireEvent.click(one('[data-plan-canvas]'), screen(100, 600));
    expect(session.comments.map((c) => [c.art, c.nummer, c.titel])).toEqual([
      ['notiz', 1, 'Notiz 1'],
      ['text', 2, 'Text 2'],
    ]);
    fireEvent.change(one('[data-plan-comment-text]'), {
      target: { value: 'Edelstahl laut Bemusterung' },
    });
    expect(one('[data-plan-free-text]').textContent).toBe('Edelstahl laut Bemusterung');
    session.selectComment(session.comments[0]?.id ?? null);
    await settle();
    fireEvent.change(one('[data-plan-comment-text]'), { target: { value: 'Abweichung zum LV.' } });
    const box = all('[data-plan-note-box]').find((b) => b.textContent?.startsWith('1 · JA'));
    expect(box?.textContent).toBe('1 · JAAbweichung zum LV.');
    expect(all('[data-plan-comment="notiz"] [data-plan-note-pin]')).toHaveLength(1);
  });

  it('ohne Kürzel: kein Kürzel erfunden, das Fenster sagt einmal, wo es einzutragen ist', async () => {
    const { session, desk } = await open('');
    // a word in the window, where to set it in its tip (PF)
    expect(one('[data-plan-no-initials]').textContent).toBe('ohne Kürzel');
    expect(one('[data-plan-no-initials] [data-plan-explain]').getAttribute('aria-description')).toContain('Einstellungen → Benutzerdefiniert');
    await commenting();
    tool('notiz');
    fireEvent.click(one('[data-plan-canvas]'), screen(600, 650));
    expect(session.comments[0]?.kuerzel).toBe('');
    expect(one('[data-plan-comment-meta]').textContent).toMatch(/^S\. 1 · \d\d\.\d\d\.\d{4}$/);
    expect(one('[data-plan-note-box] [data-plan-note-head]').textContent).toBe('1');
    act(() => desk.setInitials('MB'));
    expect(document.querySelector('[data-plan-no-initials]')).toBeNull();
  });

  it('eine Seite ohne Text (Scan) sagt es in Worten; Notiz geht trotzdem', async () => {
    const { session } = await open();
    await commenting();
    fireEvent.click(one('[data-plan-page-step="vor"]'));
    await settle();
    await waitFor(() => expect(session.modelNow()).not.toBeNull(), T_OUT);
    tool('hervorheben');
    await settle();
    // a word on the surface, the sentence as its tip (PF)
    expect(one('[data-plan-no-text]').textContent).toBe('kein Text auf der Seite');
    expect(one('[data-plan-no-text] [data-plan-explain]').getAttribute('aria-description')).toBe(
      'Diese Seite hat keinen Text zum Markieren (vielleicht ein Scan). Notiz und Text gehen trotzdem.',
    );
    drag([100, 703], [300, 703]);
    expect(session.comments).toHaveLength(0);
    tool('notiz');
    fireEvent.click(one('[data-plan-canvas]'), screen(600, 650));
    expect(session.comments.map((c) => [c.art, c.seite])).toEqual([['notiz', 2]]);
  });

  it('„Auswählen“ in „Kommentieren“ wählt den Kommentar unter dem Zeiger; ein Kommentar im Fenster zeigt seine Seite', async () => {
    const { session } = await open();
    await commenting();
    tool('hervorheben');
    await settle();
    drag([100, 703], [130, 703]);
    session.selectComment(null);
    tool('auswahl');
    fireEvent.pointerDown(one('[data-plan-canvas]'), {
      button: 0,
      pointerId: 1,
      ...screen(110, 704),
    });
    expect(session.get().selectedComment).toBe(session.comments[0]?.id);
    session.goPage(2);
    await settle();
    session.selectComment(null);
    await settle();
    fireEvent.click(one('[data-plan-comment-choose]'));
    expect(session.get().page).toBe(1);
  });
});

describe('Kommentare: Datei und Liste', () => {
  it('die Markierungsdatei nimmt die Kommentare mit; geladen ist alles wieder da', async () => {
    const { session, desk } = await open('JA');
    await commenting();
    tool('hervorheben');
    await settle();
    drag([119, 703], [325, 703]);
    session.reply(session.comments[0]?.id ?? '', 'Geklärt.');
    const words = {
      saved: (n: string) => n,
      loaded: (m: number, c: number) => `${m}/${c}`,
      loadRefused: (r: string) => r,
      loadOther: (l: string) => l,
      loadReplace: () => '',
    };
    saveMarkings(session, words);
    expect(session.unsaved()).toBe(false);
    const text = handed[0]?.content as string;
    const r = readMarkingFile(text);
    expect(r.ok && r.file.state.comments[0]?.antworten[0]?.text).toBe('Geklärt.');
    const other = desk.open('Baubeschreibung.pdf', floorPlanPdf());
    expect(loadMarkings(other, text, words, () => true)).toBe('0/1');
    expect(other.comments).toEqual(session.comments);
    expect(other.unsaved()).toBe(false);
  });

  it('die Liste als CSV für ein deutsches Excel; „Als PDF mit Markierungen speichern“ schreibt eine neue PDF', async () => {
    const { session } = await open('JA');
    await commenting();
    tool('durchstreichen');
    await settle();
    drag([160, 703], [190, 703]);
    const original = session.bytes.slice();
    fireEvent.click(one('[data-plan-comments] [data-plan-pdf-out]'));
    await waitFor(() => expect(one('[data-plan-comments] [data-plan-pdf-out-said]').textContent).toMatch(/^Baubeschreibung_markiert\.pdf gespeichert: 0 Markierungen und 1 Kommentar als Anmerkungen\./), T_OUT);
    const pdfOut = handed.shift();
    expect(pdfOut?.name).toBe('Baubeschreibung_markiert.pdf');
    expect(new TextDecoder().decode((pdfOut?.content as Uint8Array | undefined)?.slice(0, 5))).toBe('%PDF-');
    // the PDF the session shows is never changed, and the marking file is still to be saved
    expect(session.bytes).toEqual(original);
    expect(session.unsaved()).toBe(true);
    fireEvent.click(one('[data-plan-comments-csv]'));
    expect(handed[0]?.name).toBe('Baubeschreibung_Kommentare.csv');
    const csv = handed[0]?.content as string;
    expect(
      csv.startsWith(
        '﻿Nr.;Seite;Art;Titel;zitierter Text;Kommentar;Kürzel;Datum;Status;Antworten\r\n',
      ),
    ).toBe(true);
    expect(csv).toContain(`1;1;Durchstreichen;${session.comments[0]?.titel};`);
  });
});

describe('Kommentare in LV-Studio (unter dem Plan)', () => {
  it('der Modus „Kommentieren“ stellt die Liste unter dem Plan auf „Kommentare“, „Messen“ zurück', async () => {
    const desk = new PlanDesk();
    desk.setInitials('JA');
    const session = desk.open('Baubeschreibung.pdf', floorPlanPdf());
    render(
      <DesignFrame value={BARE}>
        <StudioPlanParts session={session} desk={desk} onOpen={() => undefined} />
      </DesignFrame>,
    );
    await settle();
    expect(one('[data-plan-lower]').getAttribute('data-plan-lower')).toBe('markierungen');
    fireEvent.click(one('[data-plan-mode="kommentieren"]'));
    await settle();
    expect(one('[data-plan-lower]').getAttribute('data-plan-lower')).toBe('kommentare');
    expect(one('[data-plan-lower-head] [data-window-name]').textContent).toBe('Kommentare');
    expect(document.querySelector('[data-plan-lower-body] [data-plan-comments]')).toBeTruthy();
    fireEvent.click(one('[data-plan-mode="messen"]'));
    await settle();
    expect(one('[data-plan-lower]').getAttribute('data-plan-lower')).toBe('markierungen');
    fireEvent.click(one('[data-plan-lower-switch="kommentare"]'));
    expect(one('[data-plan-lower]').getAttribute('data-plan-lower')).toBe('kommentare');
  });
});

describe('WZ2 nachgeprüft: der Stempel', () => {
  it('ein gewählter Stempel trägt keinen Griff mitten auf seinem Wort; ein Suchtreffer geht beim Klick in den Plan', async () => {
    const { session } = await open('JA');
    fireEvent.click(one('[data-plan-mode="markieren"]'));
    tool('stempel');
    fireEvent.click(one('[data-plan-canvas]'), screen(500, 400));
    expect(session.selectedMarking()?.art).toBe('stempel');
    expect(all('[data-plan-handle]')).toHaveLength(0);
    session.set({
      search: {
        query: 'x',
        hits: [{ page: 1, snippet: 'x', rect: [490, 430, 520, 445] }],
        reading: false,
        noText: false,
        current: 0,
      },
    });
    await settle();
    expect(all('[data-plan-hit]')).toHaveLength(1);
    fireEvent.pointerDown(one('[data-plan-canvas]'), {
      button: 0,
      pointerId: 1,
      ...screen(100, 100),
    });
    expect(all('[data-plan-hit]')).toHaveLength(0);
  });
});

// the list of markings is untouched by comments
describe('Markierungen und Kommentare sind getrennte Listen', () => {
  it('ein Kommentar erscheint nicht unter „Markierungen“', async () => {
    const { session } = await open();
    render(
      <DesignFrame value={BARE}>
        <PlanMarkings session={session} />
      </DesignFrame>,
    );
    await commenting();
    tool('notiz');
    fireEvent.click(all('[data-plan-canvas]')[0] as HTMLElement, screen(600, 650));
    expect(session.comments).toHaveLength(1);
    expect(all('[data-plan-row]')).toHaveLength(0);
  });
});
