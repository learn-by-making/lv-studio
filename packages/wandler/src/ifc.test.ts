import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEMO_IFC } from '@lv-studio/bim';
import { describe, expect, it } from 'vitest';
import * as wandler from './index.js';
import { ifcToTable, ROOM_COLUMNS, CONVERTERS } from './index.js';

const SAMPLES = join(import.meta.dirname, '..', '..', '..', 'beispiele');
const sonnenhof = readFileSync(join(SAMPLES, 'Modell_Sonnenhof_Ausschnitt.ifc'), 'utf8');

function ok<T>(result: { ok: true; ergebnis: T } | { ok: false; fehler: string }): T {
  if (!result.ok) throw new Error(result.fehler);
  return result.ergebnis;
}

describe('ifcZuTabelle — spaces', () => {
  const result = ifcToTable(sonnenhof, 'Modell_Sonnenhof_Ausschnitt.ifc');
  const { raeume: rooms, schema } = ok(result);

  it('lists every space with the set each value came from', () => {
    expect(schema).toBe('IFC4');
    expect(rooms.spalten).toEqual(ROOM_COLUMNS);
    expect(rooms.zeilen).toHaveLength(5);
    expect(rooms.zeilen[0]).toMatchObject({
      nummer: '0.21',
      name: 'Gruppenraum',
      geschoss: 'EG',
      flaeche: 46.8,
      flaeche_herkunft: 'Qto_SpaceBaseQuantities.NetFloorArea',
      hoehe_herkunft: 'Qto_SpaceBaseQuantities.FinishCeilingHeight',
    });
  });

  it('marks values from the outline as such, not as base quantities', () => {
    const ruheraum = rooms.zeilen.find((row) => row.nummer === '0.23');
    expect(ruheraum?.flaeche_herkunft).toBe('Geometrie.Fläche');
    expect(result.bericht.some((m) => m.text.includes('ohne Basismengen'))).toBe(true);
  });

  it('names the space properties it did not take, and takes them on request', () => {
    expect(
      result.bericht.some(
        (m) =>
          m.art === 'verworfen' && m.text.includes('Pset_SpaceCoveringRequirements.FloorCovering'),
      ),
    ).toBe(true);
    const withPart = ok(
      ifcToTable(sonnenhof, 'S.ifc', {
        raumFelder: ['Pset_SpaceCoveringRequirements.FloorCovering', 'Pset_Nichtda.X'],
      }),
    );
    expect(withPart.raeume.spalten.at(-1)?.key).toBe('pset:Pset_Nichtda.X');
    expect(withPart.raeume.zeilen.every((row) => row['pset:Pset_Nichtda.X'] === null)).toBe(true);
    expect(
      withPart.raeume.zeilen[0]?.['pset:Pset_SpaceCoveringRequirements.FloorCovering'],
    ).not.toBeNull();
  });

  it('leaves a missing quantity empty and counts it', () => {
    const demo = ifcToTable(DEMO_IFC, 'demo.ifc');
    const { raeume: demoRooms } = ok(demo);
    const without = demoRooms.zeilen.filter((row) => row.flaeche === null);
    expect(without).toHaveLength(1);
    expect(without[0]?.flaeche_herkunft).toBeNull();
    expect(
      demo.bericht.some((m) => m.text === '1 von 4 Räumen ohne Fläche; die Zellen bleiben leer.'),
    ).toBe(true);
  });
});

describe('ifcZuTabelle — elements', () => {
  it('lists every element class with the fields all elements carry', () => {
    const result = ifcToTable(DEMO_IFC, 'demo.ifc');
    const { elemente: elements } = ok(result);
    expect(elements.map((t) => t.name)).toEqual(['IfcDoor', 'IfcWindow']);
    const doors = elements[0]!;
    expect(doors.spalten.slice(0, 4).map((s) => s.label)).toEqual([
      'GlobalId',
      'Klasse',
      'Name',
      'Geschoss',
    ]);
    expect(doors.spalten.some((s) => s.key === 'pset:Pset_DoorCommon.FireRating')).toBe(true);
    expect(doors.zeilen.every((row) => row.klasse === 'IfcDoor')).toBe(true);
    expect(typeof doors.zeilen[0]?.['attr:OverallWidth']).toBe('number');
    // A field only some doors carry is offered, not ticked — and said so.
    expect(
      result.bericht.some(
        (m) => m.art === 'verworfen' && m.text.includes('Pset_DoorCommon.OperationType (1/2)'),
      ),
    ).toBe(true);
  });

  it('takes chosen fields; a field the model lacks gives an empty column with a note', () => {
    const result = ifcToTable(DEMO_IFC, 'demo.ifc', {
      klassen: ['IfcDoor', 'IFCWALL'],
      felder: { IFCDOOR: ['pset:Pset_DoorCommon.OperationType', 'pset:Pset_Erfunden.X'] },
    });
    const { elemente: elements } = ok(result);
    expect(elements).toHaveLength(1);
    const doors = elements[0]!;
    expect(doors.spalten.map((s) => s.key)).toEqual([
      'attr:GlobalId',
      'klasse',
      'attr:Name',
      'ctx:geschoss',
      'pset:Pset_DoorCommon.OperationType',
      'pset:Pset_Erfunden.X',
    ]);
    const values = doors.zeilen.map((row) => row['pset:Pset_DoorCommon.OperationType']);
    expect(values).toContain(null);
    expect(doors.zeilen.every((row) => row['pset:Pset_Erfunden.X'] === null)).toBe(true);
    const texts = result.bericht.map((m) => m.text);
    expect(texts).toContain('IfcWall kommt im Modell nicht vor.');
    expect(texts.some((t) => t.includes('Pset_Erfunden.X'))).toBe(true);
  });

  it('says why a model with malformed GlobalIds yields no element list', () => {
    const result = ifcToTable(sonnenhof, 'S.ifc');
    expect(ok(result).elemente).toEqual([]);
    expect(
      result.bericht.some(
        (m) => m.text.includes('ungültiger GlobalId') && m.text.includes('IfcDoor (5)'),
      ),
    ).toBe(true);
    const explicit = ok(ifcToTable(sonnenhof, 'S.ifc', { klassen: ['IfcDoor'] }));
    expect(explicit.elemente[0]?.zeilen).toHaveLength(5);
  });

  it('refuses what is not IFC', () => {
    expect(ifcToTable('kein ifc', 'x.ifc').ok).toBe(false);
  });
});

describe('WANDLER catalogue', () => {
  it('has unique ids and points at exported functions', () => {
    expect(new Set(CONVERTERS.map((w) => w.id)).size).toBe(CONVERTERS.length);
    const exports = wandler as unknown as Record<string, unknown>;
    // Entries of the hub (0042) are checked against its own entry point in drehscheibe/.
    for (const entry of CONVERTERS.filter((w) => w.modul === undefined)) {
      expect(typeof exports[entry.funktion], entry.funktion).toBe('function');
      expect(entry.beschreibung).not.toMatch(/\b(du|Sie|dein|Ihr)\b/);
    }
  });
});
