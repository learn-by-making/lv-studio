// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { execute } from '@lv-studio/befehle';
import { GONE_FORMULA } from '@lv-studio/core';
import type { Position } from '@lv-studio/lv-model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commandContext } from './befehle-adapter.js';
import { openMarks } from './check-marks.js';
import { useStore } from './store.js';

/**
 * Duplicates and gone positions in the store: the Prüfmarke „Duplikat“ on a copy goes with the
 * first change through any edit path, and comes back with its undo; „Alle entfallenen Positionen
 * entfernen“ is one undo step with one log line per position, a planner-only command that can
 * first be asked for the count.
 */

const s = () => useStore.getState();
const at = (key: string) => s().project?.positions.find((p) => p.key === key) as Position;
const live = () => (s().project?.positions ?? []).filter((p) => !p.flags.isRemoved);
const T1 = '2026-11-22T08:00:00.000Z';
const T2 = '2026-11-22T09:00:00.000Z';

function clock(iso: string): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
}

beforeEach(async () => {
  vi.useRealTimers();
  s().newProject();
  await s().startDemo();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('E1: „Duplikat“ in the store', () => {
  it('a duplicate carries the mark, counted in openMarks; the first change takes it away with one log line; undo brings it back', () => {
    const original = live()[0] as Position;
    clock(T1);
    const d = s().duplicatePositions([original.key]);
    if (!d.ok) throw new Error(d.grund);
    const key = d.keys[0] as string;
    expect(at(key).marks).toEqual([{ id: 'm1', at: T1, kind: 'duplikat' }]);
    expect(openMarks(s()).items).toEqual([expect.objectContaining({ positionKey: key, kind: 'duplikat', place: 'Position · Duplikat' })]);
    // Setting a note on the mark is not a change of the position.
    expect(s().markNote(key, 'm1', 'prüfen').ok).toBe(true);
    expect(at(key).marks?.[0]?.kind).toBe('duplikat');
    // The first change: a price by hand (module-actions), the mark goes, the log says it.
    clock(T2);
    const logBefore = s().project?.log.length ?? 0;
    expect(s().setManualPrice(key, 11, '').ok).toBe(true);
    expect(at(key).marks).toBeUndefined();
    expect(s().project?.log.length).toBe(logBefore + 2);
    expect(s().project?.log[0]?.text).toBe(`Prüfmarke „Duplikat“ entfällt mit der ersten Änderung: ${at(key).oz}`);
    expect(s().project?.log[1]?.text).toMatch(/ · ohne Angabe$/);
    expect(openMarks(s()).count).toBe(0);
    expect(s().undoLv().ok).toBe(true);
    expect(at(key).marks).toEqual([{ id: 'm1', at: T1, kind: 'duplikat', note: 'prüfen' }]);
    expect(at(key).manualPrice).toBeUndefined();
    // Undo of the copy: position and mark go.
    expect(s().undoLv().ok).toBe(true);
    expect(s().undoLv().ok).toBe(true);
    expect(s().project?.positions.some((p) => p.key === key)).toBe(false);
  });

  it('a quantity typed by hand (store) and a Positionsart (LV action) are first changes too', () => {
    const original = live()[0] as Position;
    const a = s().duplicatePositions([original.key]);
    const b = s().duplicatePositions([original.key]);
    if (!a.ok || !b.ok) throw new Error('kein Duplikat');
    const [ka, kb] = [a.keys[0] as string, b.keys[0] as string];
    s().requestUnlock({ positionKey: ka, field: 'quantity' });
    s().applyManualValue(3, 'Aufmaß');
    expect(at(ka).marks).toBeUndefined();
    expect(at(kb).marks?.[0]?.kind).toBe('duplikat');
    expect(s().setPositionKind([kb], 'bedarf').ok).toBe(true);
    expect(at(kb).marks).toBeUndefined();
  });
});

describe('E2: „Alle entfallenen Positionen entfernen“ in the store', () => {
  /** Two positions „entfallen“: their keys are no generator's, so a regeneration cannot make them again. */
  function withGone(): [Position, Position] {
    const project = s().project;
    if (!project) throw new Error('kein Projekt');
    const [p, q] = live() as [Position, Position];
    const gone = (x: Position, key: string, extra: Partial<Position>): Position => ({
      ...x,
      ...extra,
      key,
      oz: `${x.oz}9`,
      formula: GONE_FORMULA,
      quantityMissing: true,
      flags: { isRemoved: true },
    });
    const a = gone(p, 'flaechen:weg-a', { overrides: { quantity: { value: 4, original: 2, date: T1, reason: 'Aufmaß' } } });
    const b = gone(q, 'flaechen:weg-b', { marks: [{ id: 'm1', note: 'klären', at: T1 }] });
    useStore.setState({ project: { ...project, positions: [...project.positions, a, b] } });
    return [a, b];
  }

  it('asks for the count, removes all in one undo step, one log line per position; a regeneration does not bring them back', async () => {
    const [a, b] = withGone();
    expect(s().gonePositionCount()).toBe(2);
    const undos = s().project?.history.undo.length ?? 0;
    const log = s().project?.log.length ?? 0;
    const r = s().removeGonePositions();
    expect(r).toMatchObject({ ok: true, text: '2 entfallene Positionen entfernt' });
    expect(s().project?.positions.some((p) => p.key === a.key || p.key === b.key)).toBe(false);
    expect(s().project?.history.undo.length).toBe(undos + 1);
    // Newest first: the two position lines above the summary; nothing older changed.
    const lines = (s().project?.log ?? []).slice(0, 3).map((e) => e.text);
    expect(lines[2]).toBe('2 entfallene Positionen entfernt');
    expect(lines[1]).toMatch(new RegExp(`^Entfallene Position entfernt: ${a.oz.replace(/\./g, '\\.')} .* · mit Menge von Hand 4,00 .*\\(Grund / Quelle: Aufmaß\\)$`));
    expect(lines[0]).toMatch(/· mit 1 Prüfmarke \(„klären“\)$/);
    expect(s().project?.log.length).toBe(log + 3);
    expect(s().gonePositionCount()).toBe(0);
    // Nothing left: refused, nothing done.
    const again = s().removeGonePositions();
    expect(again).toEqual({ ok: false, grund: 'Keine entfallene Position im LV.' });
    // Undo: both back as they were.
    expect(s().undoLv().ok).toBe(true);
    expect(at(a.key)).toEqual(a);
    expect(at(b.key)).toEqual(b);
    expect(s().redoLv().ok).toBe(true);
    await s().generateLv();
    expect(s().project?.positions.some((p) => p.key === a.key || p.key === b.key)).toBe(false);
  });

  it('the command: count first, then remove; an AI is refused', async () => {
    withGone();
    const ctx = commandContext();
    const count = await execute('entfallene_entfernen', { nur_zaehlen: true }, { aufrufer: 'mensch', ctx });
    expect(count).toEqual({ ok: true, text: '2 entfallene Positionen im LV.' });
    expect(s().gonePositionCount()).toBe(2);
    const ai = await execute('entfallene_entfernen', {}, { aufrufer: 'claude-mcp', ctx, modell: 'x' });
    expect(ai.ok).toBe(false);
    expect(s().gonePositionCount()).toBe(2);
    const r = await execute('entfallene_entfernen', {}, { aufrufer: 'mensch', ctx });
    expect(r).toMatchObject({ ok: true });
    expect(s().gonePositionCount()).toBe(0);
  });
});
