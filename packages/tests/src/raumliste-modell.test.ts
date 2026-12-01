import {
  generate,
  parseRooms,
  defaultPrices,
  defaultRules,
  defaultTemplates,
} from '@lv-studio/flaechen';
import { detect, readCsv, toTable } from '@lv-studio/import';
import { describe, expect, it } from 'vitest';

/**
 * A room list written from a building model (bauablauf-4d, `IfcSpace` + `LVS_Raum`): the layout
 * of `beispiele/Raumliste_*.csv`, with the openings column present and empty, and the
 * construction section in „Bemerkung". A fictional excerpt of its Praxishaus demo.
 */
const AUS_DEM_MODELL = `﻿Raum-Nr.;Raumbezeichnung;Geschoss;Fläche [m²];Umfang [m];LH;Belag Boden;Wand;Decke;Sockel;Öffnungen [m²];Nutzungsart;Bemerkung
0.01;Empfang;EG;18,90;17,95;3,00;Linoleum;Anstrich;Anstrich;Linoleum;;Praxis;BA1
0.02;Wartezimmer;EG;18,62;17,85;3,00;Linoleum;Anstrich;Anstrich;Linoleum;;Praxis;BA1
1.01;Behandlung 1;OG;14,40;15,30;2,75;Linoleum;Anstrich;Anstrich;Linoleum;;Praxis;BA2
`;

function lesen(csv: string) {
  const r = readCsv(new TextEncoder().encode(csv));
  const d = detect(r.rows);
  return { d, parsed: parseRooms(toTable(r.rows, d.headerRow), d.mapping) };
}

describe('room list from a building model (bauablauf-4d)', () => {
  it('maps every column of the layout without help', () => {
    const { d } = lesen(AUS_DEM_MODELL);
    const felder = Object.fromEntries(d.mapping.map((m) => [m.column, m.field]));
    expect(felder).toMatchObject({
      'Raum-Nr.': 'number',
      'Fläche [m²]': 'floorArea',
      'Umfang [m]': 'perimeter',
      LH: 'height',
      'Öffnungen [m²]': 'openings',
      Nutzungsart: '',
      Bemerkung: '',
    });
  });

  it('reads an empty openings column as nothing listed — no opening invented, and says so once', () => {
    const { parsed } = lesen(AUS_DEM_MODELL);
    expect(parsed.rooms).toHaveLength(3);
    expect(parsed.rooms.every((r) => r.openings.length === 0 && r.openingsRaw === '')).toBe(true);
    const zeilen = parsed.warnings.filter((w) => w.kind === 'openings');
    expect(zeilen.map((w) => w.text)).toEqual([
      'Spalte „Öffnungen [m²]“ ist in keinem der 3 Räume gefüllt',
    ]);
  });

  it('keeps the section from „Bemerkung" as the room note, unread', () => {
    const { parsed } = lesen(AUS_DEM_MODELL);
    expect(parsed.rooms.map((r) => [r.usage, r.note])).toEqual([
      ['Praxis', 'BA1'],
      ['Praxis', 'BA1'],
      ['Praxis', 'BA2'],
    ]);
  });

  it('says nothing about openings when at least one room lists some', () => {
    const { parsed } = lesen(
      AUS_DEM_MODELL.replace('Linoleum;;Praxis;BA2', 'Linoleum;T 2,15;Praxis;BA2'),
    );
    expect(parsed.warnings.filter((w) => w.kind === 'openings')).toEqual([]);
    expect(parsed.rooms[2]?.openings).toEqual([{ kind: 'door', area: 2.15 }]);
  });

  it('generates positions from it with a breakdown per room', () => {
    const { parsed } = lesen(AUS_DEM_MODELL);
    const g = generate({
      rooms: parsed.rooms,
      rules: defaultRules(),
      prices: defaultPrices(),
      templates: defaultTemplates(),
    });
    expect(g.proposals.length).toBeGreaterThan(0);
    expect(g.proposals.every((p) => p.contributions.length > 0)).toBe(true);
    // „Bemerkung" is not read as a section: no row claims one.
    expect(g.proposals.flatMap((p) => p.contributions).some((c) => c.section)).toBe(false);
  });

  it('reads an own column „Bauabschnitt" into the room and every breakdown row (gbn/13)', () => {
    const mitBa = AUS_DEM_MODELL.replace(';Bemerkung', ';Bauabschnitt;Bemerkung').replace(
      /;BA(\d)\n/g,
      ';BA$1;\n',
    );
    const { d, parsed } = lesen(mitBa);
    expect(d.mapping.find((m) => m.column === 'Bauabschnitt')?.field).toBe('bauabschnitt');
    expect(parsed.rooms.map((r) => r.section)).toEqual(['BA1', 'BA1', 'BA2']);
    const g = generate({
      rooms: parsed.rooms,
      rules: defaultRules(),
      prices: defaultPrices(),
      templates: defaultTemplates(),
    });
    const zeilen = g.proposals.flatMap((p) => p.contributions);
    expect(zeilen.length).toBeGreaterThan(0);
    expect(zeilen.find((c) => c.roomId === '1.01')?.section).toBe('BA2');
  });
});
