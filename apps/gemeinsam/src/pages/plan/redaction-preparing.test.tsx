// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { readMarkingFile, setRedactionReleasedForTests, writeMarkingFile } from '@lv-studio/plaene';
import { PRIVATE, privatePdf } from '@lv-studio/pdf-aendern/test-support';
import { DesignFrame } from '../../controls/design.js';
import { BARE } from '../../controls/test-design.js';
import { TEXTS_PLANVIEWER } from '../texts-planviewer.js';
import { loadMarkings, saveMarkings } from './file.js';
import { planTipContext } from './plan-tips.js';
import { prepareRedaction, redactAndSave } from './redact.js';
import { PlanDesk, type PlanSession } from './session.js';
import { StudioPlanParts } from './studio.js';

/*
 * „Schwärzen“ while it is NOT released (`release.ts` of plaene; the maintainer's decision): LV-Studio's plan view
 * (`StudioPlanParts`; the standalone tool's own test is in `apps/pdf-werkzeug`). The tool stays in the strip, cannot be
 * chosen and says why; the search offers none of its buttons, one line instead; its panel never opens; a marking file's
 * marks to blacken stay in the state and are written back unchanged; no tip of it; nothing reaches the writer.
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
// the writer, watched: no way of the UI may reach it while the redaction is not released
const writer = vi.hoisted(() => ({ calls: 0 }));
vi.mock('@lv-studio/pdf-aendern', async (importOriginal) => {
  const real = await importOriginal<typeof import('@lv-studio/pdf-aendern')>();
  return {
    ...real,
    writeRedacted: (...a: Parameters<typeof real.writeRedacted>) => {
      writer.calls += 1;
      return real.writeRedacted(...a);
    },
  };
});

let privateBytes: Uint8Array;
beforeAll(async () => {
  // the OFF state, explicitly (it is also the constant's value now: `release.test.ts`)
  setRedactionReleasedForTests(false);
  privateBytes = await privatePdf();
});
afterAll(() => setRedactionReleasedForTests(null));
afterEach(() => {
  cleanup();
  handed.length = 0;
});

const T_OUT = { timeout: 30000 };
const W = TEXTS_PLANVIEWER;
const one = (sel: string) => document.querySelector(sel) as HTMLElement | null;
const settle = () =>
  act(async () => {
    for (let i = 0; i < 20; i++) await Promise.resolve();
  });

/** A marking file of the private PDF with one mark to blacken on page 2 (as a released session wrote it before). */
const FILE_WITH_MARK = writeMarkingFile({ pdf: { name: 'Privat.pdf', pages: 3 }, state: { markups: [], calibrations: new Map(), comments: [], redactions: [{ id: 's1', seite: 2, rechteck: { x0: 50, y0: 500, x1: 300, y1: 520 } }] } });

async function openStudio(): Promise<PlanSession> {
  const desk = new PlanDesk();
  const s = desk.open('Privat.pdf', privateBytes.slice());
  render(
    <DesignFrame value={BARE}>
      <StudioPlanParts session={s} desk={desk} onOpen={() => undefined} />
    </DesignFrame>,
  );
  await waitFor(() => expect(s.get().doc).not.toBeNull(), T_OUT);
  return s;
}

describe('Schwärzen in Vorbereitung (LV-Studio’s plan view)', () => {
  it('the tool stays in „Markieren“, cannot be chosen and says why — tooltip and aria-disabled with the reason; a click does nothing', async () => {
    const s = await openStudio();
    fireEvent.click(one('[data-plan-mode="markieren"]') as HTMLElement);
    const tool = one('[data-plan-tool="schwaerzen"]') as HTMLElement;
    expect(tool).not.toBeNull();
    expect(tool.getAttribute('aria-disabled')).toBe('true');
    expect(tool.getAttribute('aria-label')).toBe('Schwärzen');
    expect(tool.getAttribute('aria-description')).toBe('Schwärzen ist in Vorbereitung.');
    expect(tool.getAttribute('title')).toBe('Schwärzen: Schwärzen ist in Vorbereitung.');
    // no tip points at it
    expect(tool.getAttribute('data-tip-anchor')).toBeNull();
    fireEvent.click(tool);
    expect(s.get().tool).toBe('auswahl');
    // also not through the session (a host or a stale handler)
    s.setTool('schwaerzen');
    expect(s.get().tool).toBe('auswahl');
    expect(one('[data-plan-redact]')).toBeNull();
  }, 60000);

  it('the search: hits are listed, but no „Alle Treffer schwärzen“ and no „Schwärzen“ per hit — one quiet line instead; marking stays impossible', async () => {
    const s = await openStudio();
    fireEvent.click(one('[data-plan-column-switch="suche"]') as HTMLElement);
    await act(async () => {
      await s.search(PRIVATE.term);
    });
    await settle();
    expect(s.get().search.hits.length).toBeGreaterThan(0);
    expect(one('[data-plan-hit-row]')).not.toBeNull();
    expect(one('[data-plan-redact-hits]')).toBeNull();
    expect(one('[data-plan-redact-hit]')).toBeNull();
    expect(one('[data-plan-search-split-mark]')).toBeNull();
    expect(one('[data-plan-search-redact-preparing]')?.textContent).toBe('Schwärzen ist in Vorbereitung.');
    expect(document.body.textContent).not.toContain(W.redact.hitsAll);
    // the session's own ways refuse too
    expect(await s.markTermHits(PRIVATE.term)).toBe(0);
    expect(s.markHit(0)).toBe(false);
    expect(s.addRedactionArea(1, { x0: 10, y0: 10, x1: 100, y1: 100 })).toBe(false);
    expect(s.redactions).toEqual([]);
  }, 60000);

  it('a marking file’s marks to blacken: kept in the state, not shown, written back unchanged; the panel never opens; nothing reaches the writer', async () => {
    const s = await openStudio();
    const words = { saved: (n: string) => n, loaded: () => 'geladen', loadRefused: (r: string) => r, loadOther: () => '', loadReplace: () => '' };
    expect(loadMarkings(s, FILE_WITH_MARK, words as never, () => true)).toBe('geladen');
    await settle();
    expect(s.redactions.map((m) => [m.id, m.seite, m.rechteck])).toEqual([['s1', 2, { x0: 50, y0: 500, x1: 300, y1: 520 }]]);
    // not shown: no panel, no marks on the plan
    expect(one('[data-plan-redact]')).toBeNull();
    expect(one('[data-plan-redaction]')).toBeNull();
    // the way to the writer is shut: preparing reads nothing, saving refuses
    await prepareRedaction(s);
    expect(s.get().redact.check).toBeNull();
    expect((await redactAndSave(s, W.redact)).ok).toBe(false);
    expect(writer.calls).toBe(0);
    // written back unchanged
    saveMarkings(s, words as never);
    const back = readMarkingFile(handed[0]?.content as string);
    if (!back.ok) throw new Error(back.reason);
    expect(back.file.state.redactions).toEqual([{ id: 's1', seite: 2, rechteck: { x0: 50, y0: 500, x1: 300, y1: 520 } }]);
    expect(writer.calls).toBe(0);
  }, 60000);

  it('no tip of „Schwärzen“: its keys cannot occur', () => {
    const base = { open: true, mode: 'markieren' as const, scaleConfirmed: true, selectedKind: null, markingsShown: false, markingsView: 'liste' as const, toolboxShown: false, unsaved: false };
    const keys = planTipContext({ ...base, tool: 'schwaerzen', redact: 'pruefen' });
    expect(keys.filter((k) => k.includes('schwaerzen'))).toEqual([]);
    expect(planTipContext({ ...base, tool: 'auswahl', redact: 'vorgemerkt' }).filter((k) => k.includes('schwaerzen'))).toEqual([]);
  });
});
