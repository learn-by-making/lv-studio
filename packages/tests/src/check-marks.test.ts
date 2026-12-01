import {
  carryManual,
  editCheckMarkNote,
  GONE_FORMULA,
  generateInto,
  historyStep,
  type Lv,
  parseProject,
  quantityBreakdownCsv,
  rememberStep,
  redo,
  removeCheckMark,
  serializeProject,
  setCheckMark,
  setCheckMarkDone,
  setOverride,
  undo,
  unlockField,
} from '@lv-studio/core';
import { DEMO_MAPPING, defaultPrices, defaultRules, defaultTemplates, demoTableV1, generate, parseRooms } from '@lv-studio/flaechen';
import { checkGaebStructure, exportGaeb, exportGaebPriced } from '@lv-studio/gaeb';
import { emptyProject, type History, type Position, type Project, SCHEMA_VERSION } from '@lv-studio/lv-model';
import { buildLvPdf } from '@lv-studio/pdf';
import { describe, expect, it } from 'vitest';

/**
 * Prüfmarken set by hand (gbn/21): set, note, done, undone,
 * remove — each one log sentence; a mark never changes a quantity, a price, a text or a lock; a
 * regeneration and an undo step carry it; it never leaves in GAEB, PDF or CSV.
 */

const OPTIONS = { moduleKey: 'flaechen' };
const settings = { rules: defaultRules(), prices: defaultPrices(), templates: defaultTemplates() };
const { rooms } = parseRooms(demoTableV1, DEMO_MAPPING);
const full = generateInto(generate({ rooms, ...settings }), OPTIONS);
const lv0: Lv = { titles: full.titles, positions: full.positions };
const first = full.positions[0] as Position;
const second = full.positions[1] as Position;
const T1 = '2026-11-21T08:00:00.000Z';
const T2 = '2026-11-21T09:00:00.000Z';
/** A note no writer would make up: if it turns up in a file, the mark went out. */
const NOTE = 'PRUEFMARKE-NOTIZ-7Q3 Aufmass nachpruefen';

function ok(r: ReturnType<typeof setCheckMark>): { lv: Lv; text: string; keys: string[] } {
  if (!r.ok) throw new Error(r.grund);
  return r;
}
const at = (lv: Lv, key: string) => lv.positions.find((p) => p.key === key) as Position;
/** A position without its marks: everything a mark must leave alone. */
const withoutMarks = ({ marks: _m, ...rest }: Position) => rest;
const emptyHistory = (): History => ({ undo: [], redo: [] });
const address = { name: 'Muster GmbH (fiktiv)', street: 'Musterweg 1', postCode: '12345', city: 'Musterstadt' };
const party = { address, countryType: 'EEA' as const };

describe('Prüfmarken: the five actions (core)', () => {
  it('set on a value and on the position: id, field, note, time; one log sentence each', () => {
    const a = ok(setCheckMark(lv0, first.key, { field: 'quantity', note: `  ${NOTE}  ` }, T1));
    expect(at(a.lv, first.key).marks).toEqual([{ id: 'm1', field: 'quantity', note: NOTE, at: T1 }]);
    expect(a.text).toBe(`Prüfmarke gesetzt: ${first.oz} Menge · „${NOTE}“`);
    expect(a.keys).toEqual([first.key]);
    const b = ok(setCheckMark(a.lv, first.key, {}, T2));
    // Without a note and on the whole position: no `field`, no `note`.
    expect(at(b.lv, first.key).marks?.[1]).toEqual({ id: 'm2', at: T2 });
    expect(b.text).toBe(`Prüfmarke gesetzt: ${first.oz} Position`);
  });

  it('note, done, undone, remove; refusals say why in German', () => {
    const a = ok(setCheckMark(lv0, first.key, { field: 'unitPrice' }, T1));
    const n = ok(editCheckMarkNote(a.lv, first.key, 'm1', NOTE));
    expect(n.text).toBe(`Prüfmarke ${first.oz} EP: Notiz geschrieben · „${NOTE}“`);
    expect(editCheckMarkNote(n.lv, first.key, 'm1', NOTE).ok).toBe(false);
    const d = ok(setCheckMarkDone(n.lv, first.key, 'm1', true, T2));
    expect(at(d.lv, first.key).marks?.[0]).toEqual({ id: 'm1', field: 'unitPrice', note: NOTE, at: T1, done: { at: T2 } });
    expect(d.text).toBe(`Prüfmarke erledigt: ${first.oz} EP · „${NOTE}“`);
    expect(setCheckMarkDone(d.lv, first.key, 'm1', true, T2).ok).toBe(false);
    const u = ok(setCheckMarkDone(d.lv, first.key, 'm1', false, T2));
    expect(at(u.lv, first.key).marks?.[0]?.done).toBeUndefined();
    const cleared = ok(editCheckMarkNote(u.lv, first.key, 'm1', '   '));
    expect(at(cleared.lv, first.key).marks?.[0]).toEqual({ id: 'm1', field: 'unitPrice', at: T1 });
    const r = ok(removeCheckMark(cleared.lv, first.key, 'm1'));
    expect(r.text).toBe(`Prüfmarke entfernt: ${first.oz} EP`);
    // The last mark gone: no empty list left on the position.
    expect(at(r.lv, first.key)).not.toHaveProperty('marks');
    expect(at(r.lv, first.key)).toEqual(first);
    const missing = removeCheckMark(r.lv, first.key, 'm1');
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.grund).toBe(`${first.oz}: keine Prüfmarke „m1“.`);
    const nowhere = setCheckMark(lv0, 'gibt-es-nicht', {}, T1);
    expect(nowhere.ok).toBe(false);
    const wrongField = setCheckMark(lv0, first.key, { field: 'formula' as never }, T1);
    expect(wrongField.ok).toBe(false);
  });

  it('a mark never changes a quantity, a price, a text, a unit, a lock or a flag — only `marks`', () => {
    // A position with a manual quantity, an unlocked text and a price: everything a mark could touch.
    const manual = setOverride(unlockField(first, 'shortText'), 'quantity', 12.5, 'Aufmaß', T1, 1).position;
    const lv: Lv = { titles: lv0.titles, positions: lv0.positions.map((p) => (p.key === first.key ? { ...manual, unitPrice: 14.5 } : p)) };
    const steps = [
      (l: Lv) => setCheckMark(l, first.key, { field: 'quantity', note: NOTE }, T1),
      (l: Lv) => setCheckMark(l, first.key, { field: 'shortText' }, T1),
      (l: Lv) => setCheckMark(l, first.key, {}, T1),
      (l: Lv) => editCheckMarkNote(l, first.key, 'm1', 'anders'),
      (l: Lv) => setCheckMarkDone(l, first.key, 'm2', true, T2),
      (l: Lv) => setCheckMarkDone(l, first.key, 'm2', false, T2),
      (l: Lv) => removeCheckMark(l, first.key, 'm3'),
    ];
    let current = lv;
    for (const step of steps) {
      const next = ok(step(current));
      expect(next.lv.titles).toBe(lv.titles);
      for (const p of next.lv.positions) {
        const before = at(lv, p.key);
        if (p.key !== first.key) expect(p).toBe(at(current, p.key));
        expect(withoutMarks(p)).toEqual(withoutMarks(before));
      }
      current = next.lv;
    }
    expect(at(current, first.key).marks?.map((m) => m.id)).toEqual(['m1', 'm2']);
  });
});

describe('Prüfmarken over a regeneration (carryManual)', () => {
  const marked = ok(setCheckMark(lv0, first.key, { field: 'quantity', note: NOTE }, T1)).lv;

  it('stays by position key, as it was', () => {
    const after = carryManual(full, marked.positions, marked.titles);
    expect(at(after, first.key).marks).toEqual(at(marked, first.key).marks);
    expect(withoutMarks(at(after, first.key))).toEqual(first);
  });

  it('on a value that moved: stays, and is no conflict', () => {
    // The generator now says another quantity than when the mark was set.
    const moved = { ...full, positions: full.positions.map((p) => (p.key === first.key ? { ...p, source: { ...p.source, quantity: p.source.quantity + 7 } } : p)) };
    const after = carryManual(moved, marked.positions, marked.titles);
    const p = at(after, first.key);
    expect(p.marks).toEqual(at(marked, first.key).marks);
    expect(p.source.quantity).toBe(first.source.quantity + 7);
    expect(p.conflicts).toEqual({});
    expect(p.flags.isRemoved).toBeUndefined();
  });

  it('on a position that is „entfallen“: the position stays with its mark — a mark is the planner’s layer', () => {
    const without = { titles: full.titles, positions: full.positions.filter((p) => p.key !== first.key) };
    const after = carryManual(without, marked.positions, marked.titles);
    const kept = at(after, first.key);
    expect(kept.flags.isRemoved).toBe(true);
    expect(kept.formula).toBe(GONE_FORMULA);
    expect(kept.marks).toEqual(at(marked, first.key).marks);
    expect(after.gone).toEqual([{ key: first.key, oz: first.oz, shortText: first.source.shortText, kept: true }]);
    // A second run keeps it again, and the row back brings the position back with the mark.
    const twice = carryManual(without, after.positions, after.titles);
    expect(at(twice, first.key).marks).toEqual(kept.marks);
    const back = carryManual(full, twice.positions, twice.titles);
    expect(at(back, first.key).flags.isRemoved).toBeUndefined();
    expect(at(back, first.key).marks).toEqual(kept.marks);
  });

  it('a position without marks and without manual values still goes when its row goes', () => {
    const without = { titles: full.titles, positions: full.positions.filter((p) => p.key !== second.key) };
    const after = carryManual(without, marked.positions, marked.titles);
    expect(after.positions.some((p) => p.key === second.key)).toBe(false);
  });
});

describe('Prüfmarken and undo / redo', () => {
  it('undo takes a mark back on a generated position, redo sets it again; nothing else moves', () => {
    const r = ok(setCheckMark(lv0, first.key, { field: 'quantity', note: NOTE }, T1));
    const history = rememberStep(emptyHistory(), historyStep(lv0, r.lv, 'Prüfmarke setzen', T1));
    const back = undo(r.lv, history);
    if (!back) throw new Error('no undo');
    expect(at(back.lv, first.key).marks).toBeUndefined();
    expect(at(back.lv, first.key)).toEqual(first);
    const again = redo(back.lv, back.verlauf);
    if (!again) throw new Error('no redo');
    expect(at(again.lv, first.key).marks).toEqual(at(r.lv, first.key).marks);
  });

  it('undo of a done step opens the mark again', () => {
    const a = ok(setCheckMark(lv0, first.key, {}, T1)).lv;
    const d = ok(setCheckMarkDone(a, first.key, 'm1', true, T2));
    const back = undo(d.lv, rememberStep(emptyHistory(), historyStep(a, d.lv, 'erledigt', T2)));
    expect(back && at(back.lv, first.key).marks).toEqual([{ id: 'm1', at: T1 }]);
  });
});

describe('Prüfmarken in the project file (gbn/21)', () => {
  const withMarks = (): Project => {
    const a = ok(setCheckMark(lv0, first.key, { field: 'quantity', note: NOTE }, T1)).lv;
    const b = ok(setCheckMark(a, first.key, {}, T1)).lv;
    const c = ok(setCheckMarkDone(b, first.key, 'm2', true, T2)).lv;
    return { ...emptyProject('Prüfmarken'), titles: c.titles, positions: c.positions };
  };

  it('a gbn/21 file round-trips its marks exactly, under English field names', () => {
    const project = withMarks();
    const text = serializeProject(project);
    expect(text).toContain(`"schemaVersion": "${SCHEMA_VERSION}"`);
    expect(text).toContain('"marks": [');
    expect(text).toContain(`"note": "${NOTE}"`);
    expect(text).toContain('"field": "quantity"');
    const again = parseProject(text);
    expect(at(again, first.key).marks).toEqual(at(project, first.key).marks);
    expect(again).toEqual(project);
    expect(serializeProject(again)).toBe(text);
  });

  it('a mark with a field that is not a value is refused when the file is read', () => {
    const raw = JSON.parse(serializeProject(withMarks())) as { positions: Record<string, unknown>[] };
    const p0 = raw.positions.find((p) => p.key === first.key) as Record<string, unknown>;
    p0.marks = [{ id: 'm1', field: 'formula', at: T1 }];
    expect(() => parseProject(JSON.stringify(raw))).toThrow(/marks/);
  });
});

describe('Prüfmarken never leave in GAEB, PDF or CSV', () => {
  /** Marks with the note on every position, on the position and on each value field. */
  const all: Lv = {
    titles: lv0.titles,
    positions: lv0.positions.map((p) => ({
      ...p,
      unitPrice: p.unitPrice ?? 10,
      marks: [
        { id: 'm1', note: NOTE, at: T1 },
        { id: 'm2', field: 'quantity' as const, note: NOTE, at: T1 },
        { id: 'm3', field: 'unitPrice' as const, note: NOTE, at: T1, done: { at: T2 } },
        // The mark „Duplikat“ (gbn/22) goes nowhere either.
        { id: 'm4', at: T1, kind: 'duplikat' as const },
      ],
    })),
  };
  const words = ['PRUEFMARKE-NOTIZ-7Q3', 'Prüfmarke', 'Pruefmarke', 'marks', 'Duplikat', 'duplikat'];

  it('GAEB X81, X82, X83 and priced X84, X86: no note, no mark; the files stay valid', () => {
    for (const phase of ['81', '82', '83'] as const) {
      const out = exportGaeb(all.positions, all.titles, { projectName: 'Beispiel', phase, version: '3.3' });
      for (const w of words) expect(out.xml, `X${phase}`).not.toContain(w);
      expect(checkGaebStructure(out.xml).errors).toEqual([]);
      // The same file as without marks.
      const plain = exportGaeb(lv0.positions.map((p) => ({ ...p, unitPrice: p.unitPrice ?? 10 })), lv0.titles, { projectName: 'Beispiel', phase, version: '3.3' });
      expect(out.xml).toBe(plain.xml);
    }
    for (const phase of ['84', '86'] as const) {
      const out =
        phase === '84'
          ? exportGaebPriced(all.positions, all.titles, { projectName: 'Beispiel', phase, version: '3.3', bidder: party })
          : exportGaebPriced(all.positions, all.titles, { projectName: 'Beispiel', phase, version: '3.3', owner: party, contractor: party, site: { address } });
      for (const w of words) expect(out.xml, `X${phase}`).not.toContain(w);
    }
  });

  it('PDF and the Mengenermittlung CSV: no note', () => {
    const pdf = buildLvPdf(
      all.titles.map((t) => ({ oz: t.key, name: t.name })),
      all.positions,
      { projectName: 'Beispiel', withPrices: true, vat: 19, date: new Date(2026, 10, 21), producer: 'Test', includeRemoved: true },
    );
    const pdfText = new TextDecoder('latin1').decode(pdf.bytes);
    for (const w of words) expect(pdfText).not.toContain(w);
    const csv = quantityBreakdownCsv(all.positions);
    for (const w of words) expect(csv).not.toContain(w);
    expect(csv).toBe(quantityBreakdownCsv(lv0.positions.map((p) => ({ ...p, unitPrice: p.unitPrice ?? 10 }))));
  });
});
