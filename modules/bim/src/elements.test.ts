import { describe, expect, it } from 'vitest';
import { DEMO_IFC } from './demo-model.js';
import {
  defaultFields,
  elementCsv,
  elementFields,
  elementTable,
  elementTypes,
  headingsFor,
  typeLabel,
} from './elements.js';
import { parseSpf } from './spf.js';

const model = parseSpf(DEMO_IFC);

describe('elementTypes', () => {
  it('lists the things in the building, most common first', () => {
    expect(elementTypes(model).map((entry) => `${entry.label} (${entry.count})`)).toEqual([
      'IfcSpace (4)',
      'IfcDoor (2)',
      'IfcWindow (2)',
      'IfcBuilding (1)',
      'IfcBuildingStorey (1)',
      'IfcDoorType (1)',
      'IfcProject (1)',
    ]);
  });

  it('leaves out everything that is not a thing in the building', () => {
    const listed = new Set(elementTypes(model).map((entry) => entry.type));
    // All present in the file, none of them something anyone would take off.
    expect(listed.has('IFCRELSPACEBOUNDARY')).toBe(false);
    expect(listed.has('IFCPROPERTYSINGLEVALUE')).toBe(false);
    expect(listed.has('IFCQUANTITYAREA')).toBe(false);
    expect(listed.has('IFCSIUNIT')).toBe(false);
  });

  it('spells the known types the way the specification does', () => {
    expect(typeLabel('IFCBUILDINGSTOREY')).toBe('IfcBuildingStorey');
    expect(typeLabel('IFCWALLSTANDARDCASE')).toBe('IfcWallStandardCase');
    // Unknown single-word types still read correctly.
    expect(typeLabel('IFCTENDON')).toBe('IfcTendon');
  });
});

describe('elementFields', () => {
  const fields = elementFields(model, 'IFCDOOR');
  const byKey = (key: string) => fields.find((entry) => entry.key === key);

  it('offers only what the model actually carries', () => {
    // No `Description` anywhere on the doors, so it is not on the list at all.
    expect(byKey('attr:Description')).toBeUndefined();
    expect(byKey('attr:Name')?.present).toBe(2);
  });

  it('says how complete each parameter is instead of hiding the gaps', () => {
    expect(byKey('pset:Pset_DoorCommon.FireRating')).toMatchObject({ present: 2, total: 2 });
    // Only T-02 carries it; T-01 does not, and the number says so.
    expect(byKey('pset:Pset_DoorCommon.OperationType')).toMatchObject({ present: 1, total: 2 });
  });

  it('reads the properties a door inherits from its type object', () => {
    // T-01 has no properties of its own — the fire rating sits on IfcDoorType,
    // which is how Revit and ArchiCAD write it.
    const table = elementTable(model, 'IFCDOOR', ['attr:Name', 'pset:Pset_DoorCommon.FireRating']);
    expect(table.table.rows).toEqual([
      ['T-01', 'T30-RS'],
      ['T-02', 'ohne'],
    ]);
  });

  it('converts a length attribute into metres like every other number', () => {
    // The model is in millimetres: 1100 mm is 1,10 m, not 1100.
    const table = elementTable(model, 'IFCDOOR', ['attr:OverallWidth']);
    expect(table.table.rows).toEqual([['1,10'], ['1,01']]);
  });

  it('writes a boolean property as a word, not as F', () => {
    const table = elementTable(model, 'IFCDOOR', ['pset:Pset_DoorCommon.IsExternal']);
    expect(table.table.rows).toEqual([['nein'], ['nein']]);
  });

  it('carries the rooms a door connects, from the space boundaries', () => {
    const table = elementTable(model, 'IFCDOOR', ['attr:Name', 'ctx:raeume', 'ctx:geschoss']);
    expect(table.table.header).toEqual(['Name', 'Räume', 'Geschoss']);
    expect(table.table.rows).toEqual([
      ['T-01', '0.01 / 0.02', 'EG'],
      ['T-02', '0.02 / 0.03', 'EG'],
    ]);
  });

  it('names attribute 7 by the type, because one index means two things', () => {
    // `Tag` on an IfcElement, `LongName` on a space. Reading the space's
    // LongName under the heading „Tag" is the kind of error nobody catches.
    expect(elementFields(model, 'IFCSPACE').some((entry) => entry.key === 'attr:Tag')).toBe(false);
    const spaces = elementTable(model, 'IFCSPACE', ['attr:Name', 'attr:LongName']);
    expect(spaces.table.rows[1]).toEqual(['0.02', 'Büro']);
  });
});

describe('the proposed columns', () => {
  const fields = elementFields(model, 'IFCDOOR');

  it('ticks what every element has, and leaves the gaps for the planner', () => {
    const picked = defaultFields(fields);
    expect(picked).toContain('pset:Pset_DoorCommon.FireRating');
    // Set on one door of two: offered, not ticked. A half-filled column in a
    // tender list is a decision, not a default.
    expect(picked).not.toContain('pset:Pset_DoorCommon.OperationType');
    // A GlobalId is for machines; it is read but not proposed.
    expect(picked).not.toContain('attr:GlobalId');
  });
});

describe('headings', () => {
  it('shortens a property name while it stays unambiguous', () => {
    expect(headingsFor(['pset:Pset_DoorCommon.FireRating'])).toEqual(['FireRating']);
  });

  it('keeps the full name when two sets define the same parameter', () => {
    // Shortening both to „FireRating" would merge two different parameters
    // into one column heading, and nobody would see it happen.
    expect(
      headingsFor(['pset:Pset_DoorCommon.FireRating', 'pset:Pset_WallCommon.FireRating']),
    ).toEqual(['Pset_DoorCommon.FireRating', 'Pset_WallCommon.FireRating']);
  });
});

describe('the table that leaves the module', () => {
  it('is a plain SourceTable, the same shape a spreadsheet produces', () => {
    const built = elementTable(model, 'IFCDOOR', defaultFields(elementFields(model, 'IFCDOOR')), {
      fileName: 'Beispiel.ifc',
    });
    expect(built.count).toBe(2);
    expect(built.table.rows).toHaveLength(2);
    expect(built.table.rows.every((row) => row.length === built.table.header.length)).toBe(true);
    // Material is on both doors, so it is proposed along with the rest.
    expect(built.note).toBe('2 × IfcDoor aus Beispiel.ifc · 10 Spalten');
    // Nothing was filtered, and the note says that plainly rather than
    // implying a selection nobody made.
    expect(built.selection.sentence).toBe('ohne Auswahl');
    expect(built.selection.excluded).toBe(0);
  });

  it('writes a semicolon CSV and quotes what needs quoting', () => {
    const csv = elementCsv({
      header: ['Name', 'Bemerkung'],
      rows: [
        ['T-01', 'Zarge; gekürzt'],
        ['T-02', ''],
      ],
    });
    expect(csv.split('\r\n')).toEqual(['Name;Bemerkung', 'T-01;"Zarge; gekürzt"', 'T-02;']);
  });

  it('leaves a missing value empty rather than filling it in', () => {
    const table = elementTable(model, 'IFCDOOR', ['pset:Pset_DoorCommon.OperationType']);
    expect(table.table.rows).toEqual([[''], ['Drehflügel']]);
  });
});
