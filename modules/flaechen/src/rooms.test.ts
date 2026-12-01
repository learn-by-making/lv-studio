import { describe, expect, it } from 'vitest';
import { DEMO_MAPPING, demoTableV1 } from './demo.js';
import { headingUnit, isTotalRow, parseOpenings, parseRooms, readOpenings } from './rooms.js';

describe('parseOpenings', () => {
  it('reads doors and windows with counts', () => {
    expect(parseOpenings('T 2,15; F 3,41 ×2')).toEqual([
      { kind: 'door', area: 2.15 },
      { kind: 'window', area: 3.41 },
      { kind: 'window', area: 3.41 },
    ]);
  });

  it('accepts a plain x as the multiplier', () => {
    expect(parseOpenings('T 2,15 x3')).toHaveLength(3);
  });

  it('is empty for an empty cell', () => {
    expect(parseOpenings('')).toEqual([]);
    expect(parseOpenings(undefined)).toEqual([]);
  });

  it('ignores entries it cannot read rather than inventing an area', () => {
    expect(parseOpenings('Tür groß; F 1,51')).toEqual([{ kind: 'window', area: 1.51 }]);
  });
});

describe('parseRooms', () => {
  const { rooms, warnings } = parseRooms(demoTableV1, DEMO_MAPPING);

  it('reads every row of the demo list', () => {
    expect(rooms).toHaveLength(demoTableV1.rows.length);
  });

  it('keeps both rows of a duplicated room number and warns', () => {
    // The demo list has 2.07 twice (Archiv and Lager) on purpose.
    const duplicates = rooms.filter((r) => r.number === '2.07');
    expect(duplicates.map((r) => r.id)).toEqual(['2.07', '2.07-2']);
    expect(warnings.filter((w) => w.kind === 'duplicate')).toHaveLength(1);
  });

  it('warns per room about a missing clear height', () => {
    const stairwell = rooms.find((r) => r.id === '0.T1');
    expect(stairwell?.height).toBeNull();
    const heightWarnings = warnings.filter((w) => w.kind === 'height');
    expect(heightWarnings).toHaveLength(1);
    expect(heightWarnings[0]?.text).toContain('0.T1');
  });

  it('keeps unmapped columns as extra information', () => {
    const office = rooms.find((r) => r.id === '0.03');
    expect(office?.usage).toBe('Büro');
    const stairwell = rooms.find((r) => r.id === '0.T1');
    expect(stairwell?.note).toBe('LH über alle Geschosse, siehe Schnitt');
  });

  it('parses the finishes into their four slots', () => {
    const wc = rooms.find((r) => r.id === '0.07');
    expect(wc).toMatchObject({
      finishFloor: 'Fliesen',
      finishWall: 'Wandfliesen',
      finishCeiling: 'Putz',
      finishSkirting: '—',
    });
  });

  it('warns when the height field is not mapped at all', () => {
    const withoutHeight = DEMO_MAPPING.map((m) => (m.field === 'height' ? { ...m, field: '' } : m));
    const result = parseRooms(demoTableV1, withoutHeight);
    expect(result.warnings.some((w) => w.text.includes('Lichte Höhe“ ist keiner Spalte'))).toBe(
      true,
    );
  });
});

describe('readOpenings — what was not read is named', () => {
  it('names an entry it cannot read, and makes nothing of it', () => {
    expect(readOpenings('Tür groß; F 1,51')).toEqual({
      openings: [{ kind: 'window', area: 1.51 }],
      unread: ['Tür groß'],
      withUnit: [],
    });
  });

  it('reads the format’s own m² behind the area, and says it did', () => {
    const read = readOpenings('T 1,78; F 2,16 m² ×2');
    expect(read.openings).toHaveLength(3);
    expect(read.withUnit).toEqual(['F 2,16 m² ×2']);
    // Any other unit is not the format's: not read.
    expect(readOpenings('F 2,16 m').unread).toEqual(['F 2,16 m']);
  });

  it('takes a dash as „none"', () => {
    expect(readOpenings('—')).toEqual({ openings: [], unread: [], withUnit: [] });
  });
});

describe('parseRooms — reported, not silent', () => {
  const header = ['Nr', 'Name', 'Fläche', 'Umfang', 'LH', 'Öffnungen'];
  const mapping = [
    { column: 'Nr', field: 'number', confidence: 'manual' as const },
    { column: 'Name', field: 'name', confidence: 'manual' as const },
    { column: 'Fläche', field: 'floorArea', confidence: 'manual' as const },
    { column: 'Umfang', field: 'perimeter', confidence: 'manual' as const },
    { column: 'LH', field: 'height', confidence: 'manual' as const },
    { column: 'Öffnungen', field: 'openings', confidence: 'manual' as const },
  ];
  const table = {
    header,
    rows: [
      ['1.01', 'Büro', '20,00', '18,00', '0,00', 'T 2,15; Tür?'],
      ['1.02', 'Lager', '1.250', '18,00', '2,50', ''],
      ['Summe', '', '1.270,00', '', '', ''],
    ],
    lines: [8, 9, 11],
  };
  const { rooms, warnings } = parseRooms(table, mapping);
  const texts = warnings.map((warning) => warning.text);

  it('makes a clear height of 0 missing, with what was written', () => {
    expect(rooms[0]?.height).toBeNull();
    expect(texts).toContain('Lichte Höhe fehlt: 1.01 Büro (Zeile 8, eingetragen „0,00“)');
  });

  it('reports an openings entry it cannot read', () => {
    expect(rooms[0]?.openings).toHaveLength(1);
    expect(texts).toContain('Öffnungsangabe nicht lesbar: 1.01 Büro „Tür?“ (Zeile 8)');
  });

  it('reports a number whose dot could be either separator', () => {
    expect(rooms[1]?.floorArea).toBe(1250);
    expect(texts).toContain('Zahl mehrdeutig: 1.02 Bodenfläche „1.250“ als 1250 gelesen (Zeile 9)');
  });

  it('leaves a total row out, by its file line', () => {
    expect(rooms.map((room) => room.id)).toEqual(['1.01', '1.02']);
    expect(texts).toContain(
      'Summenzeile nicht als Raum übernommen: „Summe“ (Zeile 11, Bodenfläche 1.270,00)',
    );
  });

  it('counts from a header in line 1 when the table has no lines', () => {
    const plain = parseRooms({ header, rows: table.rows }, mapping);
    expect(plain.warnings[0]?.text).toContain('(Zeile 2,');
  });

  it('warns when the floor area is not mapped at all', () => {
    const without = mapping.map((m) => (m.field === 'floorArea' ? { ...m, field: '' } : m));
    expect(parseRooms(table, without).warnings.map((w) => w.text)).toContain(
      'Feld „Bodenfläche“ ist keiner Spalte zugeordnet',
    );
  });

  it('knows a total by its number, not by a room that merely starts alike', () => {
    expect(isTotalRow('Summe NRF', '')).toBe(true);
    expect(isTotalRow('Gesamt', '')).toBe(true);
    expect(isTotalRow('Gesamtfläche', '')).toBe(true);
    expect(isTotalRow('', 'Gesamtschule')).toBe(false);
    expect(isTotalRow('', 'Zwischensumme EG')).toBe(true);
    expect(isTotalRow('Σ', '')).toBe(true);
    expect(isTotalRow('0.12', 'Gesamtschule Aula')).toBe(false);
    expect(isTotalRow('Summer1', '')).toBe(false);
  });
});

describe('the unit of a measured column comes from its heading', () => {
  it('reads the unit at the end of the heading', () => {
    expect(headingUnit('NGF [m²]')).toBe('m²');
    expect(headingUnit('Fläche qm')).toBe('m²');
    expect(headingUnit('Umfang (m)')).toBe('m');
    expect(headingUnit('Umfang [mm]')).toBe('mm');
    expect(headingUnit('Raumbezeichnung')).toBeNull();
  });

  it('does not read a column headed in another unit, and says so', () => {
    const table = {
      header: ['Nr', 'Fläche [m²]', 'Umfang [mm]', 'Höhe [m]'],
      rows: [['1.01', '20,00', '18000', '2,75']],
    };
    const mapping = [
      { column: 'Nr', field: 'number', confidence: 'manual' as const },
      { column: 'Fläche [m²]', field: 'floorArea', confidence: 'manual' as const },
      { column: 'Umfang [mm]', field: 'perimeter', confidence: 'manual' as const },
      { column: 'Höhe [m]', field: 'height', confidence: 'manual' as const },
    ];
    const parsed = parseRooms(table, mapping);
    expect(parsed.rooms[0]?.perimeter).toBeNull();
    expect(parsed.rooms[0]?.floorArea).toBe(20);
    expect(parsed.warnings.map((w) => w.text)).toContain(
      'Spalte „Umfang [mm]“ nennt die Einheit mm, erwartet m — Umfang nicht gelesen',
    );
  });
});
