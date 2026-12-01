import { describe, expect, it } from 'vitest';
import { paintOpenings } from './calc.js';
import { DEMO_MAPPING, demoTableV1 } from './demo.js';
import { DEMO_DOOR_MAPPING, demoDoorTable } from './demo-doors.js';
import { parseDoors } from './doors.js';
import { generate } from './generate.js';
import { parseRooms } from './rooms.js';
import { defaultRules } from './rules.js';
import { defaultPrices, defaultTemplates } from './templates.js';
import { defaultUnits } from './units.js';

/**
 * Item 3 of the night run (03.11.2026): the painter's wall deduction takes the door list's doors
 * where the list covers the room — measured beats flat, as for the skirting — and the formula
 * says which path each room took.
 */
const { rooms } = parseRooms(demoTableV1, DEMO_MAPPING);
const doors = parseDoors(demoDoorTable, DEMO_DOOR_MAPPING).openings;
const testRoom = rooms.find((r) => doors.some((d) => d.rooms.includes(r.id)));
if (!testRoom) throw new Error('kein Raum mit Tür in der Demo');

const makeDoor = (id: string, width: number | null, height: number | null, toRoom = testRoom.id) => ({
  id,
  kind: 'door' as const,
  width,
  height,
  area: width != null && height != null ? width * height : null,
  rooms: [toRoom, 'X.99'],
  source: 'tuerliste' as const,
  type: '',
});

describe('Maler: Wandabzug aus der Türliste', () => {
  it('ohne Türliste für den Raum bleibt es beim Raumbuch', () => {
    const r = paintOpenings(testRoom, 2.5, []);
    expect(r.path).toBe('raumbuch');
  });

  it('mit Türliste: eine große Tür (2,40 × 2,50) wird abgezogen, die Raumbuch-„T“ zählen nicht mehr, Fenster schon', () => {
    const windowArea = testRoom.openings.filter((o) => o.kind === 'window' && (o.area ?? 0) > 2.5).reduce((s, o) => s + (o.area ?? 0), 0);
    const r = paintOpenings(testRoom, 2.5, [makeDoor('T1', 2.4, 2.5)]);
    expect(r.path).toBe('tuerliste');
    expect(r.deduction).toBeCloseTo(6 + windowArea, 6);
  });

  it('eine Tür ohne Maß wird nicht abgezogen, sondern gezählt; ohne Schwelle wird nichts abgezogen', () => {
    expect(paintOpenings(testRoom, 2.5, [makeDoor('T2', null, 2.1)])).toMatchObject({ path: 'tuerliste', withoutDimension: 1 });
    expect(paintOpenings(testRoom, null, [makeDoor('T1', 2.4, 2.5)]).deduction).toBe(0);
  });

  it('der Rechenweg nennt, welche Räume die Türliste nahmen', () => {
    const r = generate({ rooms, rules: defaultRules(), prices: defaultPrices(), templates: defaultTemplates(), units: defaultUnits(), openings: doors });
    const paintProposal = r.proposals.find((p) => p.key === 'flaechen:paintWall');
    expect(paintProposal?.formula).toMatch(/Türen: lichte Breite × lichte Höhe aus der Türliste in \d+ R/);
  });
});

describe('Türliste: Wandstärke und Zarge (gbn/15), Leibungsregel leer', () => {
  it('liest Wandstärke mit der Einheit aus dem Spaltenkopf und die Zarge als Text; ohne Spalte bleibt das Feld weg', () => {
    const table = {
      header: ['Tür-Nr.', 'von Raum', 'Breite [m]', 'Höhe [m]', 'Wandstärke [cm]', 'Zarge'],
      rows: [
        ['T1', '0.01', '1,01', '2,135', '24', 'Umfassungszarge'],
        ['T2', '0.02', '0,885', '2,01', '', ''],
      ],
    };
    const mapping = [
      { field: 'id', column: 'Tür-Nr.' },
      { field: 'roomFrom', column: 'von Raum' },
      { field: 'width', column: 'Breite [m]' },
      { field: 'height', column: 'Höhe [m]' },
      { field: 'wallThickness', column: 'Wandstärke [cm]' },
      { field: 'frame', column: 'Zarge' },
    ].map((m) => ({ ...m, confidence: 'manual' as const }));
    const [a, b] = parseDoors(table as Parameters<typeof parseDoors>[0], mapping).openings;
    expect(a?.wallThickness).toBeCloseTo(0.24, 9);
    expect(a?.frame).toBe('Umfassungszarge');
    expect(b?.wallThickness).toBeNull();
    expect(b?.frame).toBeUndefined();
    expect(doors[0]?.wallThickness).toBeUndefined();
  });

  it('die Leibungsregel ist in den Default-Einstellungen leer und der Rechenweg sagt „nicht hinzugerechnet“', () => {
    expect(defaultRules().paintRevealMinDepth).toMatchObject({ value: null, source: 'vorbelegt', confirmed: false });
    const r = generate({ rooms, rules: defaultRules(), prices: defaultPrices(), templates: defaultTemplates(), units: defaultUnits(), openings: doors });
    expect(r.proposals.find((p) => p.key === 'flaechen:paintWall')?.formula).toContain('Leibungen nicht hinzugerechnet (Regel nicht gesetzt)');
  });
});
