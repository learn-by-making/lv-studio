import type { PositionProposal } from '@lv-studio/module-api';
import { describe, expect, it } from 'vitest';
import { appendLog } from './log.js';
import { positionFromProposal, setOverride } from './merge.js';
import { setPrice } from './price.js';
import {
  readTyped,
  typingEndDetails,
  typingEndText,
  typingStartText,
  typingUnlockText,
  typingValueText,
} from './typing.js';

function generated(patch: Partial<PositionProposal> = {}) {
  return positionFromProposal(
    {
      key: 'm:a',
      titleKey: '01',
      titleName: 'Titel',
      positionNumber: '0010',
      unit: 'm²',
      shortText: 'Anstrich',
      longText: 'Anstrich Wand',
      quantity: 10,
      unitPrice: 9.8,
      contributions: [],
      skipped: [],
      formula: 'f',
      ...patch,
    },
    { moduleKey: 'm' },
  );
}

describe('typing mode: reading what was typed', () => {
  it('empty input is a skip, never 0', () => {
    expect(readTyped('', 'menge')).toEqual({ kind: 'empty' });
    expect(readTyped('   ', 'ep')).toEqual({ kind: 'empty' });
  });

  it('reads de-DE numbers; a negative quantity stays a number', () => {
    expect(readTyped('12', 'menge')).toEqual({ kind: 'number', value: 12 });
    expect(readTyped('12,5', 'menge')).toEqual({ kind: 'number', value: 12.5 });
    expect(readTyped('1.234,56', 'menge')).toEqual({ kind: 'number', value: 1234.56 });
    expect(readTyped('-3,5', 'menge')).toEqual({ kind: 'number', value: -3.5 });
    expect(readTyped('14,50 €', 'ep')).toEqual({ kind: 'number', value: 14.5 });
  });

  it('a typed 0 is no value: read exactly like an empty entry, for Menge and EP (E3)', () => {
    for (const zero of ['0', ' 0 ', '0,00', '-0', '0,0 €']) {
      expect(readTyped(zero, 'ep'), zero).toEqual({ kind: 'empty' });
    }
    for (const zero of ['0', '0,000', '+0']) expect(readTyped(zero, 'menge'), zero).toEqual({ kind: 'empty' });
  });

  it('refuses what is not a number, in German, without guessing a leading number', () => {
    for (const bad of ['abc', '12abc', '1,2,3', '1.2.3', '12 €x', '-']) {
      const r = readTyped(bad, 'menge');
      expect(r.kind, bad).toBe('refused');
      if (r.kind === 'refused') expect(r.reason).toMatch(/ist keine Zahl/);
    }
    // A euro sign is part of a price, not of a quantity.
    expect(readTyped('12 €', 'menge').kind).toBe('refused');
  });
});

describe('typing mode: reason and log lines', () => {
  it('„Grund / Quelle“ may stay empty: the lines say „ohne Angabe“, never an invented reason', () => {
    expect(typingStartText('ep', 'alle', '  ', 1)).toMatch(/· Grund \/ Quelle: ohne Angabe$/);
    expect(typingEndText('menge', '', 0, 0)).toMatch(/· Grund \/ Quelle: ohne Angabe$/);
  });

  it('names column, scope, count and reason at the start and the end', () => {
    expect(typingStartText('menge', 'fehlt', ' Aufmaß Büro Weber ', 3)).toBe(
      'Eingabemodus Menge begonnen · nur Positionen, deren Wert fehlt (3 Positionen) · Grund / Quelle: Aufmaß Büro Weber',
    );
    expect(typingStartText('ep', 'alle', 'Preisspiegel', 1)).toMatch(/^Eingabemodus EP begonnen · alle Positionen \(1 Position\)/);
    expect(typingEndText('ep', 'Preisspiegel', 2, 1)).toBe(
      'Eingabemodus EP beendet · 2 Werte eingetragen, 1 Zeile übersprungen · Grund / Quelle: Preisspiegel',
    );
    expect(typingUnlockText(0, 4)).toMatch(/4 fehlende Mengen ohne Sperre/);
    expect(typingUnlockText(2, 0)).toMatch(/2 Mengen freigegeben/);
  });

  it('a missing value is „fehlt“ in the log, never 0', () => {
    expect(typingValueText('menge', null, 'm²')).toBe('fehlt');
    expect(typingValueText('ep', null, 'm²')).toBe('fehlt');
    expect(typingValueText('menge', 0, 'm²')).toBe('0,00 m²');
  });

  it('the end line carries the values as details; the log stays append-only', () => {
    const values = [
      { positionKey: 'a', oz: '01.0010', before: 'fehlt', after: '12,00 m²', at: '2026-11-20T08:00:01.000Z' },
      { positionKey: 'b', oz: '01.0020', before: '3,00 m²', after: '4,00 m²', at: '2026-11-20T08:00:02.000Z' },
    ];
    expect(typingEndDetails('menge', 'Aufmaß', [])).toBeUndefined();
    const details = typingEndDetails('menge', 'Aufmaß', values);
    expect(details?.sections[0]?.title).toBe('Im Eingabemodus eingetragen (Grund / Quelle: Aufmaß)');
    expect(details?.sections[0]?.rows).toEqual([
      { kind: 'Menge', subject: '01.0010', before: 'fehlt', after: '12,00 m²' },
      { kind: 'Menge', subject: '01.0020', before: '3,00 m²', after: '4,00 m²' },
    ]);
    const start = appendLog([], 'edit', typingStartText('menge', 'alle', 'Aufmaß', 2), 'T1');
    const end = appendLog(start, 'edit', typingEndText('menge', 'Aufmaß', 2, 0), 'T2', details);
    expect(end.slice(1)).toEqual(start);
    expect(end[0]?.details).toEqual(details);
  });
});

describe('typing mode: each value through the single manual-value path', () => {
  it('keeps original, the one reason and its own moment per value', () => {
    const reason = 'Mengen aus dem Aufmaßprogramm';
    let p = generated();
    const a = setOverride(p, 'quantity', 12, reason, '2026-11-20T08:00:01.000Z', 1);
    p = a.position;
    const b = setOverride(p, 'quantity', 13, reason, '2026-11-20T08:00:05.000Z', 2);
    expect(b.position.overrides.quantity).toEqual({
      value: 13,
      original: 10,
      date: '2026-11-20T08:00:05.000Z',
      reason,
    });
    expect(a.change.ts).not.toBe(b.change.ts);

    const priced = setPrice(generated({ unitPrice: null }), 14.5, reason, '2026-11-20T08:00:09.000Z');
    expect('position' in priced && priced.position.manualPrice).toEqual({
      value: 14.5,
      original: null,
      date: '2026-11-20T08:00:09.000Z',
      reason,
    });
    // „Grund / Quelle“ may be empty (2026-11-22): the price is written, it keeps its original.
    expect(setPrice(generated(), 14.5, '', 'T')).toHaveProperty('position.manualPrice.original', 9.8);
  });
});
