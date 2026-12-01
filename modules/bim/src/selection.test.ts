import { describe, expect, it } from 'vitest';
import { DEMO_IFC } from './demo-model.js';
import {
  type ElementFilter,
  elementTable,
  judge,
  readElements,
  selectElements,
  valueCounts,
} from './elements.js';
import { parseSpf } from './spf.js';

const model = parseSpf(DEMO_IFC);
const doors = readElements(model, 'IFCDOOR');
const windows = readElements(model, 'IFCWINDOW');

const wooden: ElementFilter = { field: 'ctx:material', operator: 'enthaelt', values: ['Holz'] };

describe('material', () => {
  it('resolves through the wrapper the exporter happened to use', () => {
    // T-01: IfcDoorType → IfcMaterialConstituentSet → two constituents.
    // T-02: a plain IfcMaterial on the element itself.
    const table = elementTable(model, 'IFCDOOR', ['attr:Name', 'ctx:material']);
    expect(table.table.rows).toEqual([
      ['T-01', 'Holz / Stahl'],
      ['T-02', 'Aluminium'],
    ]);
  });

  it('offers the values that are in the model, with their counts', () => {
    expect(valueCounts(doors, 'ctx:material')).toEqual({
      values: [
        { value: 'Aluminium', count: 1 },
        { value: 'Holz / Stahl', count: 1 },
      ],
      missing: 0,
    });
    // The windows have none, and the count for that is visible before anyone
    // builds a criterion on it.
    expect(valueCounts(windows, 'ctx:material').missing).toBe(2);
  });
});

describe('judging one criterion', () => {
  it('answers yes, no — and unclear, which is not a no', () => {
    expect(judge(wooden, 'Holz / Stahl')).toBe('ja');
    expect(judge(wooden, 'Aluminium')).toBe('nein');
    // Nobody said this is not wooden. The model is silent, and silence is its
    // own answer: counting it as „nein" is how a list ends up short.
    expect(judge(wooden, undefined)).toBe('unklar');
    expect(judge(wooden, '  ')).toBe('unklar');
  });

  it('reads „ist nicht" the same way — a missing value is still unclear', () => {
    const notAluminium: ElementFilter = {
      field: 'ctx:material',
      operator: 'istNicht',
      values: ['Aluminium'],
    };
    expect(judge(notAluminium, 'Holz')).toBe('ja');
    expect(judge(notAluminium, 'Aluminium')).toBe('nein');
    expect(judge(notAluminium, undefined)).toBe('unklar');
  });

  it('treats several values as „one of these"', () => {
    const either: ElementFilter = {
      field: 'ctx:material',
      operator: 'ist',
      values: ['Holz', 'Holzwerkstoff'],
    };
    expect(judge(either, 'Holzwerkstoff')).toBe('ja');
    expect(judge(either, 'Stahl')).toBe('nein');
  });

  it('only lets the two presence operators read a missing value as an answer', () => {
    expect(judge({ field: 'x', operator: 'gesetzt', values: [] }, '')).toBe('nein');
    expect(judge({ field: 'x', operator: 'gesetzt', values: [] }, 'Holz')).toBe('ja');
    expect(judge({ field: 'x', operator: 'fehlt', values: [] }, '')).toBe('ja');
    expect(judge({ field: 'x', operator: 'fehlt', values: [] }, 'Holz')).toBe('nein');
  });

  it('compares numbers the way the table writes them', () => {
    const wide: ElementFilter = {
      field: 'attr:OverallWidth',
      operator: 'groesser',
      values: ['1,05'],
    };
    expect(judge(wide, '1,10')).toBe('ja');
    expect(judge(wide, '1,01')).toBe('nein');
    // A value that is not a number is not an exclusion either.
    expect(judge(wide, 'breit')).toBe('unklar');
  });

  it('is unclear rather than wrong when the criterion has no value yet', () => {
    expect(judge({ field: 'ctx:material', operator: 'ist', values: [] }, 'Holz')).toBe('unklar');
  });
});

describe('selecting a set', () => {
  it('keeps what matches and counts what it dropped', () => {
    const selection = selectElements(doors, [wooden]);
    expect(selection.kept).toHaveLength(1);
    expect(selection.excluded).toBe(1);
    expect(selection.unclear).toBe(0);
    expect(selection.total).toBe(2);
    expect(selection.sentence).toBe('Material enthält Holz');
  });

  it('names the elements it could not judge instead of dropping them quietly', () => {
    const selection = selectElements(windows, [wooden]);
    expect(selection.kept).toHaveLength(0);
    // Not excluded — nothing said no. Unclear, with the field that was silent.
    expect(selection.excluded).toBe(0);
    expect(selection.unclear).toBe(2);
    expect(selection.unclearBy).toEqual([{ field: 'ctx:material', count: 2 }]);
  });

  it('takes the unclear ones along when the planner says so', () => {
    const selection = selectElements(windows, [wooden], { includeUnclear: true });
    expect(selection.kept).toHaveLength(2);
    // Still counted and still reported: taking them along is a decision, not
    // a reason to stop mentioning them.
    expect(selection.unclear).toBe(2);
  });

  it('combines criteria with and', () => {
    const selection = selectElements(doors, [
      wooden,
      { field: 'attr:OverallWidth', operator: 'groesser', values: ['1,05'] },
    ]);
    expect(selection.kept).toHaveLength(1);
    // The IFC name, not a translation: that is what the planner finds again
    // in the model.
    expect(selection.sentence).toBe('Material enthält Holz und OverallWidth größer als 1,05');
  });

  it('is a no-op without criteria, and says so', () => {
    const selection = selectElements(doors, []);
    expect(selection.kept).toHaveLength(2);
    expect(selection.sentence).toBe('ohne Auswahl');
  });

  it('lets a no outrank an unclear, and keeps the two apart', () => {
    const selection = selectElements(doors, [
      { field: 'pset:Pset_DoorCommon.OperationType', operator: 'ist', values: ['Drehflügel'] },
      wooden,
    ]);
    // T-02 has the operation type but is aluminium: one criterion said no, so
    // it is excluded and not merely unjudged.
    expect(selection.excluded).toBe(1);
    // T-01 is wooden, but nothing said whether it is a Drehflügel. That is the
    // other bucket: not excluded, not silently kept.
    expect(selection.unclear).toBe(1);
    expect(selection.kept).toHaveLength(0);
  });
});

describe('the table a selection produces', () => {
  it('carries only the chosen elements, and says what it did', () => {
    const built = elementTable(model, 'IFCDOOR', ['attr:Name', 'ctx:material'], {
      fileName: 'Beispiel.ifc',
      filters: [wooden],
    });
    expect(built.count).toBe(1);
    expect(built.table.rows).toEqual([['T-01', 'Holz / Stahl']]);
    expect(built.note).toBe(
      '1 von 2 × IfcDoor aus Beispiel.ifc · 2 Spalten · Material enthält Holz',
    );
  });

  it('puts the unjudgeable count in the note, where it cannot be overlooked', () => {
    const built = elementTable(model, 'IFCWINDOW', ['attr:Name'], {
      fileName: 'Beispiel.ifc',
      filters: [wooden],
    });
    expect(built.count).toBe(0);
    expect(built.note).toContain('2 unklar');
  });
});
