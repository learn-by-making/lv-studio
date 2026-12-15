import type { Position } from '@lv-studio/lv-model';
import { describe, expect, it } from 'vitest';
import {
  excelLvSheet,
  lvRows,
  checkExecutionAs,
  checkContingencyWithoutTotal,
  checkAlternativeGroups,
  checkAddOnWithoutBase,
  textLv,
  textCheck,
} from './index.js';
import { pos } from './test-helpers.js';

/** The checks and exports of the Positionsarten as an AVA knows them. */

const choice = (oz: string, group: string, role?: 'grund' | 'alternativ'): Position =>
  pos(oz, `Unterdecke ${oz}`, 'Wahlweise Ausführung.', {
    kind: 'wahl',
    alternativeGroup: group,
    ...(role ? { alternativeRole: role } : {}),
  });

const from: Position = pos('01.0005', 'AB Trockenbauwände', 'Gilt für alle Wände.', {
  kind: 'ausfuehrungsbeschreibung',
  unit: '',
  source: { shortText: 'AB Trockenbauwände', longText: 'Gilt für alle Wände.', quantity: 0 },
});

describe('Wahlgruppen', () => {
  it('is quiet for one Grundposition with its alternatives', () => {
    expect(
      checkAlternativeGroups([choice('01.0010', 'A', 'grund'), choice('01.0020', 'A', 'alternativ')]),
    ).toEqual([]);
  });

  it('reports a group without Grundposition and one with two', () => {
    const none = checkAlternativeGroups([
      choice('01.0010', 'A', 'alternativ'),
      choice('01.0020', 'A', 'alternativ'),
    ]);
    expect(none.map((b) => b.text)).toEqual([
      'Wahlgruppe A: keine Grundposition, nur Alternativen',
    ]);
    const two = checkAlternativeGroups([choice('01.0010', 'B', 'grund'), choice('01.0020', 'B', 'grund')]);
    expect(two[0]?.text).toBe('Wahlgruppe B: 2 Grundpositionen (01.0010, 01.0020)');
    expect(two[0]?.severity).toBe('auffaellig');
    expect(two[0]?.evidence.length).toBeGreaterThan(0);
  });

  it('names a Wahlposition whose role nobody set as a hint, with its group', () => {
    const b = checkAlternativeGroups([choice('01.0010', 'C'), choice('01.0020', 'C', 'alternativ')]);
    expect(b.map((x) => [x.severity, x.text])).toEqual([
      ['hinweis', 'Wahlgruppe C: Rolle nicht gesetzt bei 01.0010'],
    ]);
  });
});

describe('Ausführung wie AB', () => {
  it('is quiet while the AB is there, and reports a reference to a deleted one', () => {
    const wall = pos('01.0010', 'Wand', 'Ständerwand.', { executionAs: from.key });
    expect(checkExecutionAs([from, wall])).toEqual([]);
    const gone = { ...from, flags: { isRemoved: true } };
    const b = checkExecutionAs([gone, wall]);
    expect(b).toHaveLength(1);
    expect(b[0]?.evidence[0]?.value).toBe('01.0005 (gelöscht)');
  });
});

describe('Zulage zu (key)', () => {
  it('takes the base set by key as the answer, and reports it once it is gone', () => {
    const base = pos('01.0010', 'Wand', 'Ständerwand.');
    const addOn = pos('01.0050', 'Zulage Feuchtraumplatte', 'Aufpreis.', {
      kind: 'zulage',
      addOnTo: base.key,
    });
    expect(checkAddOnWithoutBase([base, addOn])).toEqual([]);
    const b = checkAddOnWithoutBase([{ ...base, flags: { isRemoved: true } }, addOn]);
    expect(b[0]?.text).toBe('01.0050: Zulage zu einer Grundposition, die nicht mehr im LV steht');
  });
});

describe('Bedarf ohne GP', () => {
  it('explains that it is not in the sum, with the arithmetic amount', () => {
    const b = checkContingencyWithoutTotal([
      pos('02.0030', 'Revisionsöffnung', 'Bedarfsposition.', {
        kind: 'bedarf',
        withTotal: false,
        unitPrice: 85,
      }),
      pos('02.0040', 'Deckenschott', 'Bedarfsposition.', {
        kind: 'bedarf',
        withTotal: true,
        unitPrice: 85,
      }),
    ]);
    expect(b).toHaveLength(1);
    expect(b[0]?.severity).toBe('hinweis');
    expect(b[0]?.evidence[1]?.value).toBe('850,00 €');
  });

  it('runs with the other text checks, and can be switched off like them', () => {
    const lv = [pos('02.0030', 'Revisionsöffnung', 'Bedarf.', { kind: 'bedarf', withTotal: false })];
    expect(textCheck(lv).ran).toEqual(
      expect.arrayContaining(['wahlGruppeGrund', 'ausfuehrungWieOhneAb', 'bedarfOhneGp']),
    );
    const outOf = textCheck(lv, {
      regeln: {
        bedarfOhneGp: { label: 'x', value: null, unit: '', source: 'vorbelegt', confirmed: false },
      },
    });
    expect(outOf.notRun.map((n) => n.check)).toContain('bedarfOhneGp');
  });
});

describe('Excel / Word / Text: the kind column', () => {
  const lv = {
    name: 'Nordtor',
    titles: [{ key: '01', name: 'Wände' }],
    positions: [
      from,
      pos('01.0010', 'Wand', 'Ständerwand.', { executionAs: from.key, unitPrice: 40 }),
      pos('01.0020', 'Revision', 'Bedarf.', { kind: 'bedarf', withTotal: false, unitPrice: 85 }),
      choice('01.0030', 'A', 'alternativ'),
      pos('01.0001', 'Text', 'Im laufenden Betrieb.', {
        kind: 'text',
        unit: '',
        source: { shortText: 'Text', longText: 'Im laufenden Betrieb.', quantity: 0 },
      }),
    ],
  };

  it('gives an AB „—" instead of a quantity and carries the references and GP notes', () => {
    const z = lvRows(lv).filter((x) => x.art === 'position');
    const fromRow = z.find((x) => x.oz === '01.0005');
    expect(fromRow).toMatchObject({ menge: null, mitMengeUndPreis: false, ep: null, einheit: '' });
    expect(z.find((x) => x.oz === '01.0010')?.verweis).toBe('Ausführung wie AB 01.0005');
    expect(z.find((x) => x.oz === '01.0020')?.gpVermerk).toBe('ohne GP');
    expect(z.find((x) => x.oz === '01.0030')?.gpVermerk).toBe('nicht in der Summe');
    expect(z.find((x) => x.oz === '01.0001')).toMatchObject({ positionsart: 'Text', mitMengeUndPreis: false });
  });

  it('writes „—" in the Excel quantity, „ohne GP" in the GP, and the reference column', () => {
    const { blatt: sheet, hinweise: hints } = excelLvSheet(lv, { preise: 'mit' });
    const header = sheet.zeilen.find((r) => r[0] === 'OZ') as unknown[];
    const line = (oz: string) => sheet.zeilen.find((r) => r[0] === oz) as unknown[];
    expect(header).toContain('Verweis');
    expect(line('01.0005')[header.indexOf('Menge')]).toBe('—');
    expect(line('01.0020')[header.indexOf('GP')]).toBe('ohne GP');
    expect(line('01.0010')[header.indexOf('Verweis')]).toBe('Ausführung wie AB 01.0005');
    // The AB and the text are neither „ohne Menge" nor „ohne Preis".
    expect(hints.join(' ')).not.toMatch(/ohne Menge/);
  });

  it('prints a text with its OZ and the word „Text“, and an AB without a quantity line in the text export', () => {
    const t = textLv(lv, { preise: 'mit' });
    expect(t).toContain('\r\n01.0001  Text  (Text)');
    const lines = t.split('\r\n');
    const i = lines.findIndex((z) => z.startsWith('01.0005'));
    expect(i).toBeGreaterThan(0);
    expect(lines.slice(i + 1, i + 3).some((z) => z.includes('Menge'))).toBe(false);
    expect(t).toContain('GP ohne GP');
  });
});
