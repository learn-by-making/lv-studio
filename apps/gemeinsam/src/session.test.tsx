// @vitest-environment jsdom
/**
 * The question before the tab closes: `useSession` lets the browser ask while the project has unsaved
 * work, not when it is clean, not after the one save, and leaves no listener behind.
 */
import 'fake-indexeddb/auto';
import { useStack, useStore } from '@lv-studio/app-state';
import { cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { planWorkUnsaved, studioPlanDesk } from './pages/plan-page.js';
import { createTrade, emptyProject, openWorkflow, saveProject, useSession } from './session.js';

/** A beforeunload as the browser sends it; true when the page asks before closing. */
const asksBeforeClosing = () => {
  const e = new Event('beforeunload', { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
};

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, loaded: null, message: null });
  emptyProject('Haus am See', 'Maler');
  Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() });
});
afterEach(cleanup);

describe('the question before the tab closes', () => {
  it('a new project with nothing done: no question', () => {
    renderHook(() => useSession());
    expect(useStore.getState().dirty).toBe(false);
    expect(asksBeforeClosing()).toBe(false);
  });

  it('with unsaved work the browser asks', () => {
    renderHook(() => useSession());
    useStore.getState().addManualPosition();
    expect(useStore.getState().dirty).toBe(true);
    expect(asksBeforeClosing()).toBe(true);
  });

  it('after saving no question, until the next edit', async () => {
    renderHook(() => useSession());
    useStore.getState().addManualPosition();
    expect(await saveProject()).toMatchObject({ where: 'download' });
    expect(useStore.getState()).toMatchObject({ dirty: false, saved: true });
    expect(asksBeforeClosing()).toBe(false);
    useStore.getState().renameProject('Haus am See, 2. BA');
    expect(asksBeforeClosing()).toBe(true);
  });

  it('a change on project level asks too: a new LV (Gewerk), then a phase after saving (NB2.3)', async () => {
    renderHook(() => useSession());
    expect(createTrade('Fliesen')).toBeNull();
    expect(asksBeforeClosing()).toBe(true);
    await saveProject();
    expect(asksBeforeClosing()).toBe(false);
    expect(useStack.getState().phaseCreate('Nachtrag')).not.toBeNull();
    expect(asksBeforeClosing()).toBe(true);
  });

  it('opening another Workflow keeps the unsaved work of the one just left', async () => {
    renderHook(() => useSession());
    useStore.getState().addManualPosition();
    const { stack, activeTrack } = useStack.getState();
    const other = stack?.tracks.find((t) => t.id !== activeTrack);
    expect(other).toBeDefined();
    expect(await openWorkflow(other!.id, 'Test')).toBeNull();
    expect(asksBeforeClosing()).toBe(true);
  });

  it('a marking of the PDF-Werkzeug not saved in a marking file asks too (it is not in the project)', () => {
    renderHook(() => useSession());
    expect(asksBeforeClosing()).toBe(false);
    const s = studioPlanDesk.open('Grundriss_EG.pdf', new Uint8Array([37, 80, 68, 70]));
    s.add({ id: 'm1', art: 'text', seite: 1, punkte: [{ x: 10, y: 10 }], fang: [null], bezeichnung: 'Prüfen', notiz: '' });
    expect(planWorkUnsaved()).toBe(true);
    expect(useStore.getState().dirty).toBe(false);
    expect(asksBeforeClosing()).toBe(true);
    s.saved();
    expect(asksBeforeClosing()).toBe(false);
    studioPlanDesk.close(s.id);
  });

  it('the listener goes with the session', () => {
    const { unmount } = renderHook(() => useSession());
    useStore.getState().addManualPosition();
    expect(asksBeforeClosing()).toBe(true);
    unmount();
    expect(asksBeforeClosing()).toBe(false);
  });
});
