import { describe, expect, it } from 'vitest';
import { POSITIONS_FILE_FORMAT, readPositionsFile, positionsFileSchema } from './index.js';

/** A fictional file as bauablauf-4d would write it: lot 6, one duct with two components. */
function file(positions: unknown[], extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    format: POSITIONS_FILE_FORMAT,
    werkzeug: { name: 'bauablauf-4d', version: '0.3' },
    titel: [{ key: '01', name: 'Luftverteilung' }],
    positionen: positions,
    ...extra,
  });
}

const row = (elementId: string, quantity: number, ba: string) => ({
  subjectKind: 'bauteil',
  roomId: elementId,
  roomName: 'Luftkanal 800 x 400',
  storey: '1.OG',
  floorArea: null,
  perimeter: null,
  height: null,
  effectiveHeight: null,
  base: quantity,
  deduction: 0,
  quantity: quantity,
  elementId,
  bauabschnitt: ba,
  merkmale: { System: 'Zuluft' },
});

const channel = {
  key: 'kanal-800x400',
  titleKey: '01',
  titleName: 'Luftverteilung',
  positionNumber: '0010',
  lot: '6',
  unit: 'm',
  shortText: 'Luftkanal 800 x 400 mm',
  quantity: 20.5,
  unitPrice: null,
  contributions: [
    row('2O2Fr$t4X7Zf8NOew3FLOH', 12.25, 'BA1'),
    row('3vB2YO$MX4xv5uCqZZG05x', 8.25, 'BA2'),
  ],
  formula: 'Länge aus Qto_DuctSegmentBaseQuantities',
};

describe('lvstudio-positionen/1', () => {
  it('reads positions with their component rows, lot and section, keys under extern:<modul>:', () => {
    const r = readPositionsFile(file([channel]));
    if (!r.ok) throw new Error(r.grund);
    expect(r.modul).toBe('bauablauf-4d');
    const p = r.ergebnis.proposals[0];
    expect(p).toMatchObject({ key: 'extern:bauablauf-4d:kanal-800x400', lot: '6', quantity: 20.5 });
    expect(p?.contributions.map((c) => [c.elementId, c.section])).toEqual([
      ['2O2Fr$t4X7Zf8NOew3FLOH', 'BA1'],
      ['3vB2YO$MX4xv5uCqZZG05x', 'BA2'],
    ]);
    expect(p?.contributions[0]?.properties).toEqual({ System: 'Zuluft' });
    expect(r.ergebnis.titles).toEqual([{ key: '01', name: 'Luftverteilung' }]);
    expect(r.ergebnis.warnings).toEqual([]);
  });

  it('a missing quantity is „Menge fehlt", never 0 that reads as one', () => {
    const r = readPositionsFile(file([{ ...channel, quantity: null, contributions: [] }]));
    if (!r.ok) throw new Error(r.grund);
    const p = r.ergebnis.proposals[0];
    expect(p?.mengeFehlt).toBe(true);
    expect(p?.skipped.join(' ')).toMatch(/Menge fehlt in der Datei von bauablauf-4d/);
  });

  it('leaves out a broken position with its number and reason, and keeps the others', () => {
    const r = readPositionsFile(
      file([
        channel,
        { ...channel, key: 'kaputt', positionNumber: '0a20' },
        { ...channel, key: 'ohne', quantity: 'viel' },
      ]),
    );
    if (!r.ok) throw new Error(r.grund);
    expect(r.ergebnis.proposals).toHaveLength(1);
    expect(r.verworfen.map((v) => [v.nr, v.key])).toEqual([
      [2, 'kaputt'],
      [3, 'ohne'],
    ]);
    expect(r.ergebnis.warnings.map((w) => w.kind)).toContain('extern-verworfen');
  });

  it('reports a sum of rows that differs from the quantity, and does not correct it', () => {
    const r = readPositionsFile(file([{ ...channel, quantity: 25 }]));
    if (!r.ok) throw new Error(r.grund);
    expect(r.ergebnis.proposals[0]?.quantity).toBe(25);
    expect(r.ergebnis.warnings[0]?.text).toMatch(/Menge 25, Summe der Mengenzeilen 20,5/);
  });

  it('counts positions without rows: taken in, but not traceable', () => {
    const r = readPositionsFile(file([{ ...channel, contributions: [] }]));
    if (!r.ok) throw new Error(r.grund);
    expect(r.ohneMengenzeilen).toEqual(['kanal-800x400']);
  });

  it('refuses a duplicate key and a file of another format, with the reason', () => {
    const duplicate = readPositionsFile(file([channel, channel]));
    expect(duplicate.ok && duplicate.verworfen[0]?.grund).toBe('Schlüssel kommt doppelt vor.');
    const foreign = readPositionsFile(JSON.stringify({ format: 'lvstudio-vorschlaege/1' }));
    expect(foreign).toEqual({
      ok: false,
      grund:
        'Format „lvstudio-vorschlaege/1“ ist keine Positionsdatei (erwartet lvstudio-positionen/1).',
    });
    expect(readPositionsFile('{').ok).toBe(false);
  });

  it('cannot take over a built-in module’s position', () => {
    const r = readPositionsFile(file([{ ...channel, key: 'flaechen:carpet' }]));
    expect(r.ok && r.ergebnis.proposals[0]?.key).toBe('extern:bauablauf-4d:flaechen:carpet');
  });

  it('publishes a JSON Schema', () => {
    const s = positionsFileSchema() as { $id: string; properties: Record<string, unknown> };
    expect(s.$id).toBe('lvstudio-positionen/1');
    expect(Object.keys(s.properties)).toEqual(
      expect.arrayContaining(['format', 'werkzeug', 'positionen']),
    );
  });
});
