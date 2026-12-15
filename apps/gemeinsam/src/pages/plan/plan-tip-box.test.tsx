// @vitest-environment jsdom
/**
 * The PDF tool's tips in LV-Studio's plan page (the standalone tool's are in `apps/pdf-werkzeug`), and that every
 * anchor a tip names is written by a part in both hosts. „Beispiel öffnen“ there opens the example into the desk,
 * never into the project.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { useStore } from '@lv-studio/app-state';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EXAMPLE_PDF_NAME } from '../../../../../packages/plaene/src/example-plan/example.js';
import { DesignFrame } from '../../controls/design.js';
import { BARE } from '../../controls/test-design.js';
import { memoryTipStorage, replaceSharedTips, TipStore } from '../../controls/tips.js';
import { emptyProject } from '../../session.js';
import { PlanToolPage, planWorkUnsaved, studioPlanDesk } from '../plan-page.js';
import { TEXTS_PLAN_TIPS } from '../texts-plan-tips.js';
import { MODE_TOOLS } from './session.js';

// pdf.js only draws the picture; the vector model the tool measures on is the real one.
vi.mock('../../pdf-display.js', () => ({
  openPdf: async () => ({
    numPages: 1,
    getPage: async () => ({
      getViewport: ({ scale }: { scale: number }) => ({ width: 1190.55 * scale, height: 841.89 * scale }),
      render: () => ({ promise: Promise.resolve(), cancel: () => undefined }),
    }),
  }),
}));

beforeEach(() => replaceSharedTips(new TipStore(memoryTipStorage())));
afterEach(() => {
  cleanup();
  replaceSharedTips(null);
  for (const s of studioPlanDesk.get().sessions) studioPlanDesk.close(s.id);
});

const settle = () =>
  act(async () => {
    for (let i = 0; i < 10; i++) await Promise.resolve();
  });
/** A wait on real PDF work (the example plan written, its model read and its markings loaded) gets 30 s, not testing-library's 1 s. */
const T_OUT = { timeout: 30000 };
const box = () => document.querySelector('[data-tip-box]') as HTMLElement | null;
const id = () => box()?.getAttribute('data-tip-box');
const understood = () => fireEvent.click(box()?.querySelector('[data-tip-understood]') as HTMLElement);

describe('Tipps in LV-Studio’s plan page', () => {
  it('empty page: the start tips and the switch; „Beispiel öffnen“ opens the example into the desk, the project stays as it was; then the tips follow mode and tool', async () => {
    emptyProject('Haus am See', 'Maler');
    const project = useStore.getState().project;
    expect(useStore.getState().dirty).toBe(false);
    render(
      <DesignFrame value={BARE}>
        <PlanToolPage />
      </DesignFrame>,
    );
    const empty = document.querySelector('[data-plan-page="leer"]') as HTMLElement;
    expect(empty.querySelector('[data-tips-switch]')?.getAttribute('aria-pressed')).toBe('true');
    expect(empty.querySelector('[data-tip-anchor="pdf-oeffnen"]')?.textContent).toBe('PDF öffnen …');
    expect(empty.querySelector('[data-tip-anchor="beispiel"]')?.textContent).toBe('Beispiel öffnen');
    expect(id()).toBe('pdf.leer');
    understood();
    expect(id()).toBe('pdf.beispiel');

    fireEvent.click(empty.querySelector('[data-plan-example]') as HTMLElement);
    await waitFor(() => expect(document.querySelector(`[data-plan-workspace="${EXAMPLE_PDF_NAME}"]`)).toBeTruthy(), T_OUT);
    await settle();
    // the example's markings, counted as saved; nothing reached the project
    await waitFor(() => expect(document.querySelectorAll('[data-plan-lower] [data-plan-row]').length).toBeGreaterThan(0), T_OUT);
    expect(planWorkUnsaved()).toBe(false);
    expect(useStore.getState().project).toBe(project);
    expect(useStore.getState().dirty).toBe(false);

    // the switch stands in the plan's bar; the tips follow the session
    expect(document.querySelector('[data-plan-bar] [data-tips-switch]')?.getAttribute('aria-pressed')).toBe('true');
    await waitFor(() => expect(id()).toBe('pdf.modus.ansehen'));
    understood();
    expect(id()).toBe('pdf.ansicht.liste');
    // the pane on „Werkzeugkasten“
    fireEvent.click(document.querySelector('[data-plan-lower-switch="werkzeugkasten"]') as HTMLElement);
    expect(id()).toBe('pdf.werkzeugkasten');
    expect(document.querySelector('[data-tip-anchor="werkzeugkasten"]')).toBeTruthy();
    // the example's page has a confirmed scale: „Messen“ needs no reminder, a tool shows its own tip
    fireEvent.click(document.querySelector('[data-plan-mode="messen"]') as HTMLElement);
    expect(id()).toBe('pdf.modus.messen');
    fireEvent.click(document.querySelector('[data-plan-tool="flaeche"]') as HTMLElement);
    expect(id()).toBe('pdf.werkzeug.flaeche');
    expect(document.querySelector('[data-plan-strip] [data-tip-anchor="werkzeug:flaeche"]')).toBeTruthy();
    // „Keine Tipps mehr zeigen“: none anywhere, the switch off
    fireEvent.click(box()?.querySelector('[data-tip-no-more]') as HTMLElement);
    expect(box()).toBeNull();
    expect(document.querySelector('[data-plan-bar] [data-tips-switch]')?.getAttribute('aria-pressed')).toBe('false');
  });
});

/* ---------- every anchor a tip names is on an element in both hosts ---------- */

const pathOf = (path: string): string => fileURLToPath(new NodeURL(path, import.meta.url));
const read = (path: string): string => readFileSync(pathOf(path), 'utf8');
/** The parts both hosts show: every part of `plan/` but LV-Studio's own arrangement. */
const shared = readdirSync(pathOf('./'))
  .filter((f) => /\.tsx?$/.test(f) && !/\.test\./.test(f) && f !== 'studio.tsx')
  .map((f) => readFileSync(join(pathOf('./'), f), 'utf8'))
  .join('\n');
const standalone = read('../../../../pdf-werkzeug/src/App.tsx');
const studio = read('./studio.tsx') + read('../plan-page.tsx');

const literal = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** `data-tip-anchor="a"`, `'data-tip-anchor': 'a'`, or a top-bar action's `tipAnchor: 'a'`. */
const writes = (code: string, anchor: string): boolean => new RegExp(`(?:data-tip-anchor'?\\s*[=:]\\s*|tipAnchor:\\s*)['"]${literal(anchor)}['"]`).test(code);

describe('the tips’ anchors', () => {
  const anchors = [...new Set(TEXTS_PLAN_TIPS.flatMap((t) => (t.anchor ? [t.anchor] : [])))];

  it('a tool’s anchor: the strip writes `werkzeug:<tool>` for each of its tools, and the tool is in the strip', () => {
    expect(shared).toMatch(/data-tip-anchor=\{`werkzeug:\$\{w\}`\}/);
    const tools = new Set(Object.values(MODE_TOOLS).flat(2));
    for (const a of anchors.filter((x) => x.startsWith('werkzeug:'))) expect(tools.has(a.slice('werkzeug:'.length) as never), a).toBe(true);
  });

  it('every other anchor is written in the tool alone and in LV-Studio', () => {
    const others = anchors.filter((a) => !a.startsWith('werkzeug:'));
    expect(others.length).toBeGreaterThan(5);
    for (const a of others) {
      expect(writes(shared, a) || writes(standalone, a), `${a} in the tool alone`).toBe(true);
      expect(writes(shared, a) || writes(studio, a), `${a} in LV-Studio`).toBe(true);
    }
  });
});
