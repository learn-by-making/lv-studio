// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { parseProject, serializeProject } from '@lv-studio/core';
import { isUnlocked, type Position, quantityOf, SCHEMA_VERSION } from '@lv-studio/lv-model';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { needsRelease, quantityMissingInRow, tablesGroups } from './lv-table.js';
import { useStore } from './store.js';
import { nextTypingRow, typingMissing, typingOrder, typingRows, typingTakes } from './typing-mode.js';

const s = () => useStore.getState();
const at = (key: string) => s().project?.positions.find((p) => p.key === key) as Position;
const REASON = 'Mengen aus dem Aufmaßprogramm übernommen';
const T1 = '2026-11-20T09:00:01.000Z';
const T2 = '2026-11-20T09:00:07.000Z';
const T3 = '2026-11-20T09:00:13.000Z';

/**
 * The first six rows of the demo, in the table's order, shaped for the mode:
 * 0 a calculated quantity with a price · 1 an Ausführungsbeschreibung (no quantity, no price) ·
 * 2 quantity missing · 3 deleted · 4 quantity missing and no price · 5 no price.
 */
let o: string[] = [];

beforeEach(async () => {
  vi.useRealTimers();
  s().newProject();
  await s().startDemo();
  useStore.setState({ typing: null });
  const project = s().project;
  if (!project) throw new Error('no demo project');
  // Six rows in a row: six plain positions with their quantity, put first under the first title.
  const plain = (p: Position) => typingTakes(p, 'menge') && !quantityMissingInRow(p);
  const six = project.positions.filter(plain).slice(0, 6);
  if (six.length < 6) throw new Error('demo has fewer than six plain positions');
  o = six.map((p) => p.key);
  const title = tablesGroups(s())[0]?.title.key as string;
  const front = new Set(o);
  const positions = [
    ...six.map((p) => ({ ...p, title })),
    ...project.positions.filter((p) => !front.has(p.key)),
  ];
  const shaped: Record<string, (p: Position) => Position> = {
    [o[0] as string]: (p) => ({ ...p, unitPrice: 10 }),
    [o[1] as string]: (p) => ({ ...p, kind: 'ausfuehrungsbeschreibung' }),
    [o[2] as string]: (p) => ({ ...p, quantityMissing: true, source: { ...p.source, quantity: 0 }, unitPrice: 20 }),
    [o[3] as string]: (p) => ({ ...p, flags: { ...p.flags, isRemoved: true } }),
    [o[4] as string]: (p) => ({ ...p, quantityMissing: true, source: { ...p.source, quantity: 0 }, unitPrice: null }),
    [o[5] as string]: (p) => ({ ...p, unitPrice: null }),
  };
  useStore.setState({
    project: { ...project, positions: positions.map((p) => shaped[p.key]?.(p) ?? p) },
  });
});

afterEach(() => {
  vi.useRealTimers();
});

function clock(iso: string): void {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(iso));
}

describe('typing mode, Menge, all rows', () => {
  it('„Grund / Quelle“ may stay empty (2026-11-22): the mode starts, a calculated quantity is written without a made-up reason, the log says „ohne Angabe“', () => {
    const [k0] = o as [string];
    const before0 = quantityOf(at(k0));
    clock(T1);
    const r = s().typingStart('menge', '  ', 'alle');
    expect(r.ok).toBe(true);
    expect(s().project?.log[0]?.text).toMatch(/· Grund \/ Quelle: ohne Angabe$/);
    expect(s().typingWrite(k0, '7')).toMatchObject({ ok: true, written: true });
    expect(at(k0).overrides.quantity).toEqual({ value: 7, original: before0, date: T1, reason: '' });
    expect(s().project?.log[0]?.text).toMatch(/manuell geändert auf 7 · ohne Angabe$/);
    expect(s().typingEnd().ok).toBe(true);
    expect(s().project?.log[0]?.text).toMatch(/· Grund \/ Quelle: ohne Angabe$/);
  });

  it('every value keeps its original, the one reason and its own moment; empty skips; invalid is refused', () => {
    const [k0, , k2, , k4] = o as [string, string, string, string, string];
    const before0 = quantityOf(at(k0));
    const logBefore = structuredClone(s().project?.log ?? []);

    clock(T1);
    const started = s().typingStart('menge', REASON, 'alle');
    expect(started.ok).toBe(true);
    expect(s().project?.log[0]?.text).toMatch(/^Eingabemodus Menge begonnen · alle Positionen \(\d+ Positionen\) · Grund \/ Quelle: Mengen aus dem/);
    expect(s().typing).toMatchObject({ column: 'menge', scope: 'alle', reason: REASON, startedAt: T1, written: 0, skipped: 0, keys: null });
    expect(s().typingNext(null)).toBe(k0);

    // A value: through the single manual-value path.
    const w0 = s().typingWrite(k0, '12,5');
    expect(w0).toMatchObject({ ok: true, written: true });
    // Enter goes past the Ausführungsbeschreibung (1) to the next row that takes a quantity.
    expect(w0.ok && w0.next).toBe(k2);
    expect(at(k0).overrides.quantity).toEqual({ value: 12.5, original: before0, date: T1, reason: REASON });
    expect(s().project?.manualHistory[0]).toMatchObject({ positionKey: k0, field: 'quantity', to: 12.5, reason: REASON, ts: T1 });
    expect(s().project?.log[0]?.text).toContain(REASON);

    // Empty: the cell stays „fehlt“, nothing is written, the row counts as skipped.
    const log2 = s().project?.log;
    const w2 = s().typingWrite(k2, '   ');
    expect(w2).toEqual({ ok: true, written: false, unchanged: false, next: k4 });
    expect(quantityMissingInRow(at(k2))).toBe(true);
    expect(at(k2).overrides.quantity).toBeUndefined();
    expect(s().project?.log).toBe(log2);

    // Not a number: refused in German, the cell stays.
    const bad = s().typingWrite(k4, '12abc');
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.grund).toMatch(/ist keine Zahl/);
    expect(quantityMissingInRow(at(k4))).toBe(true);

    // A typed 0 is no value (E3, 2026-11-22): exactly like an empty Enter — skipped, the cell stays „fehlt“.
    const log4 = s().project?.log;
    expect(s().typingWrite(k4, '0')).toMatchObject({ ok: true, written: false, unchanged: false });
    expect(s().typingWrite(k0, '0,00')).toMatchObject({ ok: true, written: false, unchanged: false });
    expect(at(k0).overrides.quantity?.value).toBe(12.5);
    expect(quantityMissingInRow(at(k4))).toBe(true);
    expect(at(k4).overrides.quantity).toBeUndefined();
    expect(s().project?.log).toBe(log4);
    // A negative quantity stays allowed.
    clock(T2);
    const w4 = s().typingWrite(k4, '-2');
    expect(w4).toMatchObject({ ok: true, written: true });
    expect(at(k4).overrides.quantity).toEqual({ value: -2, original: 0, date: T2, reason: REASON });
    expect(quantityMissingInRow(at(k4))).toBe(false);

    // The same value again is no change: skipped, no second manual value.
    const again = s().typingWrite(k0, '12,5');
    expect(again).toMatchObject({ ok: true, written: false, unchanged: true });

    // A row without a quantity is refused.
    const ab = s().typingWrite(o[1] as string, '3');
    expect(ab.ok).toBe(false);

    clock(T3);
    const end = s().typingEnd();
    expect(end.ok).toBe(true);
    const log = s().project?.log ?? [];
    expect(log[0]?.text).toBe(`Eingabemodus Menge beendet · 2 Werte eingetragen, 4 Zeilen übersprungen · Grund / Quelle: ${REASON}`);
    expect(log[0]?.ts).toBe(T3);
    expect(log[0]?.details?.sections[0]?.rows.map((r) => [r.subject, r.before, r.after])).toEqual([
      [at(k0).oz, `${new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(before0)} ${at(k0).unit}`, `12,50 ${at(k0).unit}`],
      [at(k4).oz, 'fehlt', `-2,00 ${at(k4).unit}`],
    ]);
    // Append-only: start line, the two value lines and the end line on top; nothing before changed.
    expect(log.slice(4)).toEqual(logBefore);
    expect(log.slice(0, 4).map((e) => e.ts)).toEqual([T3, T2, T1, T1]);
    expect(s().typing).toBeNull();
    expect(s().typingWrite(k0, '1')).toEqual({ ok: false, grund: 'Kein Eingabemodus aktiv.' });
  });

  it('undo takes back one value at a time, as for a single manual value; the log stays', () => {
    const [k0, , k2] = o as [string, string, string];
    const q0 = quantityOf(at(k0));
    s().typingStart('menge', REASON, 'alle');
    s().typingWrite(k0, '7');
    s().typingWrite(k2, '8');
    const logLength = s().project?.log.length ?? 0;
    expect(s().undoLv().ok).toBe(true);
    expect(at(k2).overrides.quantity).toBeUndefined();
    expect(at(k0).overrides.quantity?.value).toBe(7);
    expect(s().undoLv().ok).toBe(true);
    expect(quantityOf(at(k0))).toBe(q0);
    expect((s().project?.log.length ?? 0) >= logLength).toBe(true);
  });
});

describe('typing mode, Menge, only missing', () => {
  it('visits only the rows missing at the start, unlocks them together and logs it', () => {
    const [k0, , k2, , k4] = o as [string, string, string, string, string];
    const r = s().typingStart('menge', REASON, 'fehlt');
    expect(r.ok).toBe(true);
    const keys = r.ok ? r.keys : [];
    expect(keys).toContain(k2);
    expect(keys).toContain(k4);
    expect(keys).not.toContain(k0);
    for (const k of keys) {
      expect(quantityMissingInRow(at(k))).toBe(true);
      expect(isUnlocked(at(k), 'quantity')).toBe(true);
      expect(needsRelease(at(k), 'quantity')).toBe(false);
    }
    const log = s().project?.log ?? [];
    expect(log[0]?.kind).toBe('unlock');
    expect(log[0]?.text).toMatch(/fehlende Mengen? ohne Sperre/);
    expect(log[1]?.text).toMatch(/^Eingabemodus Menge begonnen · nur Positionen, deren Wert fehlt/);

    // Enter: from 2 past the deleted 3 to 4. The set is fixed at the start: a row already typed
    // stays in it (so it can be corrected), a row that was not missing never enters.
    const w = s().typingWrite(k2, '4,25');
    expect(w.ok && w.next).toBe(k4);
    expect(s().typingNext(k0)).toBe(k2);
    const refused = s().typingWrite(k0, '5');
    expect(refused.ok).toBe(false);
    if (!refused.ok) expect(refused.grund).toMatch(/gehört nicht zum Eingabemodus/);
    expect(typingRows(s()).map((p) => p.key)).toEqual(keys);
  });
});

describe('typing mode, EP', () => {
  it('an original, never 0 or a cleared price from an empty Enter or a typed 0', () => {
    const [k0, k1, , , k4, k5] = o as [string, string, string, string, string, string];
    clock(T1);
    expect(s().typingStart('ep', 'Preisspiegel 2026', 'alle').ok).toBe(true);
    expect(s().typingNext(k0)).not.toBe(k1);

    const w0 = s().typingWrite(k0, '14,50 €');
    expect(w0.ok && w0.written).toBe(true);
    expect(at(k0).unitPrice).toBe(14.5);
    expect(at(k0).manualPrice).toEqual({ value: 14.5, original: 10, date: T1, reason: 'Preisspiegel 2026' });

    // Empty on a price that is there: stays. Empty on a missing one: stays missing, not 0.
    expect(s().typingWrite(k0, '').ok).toBe(true);
    expect(at(k0).unitPrice).toBe(14.5);
    expect(s().typingWrite(k5, '').ok).toBe(true);
    expect(at(k5).unitPrice).toBeNull();
    expect(at(k5).manualPrice).toBeUndefined();
    // A typed 0 is no price (E3): treated like the empty Enter.
    expect(s().typingWrite(k5, '0')).toMatchObject({ ok: true, written: false });
    expect(at(k5).unitPrice).toBeNull();
    expect(at(k5).manualPrice).toBeUndefined();

    // A kind without price is refused; so is a negative price (setPrice's rule).
    expect(s().typingWrite(k1, '3').ok).toBe(false);
    expect(s().typingWrite(k4, '-3').ok).toBe(false);
    expect(at(k4).unitPrice).toBeNull();

    expect(s().typingEnd().ok).toBe(true);
    expect(s().project?.log[0]?.text).toMatch(/^Eingabemodus EP beendet · 1 Wert eingetragen, 3 Zeilen übersprungen/);
  });

  it('„Grund / Quelle“ may stay empty: the price keeps its original, the log line says „ohne Angabe“', () => {
    const [k0] = o as [string];
    clock(T1);
    expect(s().typingStart('ep', '', 'alle').ok).toBe(true);
    expect(s().typingWrite(k0, '9,90')).toMatchObject({ ok: true, written: true });
    expect(at(k0).manualPrice).toEqual({ value: 9.9, original: 10, date: T1, reason: '' });
    expect(s().project?.log[0]?.text).toMatch(/ · ohne Angabe$/);
  });

  it('only missing prices: the rows without a price at the start', () => {
    const [k0, , , , k4, k5] = o as [string, string, string, string, string, string];
    const r = s().typingStart('ep', 'Preisspiegel', 'fehlt');
    expect(r.ok).toBe(true);
    const keys = r.ok ? r.keys : [];
    expect(keys).toEqual(expect.arrayContaining([k4, k5]));
    expect(keys).not.toContain(k0);
    // No unlock line for prices: the price has its own lock rule (`priceLock`), unchanged.
    expect(s().project?.log[0]?.kind).toBe('edit');
    expect(s().typingNext(k4)).toBe(k5);
  });
});

describe('typing mode: next row, pure', () => {
  it('skips titles’ other kinds, deleted rows, lump sums over rooms (Menge) and open conflicts', () => {
    const order = typingOrder(s());
    const [k0, k1, k2] = o as [string, string, string];
    expect(nextTypingRow(order, null, 'menge', null)).toBe(order.find((p) => typingTakes(p, 'menge'))?.key);
    expect(nextTypingRow(order, k0, 'menge', null)).toBe(k2);
    expect(nextTypingRow(order, k0, 'menge', [k0])).toBeNull();
    expect(nextTypingRow(order, k1, 'ep', null)).toBe(k2);

    const lump = { ...at(k2), unit: 'psch' };
    if (lump.contributions.length > 0) {
      expect(typingTakes(lump, 'menge')).toBe(false);
      expect(typingTakes(lump, 'ep')).toBe(true);
    }
    expect(typingTakes({ ...at(k0), flags: { isRemoved: true } }, 'menge')).toBe(false);
    expect(typingMissing(at(k2), 'menge')).toBe(true);
    expect(typingMissing(at(k0), 'ep')).toBe(false);

    const conflicted = order.map((p) => (p.key === k2 ? { ...p, conflicts: { quantity: { source: 3, manual: 4 } } } : p));
    expect(nextTypingRow(conflicted, k0, 'menge', null)).not.toBe(k2);
    const priceConflicted = order.map((p) => (p.key === k2 ? { ...p, priceConflict: { source: 3, manual: 4 } } : p));
    expect(nextTypingRow(priceConflicted, k1, 'ep', null)).not.toBe(k2);
  });
});

describe('typing mode: session state, not the project file', () => {
  it('the stored project round-trips unchanged after a mode with several values', () => {
    const [k0, , k2, , k4] = o as [string, string, string, string, string];
    s().typingStart('menge', REASON, 'alle');
    s().typingWrite(k0, '1,5');
    s().typingWrite(k2, '2');
    s().typingWrite(k4, '');
    s().typingEnd();
    s().typingStart('ep', 'Preisspiegel', 'fehlt');
    s().typingWrite(k4, '3,10');
    s().typingEnd();
    const project = s().project;
    if (!project) throw new Error('no project');
    const text = serializeProject(project);
    expect(text).not.toMatch(/"typing"/);
    const again = parseProject(text);
    expect(again).toEqual(project);
    // The reader orders keys by the schema; after one load the text is stable.
    const stored = serializeProject(again);
    expect(serializeProject(parseProject(stored))).toBe(stored);
    expect(again.schemaVersion).toBe(SCHEMA_VERSION);
    expect(SCHEMA_VERSION).toBe('gbn/22');
  });

  it('a mode belongs to its project: another project ends it', () => {
    expect(s().typingStart('menge', REASON, 'alle').ok).toBe(true);
    expect(s().typingStart('menge', REASON, 'alle').ok).toBe(false);
    s().newProject();
    expect(s().typingWrite(o[0] as string, '1')).toEqual({ ok: false, grund: 'Kein Eingabemodus aktiv.' });
    expect(s().typing).toBeNull();
  });
});
