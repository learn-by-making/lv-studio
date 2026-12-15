// @vitest-environment jsdom
/**
 * Lindenhof, a quantity typed by hand with a reason,
 * then the room list 03 without the nine rooms 0.04, 0.06, 0.13, 1.04, 1.08, 1.12, 2.05, 2.09, 2.12
 * (rebuilt here from example file 03), then ↻ on the LV.
 * Each test (a)–(d) pins one consequence.
 */
import 'fake-indexeddb/auto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, URL as NodeURL } from 'node:url';
import { writeXlsx, type XlsxWriteSheet } from '@lv-studio/datei';
import { conflictSource, type Position, quantityMissing } from '@lv-studio/lv-model';
import { beforeAll, describe, expect, it } from 'vitest';
import { loadExample } from './examples.js';
import { rowsFrom } from './examples-sources.js';
import { checkInput, editorJustification, justificationMandatory, showsJustification } from './lv-table.js';
import { refreshMainLv, sourceLoaded } from './refresh.js';
import { useStore } from './store.js';

const LINDENHOF = fileURLToPath(new NodeURL('../../../beispiele/lindenhof/', import.meta.url));
const FILES: Record<string, Uint8Array> = {};
for (const name of readdirSync(LINDENHOF)) {
  if (/\.(xlsx|x8[1-6]|ifc|csv|txt|pdf|json)$/i.test(name)) FILES[`lindenhof/${name}`] = new Uint8Array(readFileSync(join(LINDENHOF, name)));
}
const GONE = ['0.04', '0.06', '0.13', '1.04', '1.08', '1.12', '2.05', '2.09', '2.12'];
const s = () => useStore.getState();
const at = (oz: string) => (s().project?.positions ?? []).find((p) => p.oz === oz) as Position;
const read = (n: string | null) => {
  const v = n === null ? Number.NaN : Number(n.replace(',', '.'));
  return Number.isFinite(v) ? v : null;
};
const TEXTS = { quantityReason: 'Menge eingetragen (fehlte in der Quelle)', priceReason: 'EP von Hand' };

/** The linoleum position (in the joined LV under „Teil-LV Böden“, NE10): its quantity comes only from the nine rooms (Menge = Bodenfläche of 0.04 … 2.12). */
const LINO = '1.1.02.0010';
let before: Position;

beforeAll(async () => {
  await loadExample('lindenhof', FILES);
  before = structuredClone(at(LINO));
  s().requestUnlock({ positionKey: before.key, field: 'quantity' });
  s().applyManualValue(400, 'Aufmaß vor Ort');
  const rows = rowsFrom({ name: '03.xlsx', bytes: FILES['lindenhof/03_Raumliste_Lindenhof_Stand-2026-10-14.xlsx'] as Uint8Array });
  const short = rows.filter((r) => !GONE.includes(String(r[0]).trim()));
  expect(rows.length - short.length).toBe(GONE.length);
  const sheet = { name: 'Raumliste', zeilen: short } as XlsxWriteSheet;
  // KA3.1: the room list is loaded at IN, into the Liste of Räume, as the example loads it.
  const loaded = await s().inFileLoad('liste', { name: 'Raumliste_Lindenhof_Stand-2026-10-14_ohne-9-Raeume.xlsx', inhalt: new Uint8Array(writeXlsx([sheet])) }, { instanceId: 'liste-raeume' });
  expect(loaded.atIn).toBe(true);
  await sourceLoaded(loaded.source);
  await refreshMainLv();
}, 120_000);

describe('guide D on Lindenhof: the nine rooms gone, ↻ on the LV', () => {
  it('(a) a template position whose rooms are all gone stays, quantity „fehlt“: the template emits it, so it never takes the „entfallen“ path', () => {
    // Before: 468 m² from exactly the nine rooms.
    expect(before.contributions.map((c) => c.roomId).sort()).toEqual([...GONE].sort());
    const p = at(LINO);
    expect(p.key).toBe(before.key);
    expect(p.flags.isRemoved).not.toBe(true);
    expect(p.quantityMissing).toBe(true);
    expect(p.contributions).toEqual([]);
    expect(p.formula).toContain('Menge vom Planer einzutragen');
    // Nothing „entfallen“: no line in the log, and no position marked so.
    expect((s().project?.log ?? []).some((l) => l.text.startsWith('Quellzeile entfallen'))).toBe(false);
    expect((s().project?.positions ?? []).some((p) => p.flags.isRemoved === true && p.deleted === undefined && p.manual !== true)).toBe(false);
  });

  it('(b) the hand value meets a source without a value: the conflict says „fehlt“, never 0', () => {
    const p = at(LINO);
    expect(p.overrides.quantity?.value).toBe(400);
    expect(p.overrides.quantity?.reason).toBe('Aufmaß vor Ort');
    // The stored conflict keeps the placeholder 0 (its field takes no empty value); it is not a quantity.
    expect(p.conflicts.quantity?.source).toBe(0);
    expect(conflictSource(p, 'quantity')).toBeNull();
    expect(conflictSource(at('1.1.02.0020'), 'quantity')).toBeUndefined();
  });

  it('(c) „1 übersprungen“ counts one note, not a room: the reason the quantity is open; it stands in the row’s list', () => {
    const p = at(LINO);
    expect(p.skipped).toEqual(['Menge offen — aus einer Vorlage übernommen, nicht gesetzt (keine 0)']);
  });

  it('(d) a quantity typed into a position without one: the reason is offered, and it can be changed whenever the value is', () => {
    s().resolveConflict(at(LINO).key, 'quantity', 'source');
    const p = at(LINO);
    expect(quantityMissing(p)).toBe(true);
    // Offered, not mandatory: without one the layout's sentence stands.
    expect(showsJustification(p, 'quantity')).toBe(true);
    expect(justificationMandatory(p, 'quantity')).toBe(false);
    expect(checkInput(p, 'quantity', '120', '', read, TEXTS)).toEqual({ ok: true, change: true, field: 'quantity', value: 120, reason: TEXTS.quantityReason });
    expect(checkInput(p, 'quantity', '120', 'Aufmaß Bauleitung', read, TEXTS)).toMatchObject({ reason: 'Aufmaß Bauleitung' });
    s().requestUnlock({ positionKey: p.key, field: 'quantity' });
    s().applyManualValue(120, TEXTS.quantityReason);
    // Changed again: the editor shows the reason it has, and a new one is written.
    const q = at(LINO);
    expect(showsJustification(q, 'quantity')).toBe(true);
    expect(editorJustification(q, 'quantity')).toBe(TEXTS.quantityReason);
    expect(checkInput(q, 'quantity', '130', 'Aufmaß korrigiert', read, TEXTS)).toMatchObject({ change: true, value: 130, reason: 'Aufmaß korrigiert' });
  });
});
