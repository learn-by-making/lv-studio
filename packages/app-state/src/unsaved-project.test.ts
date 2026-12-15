// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { addItem, addTrade, type ProjectStack, publish } from '@lv-studio/stapel';
import { beforeEach, describe, expect, it } from 'vitest';
import { useStack } from './stack-store.js';
import { useStore } from './store.js';

/**
 * NB2.3: a change on project level is unsaved work, as a change of the LV is: one flag
 * (`useStore.dirty`), set by every change that goes through the stack's one door (`aendere`).
 * Bookkeeping that is no change of the planner's leaves it as it is. Fictional data only.
 */
const sp = () => useStack.getState();
const unsaved = () => useStore.getState().dirty;

beforeEach(() => {
  useStack.setState({ stack: null, activeTrack: null, activeTrade: null, activeNode: null, loaded: null, message: null });
  sp().newProject('2d', 'Gemeindehaus Lindenallee', ['Bodenbelag']);
  useStore.setState({ dirty: false, saved: true });
});

const tools = (patch: Record<string, unknown>) => (s: ProjectStack): ProjectStack => ({ ...s, tools: { ...s.tools, ...patch } });

describe('changes on project level mark the project unsaved (NB2.3)', () => {
  it('a fresh project is not unsaved', () => {
    expect(unsaved()).toBe(false);
  });

  it('a new Gewerk (a new LV, a Vergabeeinheit)', () => {
    expect(sp().aendere((s, w) => addTrade(s, { name: 'Maler' }, w))).toBeNull();
    expect(unsaved()).toBe(true);
  });

  it('a phase: created, renamed, moved, removed', () => {
    const id = sp().phaseCreate('Nachtrag Ost');
    expect(id).not.toBeNull();
    expect(unsaved()).toBe(true);
    for (const step of [() => sp().phaseUmbenennen(id!, 'Nachtrag West'), () => sp().phaseMove(id!, 'hoch'), () => sp().phaseRemove(id!)]) {
      useStore.setState({ dirty: false, saved: true });
      expect(step()).toBeNull();
      expect(unsaved()).toBe(true);
    }
  });

  it('an Offener Punkt', () => {
    sp().aendere((s, w) => addItem(s, { kind: 'frage', topic: 'Sockelleiste im Flur?', track: null }, w));
    expect(sp().stack?.openItems).toHaveLength(1);
    expect(unsaved()).toBe(true);
  });

  it('the dates (Terminplan)', () => {
    sp().aendere(tools({ dates: { vorgaenge: [] } }));
    expect(unsaved()).toBe(true);
  });

  it('the Ablage (its manifest, as the Ablage tool writes it)', () => {
    sp().aendere(tools({ filing: { manifest: { dateien: [] } } }));
    expect(unsaved()).toBe(true);
  });

  it('a module switched off for the project', () => {
    const r = sp().moduleSwitch('flaechen', false);
    expect(r.ok).toBe(true);
    expect(unsaved()).toBe(true);
  });

  it('a refusal changes nothing and marks nothing', () => {
    expect(sp().aendere((s, w) => addTrade(s, { name: '' }, w))).not.toBeNull();
    expect(unsaved()).toBe(false);
  });

  it('bookkeeping that is no change of the planner’s leaves the state as it is', () => {
    const track = sp().activeTrack!;
    sp().aendere((s, w) => publish(s, { track, output: 'lv', occasion: 'Lauf', at: w.now, who: w.who ?? 'planer' }), { edit: false });
    expect(unsaved()).toBe(false);
  });
});
