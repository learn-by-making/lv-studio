// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readMarkingFile } from '@lv-studio/plaene';
import { floorPlanPdf } from '../../../../../packages/plaene/src/test-data/floor-plan.js';
import { DesignFrame } from '../../controls/design.js';
import { BARE } from '../../controls/test-design.js';
import { PlanComments } from './comments.js';
import { saveMarkings } from './file.js';
import { PlanMarkings } from './markings.js';
import { PlanDesk } from './session.js';
import { StudioPlanParts } from './studio.js';

/*
 * PW8 in the windows of both hosts: the PDF's own annotations (as pdf.js's getAnnotations gives them; fictional
 * authors) are listed „aus der PDF“, read only, with author and date; „Übernehmen“ makes an own marking or comment of
 * one, which is then not listed again; what the tool does not show is named.
 */
const pdf = vi.hoisted(() => ({
  doc: {
    numPages: 1,
    getPage: async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 1190.55 * scale, height: 841.89 * scale, convertToViewportPoint: (x: number, y: number) => [x, 841.89 - y] }),
      render: () => ({ promise: Promise.resolve(), cancel: () => undefined }),
      getTextContent: async () => ({ items: [] }),
      getAnnotations: async () => [
        { id: '20R', subtype: 'Line', rect: [95, 195, 405, 205], lineCoordinates: [100, 200, 400, 200], contentsObj: { str: 'Länge 12,40 m' }, titleObj: { str: 'M. Berger' }, modificationDate: 'D:20261208' },
        { id: '21R', subtype: 'Text', rect: [500, 500, 516, 516], contentsObj: { str: 'Bitte prüfen' }, titleObj: { str: 'K. Sommer' }, creationDate: 'D:20261207' },
        { id: '22R', subtype: 'Text', rect: [500, 500, 516, 516], contentsObj: { str: 'geprüft' }, titleObj: { str: 'M. Berger' }, inReplyTo: '21R', replyType: 'R', creationDate: 'D:20261209' },
        { id: '24R', subtype: 'Link', rect: [0, 0, 10, 10] },
        { id: '25R', subtype: 'Widget', rect: [0, 0, 10, 10] },
      ],
    }),
  },
}));
vi.mock('../../pdf-display.js', () => ({ openPdf: async () => pdf.doc }));
const handed = vi.hoisted(() => [] as { name: string; content: Uint8Array | string }[]);
vi.mock('../../controls/download.js', () => ({ download: (name: string, content: Uint8Array | string) => handed.push({ name, content }) }));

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
 * `foreign` is set only after the first import of pdf-aendern (and @cantoo/pdf-lib with it) has read the annotation
 * names, and „fest eingebrannt“ writes a real PDF: both take far more than testing-library's default 1 s under the full
 * parallel run, so these waits get 30 s.
 */
const T_OUT = { timeout: 30000 };

function openSession() {
  const desk = new PlanDesk();
  desk.setInitials('JA');
  const session = desk.open('Grundriss EG.pdf', floorPlanPdf());
  session.open();
  return { desk, session };
}

describe('Anmerkungen aus der PDF, im Werkzeug für sich (die Fenster „Markierungen“ und „Kommentare“)', () => {
  it('lists them read only with author and date, names what is not shown, and takes one over', async () => {
    const { session } = openSession();
    render(
      <DesignFrame value={BARE}>
        <PlanMarkings session={session} />
        <PlanComments session={session} />
      </DesignFrame>,
    );
    await waitFor(() => expect(session.get().foreign).not.toBeNull(), T_OUT);
    await settle();
    const markings = one('[data-plan-foreign="markierungen"]');
    expect(markings.querySelector('[data-plan-foreign-head]')?.textContent).toBe('Aus der PDF (1)');
    expect(markings.querySelector('[data-plan-foreign-item="Line"] [data-plan-comment-title]')?.textContent).toBe('Linie');
    expect(markings.querySelector('[data-plan-foreign-mark]')?.textContent).toBe('aus der PDF · nur lesen');
    expect(markings.querySelector('[data-plan-comment-meta]')?.textContent).toBe('M. Berger · S. 1 · 08.12.2026');
    expect(markings.querySelector('[data-plan-foreign-others]')?.textContent).toBe('2 weitere Anmerkungen (Link, Widget) werden nicht gezeigt.');
    const comments = one('[data-plan-foreign="kommentare"]');
    expect(comments.querySelector('[data-plan-comment-body]')?.textContent).toBe('Bitte prüfen');
    expect(comments.querySelector('[data-plan-reply-text]')?.textContent).toBe('geprüft');
    // read only: no field to edit a foreign entry
    expect(comments.querySelector('textarea, input')).toBeNull();

    fireEvent.click(one('[data-plan-foreign-take="20R"]'));
    await settle();
    const taken = session.markings.markups[0];
    expect(taken).toMatchObject({ art: 'strecke', ausPdf: '20R' });
    expect(taken?.notiz).toContain('Länge 12,40 m');
    expect(session.get().selected).toBe(taken?.id);
    // our page has no scale: the Länge has no value (never the 12,40 m of the other program)
    expect(one('[data-plan-row] [data-plan-missing]').textContent).toBe('ohne Menge');
    expect(document.querySelector('[data-plan-foreign-take="20R"]')).toBeNull();

    fireEvent.click(one('[data-plan-foreign-take="21R"]'));
    await settle();
    expect(session.comments[0]).toMatchObject({ art: 'notiz', kuerzel: 'K. Sommer', datum: '2026-12-07', text: 'Bitte prüfen', ausPdf: '21R' });
    expect(session.comments[0]?.antworten).toEqual([{ text: 'geprüft', kuerzel: 'M. Berger', datum: '2026-12-09' }]);
    expect(document.querySelector('[data-plan-foreign="kommentare"] [data-plan-foreign-head]')).toBeNull();
    // one undo step each, and the marking file remembers where they came from
    session.undo();
    expect(session.comments).toEqual([]);
    session.redo();
    const file = readMarkingFile((() => {
      saveMarkings(session, { saved: (n) => n, loaded: () => '', loadRefused: () => '', loadOther: () => '', loadReplace: () => '' });
      return handed.at(-1)?.content as string;
    })());
    expect(file.ok && file.file.state.markups[0]?.ausPdf).toBe('20R');
    expect(file.ok && file.file.state.comments[0]?.ausPdf).toBe('21R');
  });

  it('„Als PDF mit Markierungen speichern“ stands in the bar of „Markierungen“, with „fest eingebrannt“; without markings it waits', async () => {
    const { session } = openSession();
    render(
      <DesignFrame value={BARE}>
        <PlanMarkings session={session} />
      </DesignFrame>,
    );
    await waitFor(() => expect(session.get().foreign).not.toBeNull(), T_OUT);
    const button = one('[data-plan-exports] [data-plan-pdf-out]');
    expect(button.textContent).toBe('Als PDF mit Markierungen speichern');
    expect(button.getAttribute('data-tip-anchor')).toBe('pdf-mit-markierungen');
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(one('[data-plan-foreign-take="20R"]'));
    await settle();
    expect((button as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(one('[data-plan-burn-in]'));
    expect(session.get().burnIn).toBe(true);
    fireEvent.click(button);
    await waitFor(() => expect(one('[data-plan-pdf-out-said]').textContent).toMatch(/^Grundriss EG_markiert_fest\.pdf gespeichert: 1 Markierung und 0 Kommentare fest eingebrannt\./), T_OUT);
    expect(handed.at(-1)?.name).toBe('Grundriss EG_markiert_fest.pdf');
  });
});

describe('Anmerkungen aus der PDF in LV-Studio (die Leiste unter dem Plan)', () => {
  it('the same parts: listed under „Markierungen“ and „Kommentare“, taken over there', async () => {
    const { desk, session } = openSession();
    render(
      <DesignFrame value={BARE}>
        <StudioPlanParts session={session} desk={desk} onOpen={() => undefined} />
      </DesignFrame>,
    );
    await waitFor(() => expect(session.get().foreign).not.toBeNull(), T_OUT);
    await settle();
    expect(one('[data-plan-lower-body] [data-plan-foreign="markierungen"] [data-plan-foreign-item="Line"]')).toBeTruthy();
    expect(one('[data-plan-lower-body] [data-plan-pdf-out]').textContent).toBe('Als PDF mit Markierungen speichern');
    fireEvent.click(one('[data-plan-lower-switch="kommentare"]'));
    await settle();
    expect(all('[data-plan-lower-body] [data-plan-foreign="kommentare"] [data-plan-foreign-item]').map((e) => e.getAttribute('data-plan-foreign-item'))).toEqual(['Text']);
    fireEvent.click(one('[data-plan-foreign-take="21R"]'));
    await settle();
    expect(session.comments[0]?.ausPdf).toBe('21R');
    expect(one('[data-plan-lower-body] [data-plan-comment-item]').getAttribute('data-plan-comment-item')).toBe(session.comments[0]?.id);
  });
});
