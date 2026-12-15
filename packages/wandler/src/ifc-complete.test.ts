import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { DEMO_IFC, parseSpf, refs, type SpfValue, str } from '@lv-studio/bim';
import { describe, expect, it } from 'vitest';
import { type IfcTables, ifcTablesInOrder, ifcToTable } from './ifc.js';
import { tableToXlsx } from './table.js';
import type { ConvertedTable, Message } from './types.js';

const SAMPLES = join(import.meta.dirname, '..', '..', '..', 'beispiele');
const sample = (path: string) => readFileSync(join(SAMPLES, path), 'utf8');
const MODELS: [string, string][] = [
  ['Beispiel_Buerohaus.ifc', DEMO_IFC],
  ['Modell_Sonnenhof_Ausschnitt.ifc', sample('Modell_Sonnenhof_Ausschnitt.ifc')],
  ['Kranhafen.ifc', sample('kulturspeicher-kranhafen/02_Kranhafen_Modell_Stand-2026-10-19.ifc')],
  ['Lindenhof.ifc', sample('lindenhof/05_Lindenhof_Stand-2026-10-14.ifc')],
];

function complete(text: string, name = 'x.ifc', options = {}): { tables: IfcTables; report: Message[] } {
  const result = ifcToTable(text, name, { umfang: 'vollstaendig', ...options });
  if (!result.ok) throw new Error(result.fehler);
  return { tables: result.ergebnis, report: result.bericht };
}

function table(tables: IfcTables, name: string): ConvertedTable {
  const found = ifcTablesInOrder(tables).find((t) => t.name === name);
  if (!found) throw new Error(`${name} fehlt`);
  return found;
}

/** A fictional millimetre model: a door type with its own property sets, a complex property, a table value. */
const SMALL = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION((''),'2;1');
FILE_NAME('klein.ifc','2026-01-01T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCPROJECT('0PRJ000000000000000001',$,'Musterprojekt',$,$,$,$,$,$);
#2=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#10=IFCBUILDINGSTOREY('0STO000000000000000001',$,'EG',$,$,$,$,$,.ELEMENT.,0.);
#20=IFCDOOR('0DOR000000000000000001',$,'T-01',$,$,$,$,'T-01',2135.,885.,.DOOR.,$,$);
#21=IFCDOOR('0DOR000000000000000002',$,'T-02',$,$,$,$,'T-02',2010.,1010.,.DOOR.,$,$);
#22=IFCRELCONTAINEDINSPATIALSTRUCTURE('0CON000000000000000001',$,$,$,(#20,#21),#10);
#30=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('T30'),$);
#31=IFCCOMPLEXPROPERTY('Zarge',$,'Zarge',(#32));
#32=IFCPROPERTYSINGLEVALUE('Tiefe',$,IFCLENGTHMEASURE(125.),$);
#33=IFCPROPERTYSET('0PST000000000000000001',$,'Pset_DoorCommon',$,(#30,#31));
#34=IFCDOORTYPE('0DTY000000000000000001',$,'Typ A',$,$,(#33),$,$,$,.DOOR.,$,$,$);
#35=IFCRELDEFINESBYTYPE('0RDT000000000000000001',$,$,$,(#20,#21),#34);
#40=IFCPROPERTYSINGLEVALUE('Hinweis',$,IFCTEXT('nur T-02'),$);
#41=IFCPROPERTYTABLEVALUE('Kennlinie',$,(IFCREAL(1.)),(IFCREAL(2.)),$,$,$,$);
#42=IFCPROPERTYSET('0PST000000000000000002',$,'Pset_Buero',$,(#40,#41));
#43=IFCRELDEFINESBYPROPERTIES('0RDP000000000000000001',$,$,$,(#21),#42);
#50=IFCQUANTITYLENGTH('Width',$,$,885.,$);
#51=IFCELEMENTQUANTITY('0QTO000000000000000001',$,'Qto_DoorBaseQuantities',$,$,(#50));
#52=IFCRELDEFINESBYPROPERTIES('0RDP000000000000000002',$,$,$,(#20),#51);
#60=IFCPROPERTYSINGLEVALUE('Waise',$,IFCLABEL('x'),$);
#61=IFCPROPERTYSET('0PST000000000000000003',$,'Pset_Verwaist',$,(#60));
ENDSEC;
END-ISO-10303-21;
`;

describe('ifcToTable — standard mode stays as it was', () => {
  it('the default is the standard mode, without the complete tables', () => {
    for (const [name, text] of MODELS) {
      const plain = ifcToTable(text, name);
      expect(ifcToTable(text, name, { umfang: 'standard' })).toEqual(plain);
      if (!plain.ok) throw new Error(plain.fehler);
      expect(plain.ergebnis.struktur).toBeUndefined();
      expect(plain.ergebnis.typen).toBeUndefined();
      expect(plain.ergebnis.alleWerte).toBeUndefined();
    }
  });

  it('keeps its column counts on the demo models', () => {
    const counts = (text: string) => {
      const r = ifcToTable(text, 'x.ifc');
      if (!r.ok) throw new Error(r.fehler);
      return ifcTablesInOrder(r.ergebnis).map((t) => `${t.name}:${t.spalten.length}x${t.zeilen.length}`);
    };
    expect(counts(MODELS[2]?.[1] as string)).toEqual([
      'Räume:10x46',
      'IfcWindow:12x75',
      'IfcDoor:11x58',
      'IfcWall:12x25',
      'IfcSlab:8x4',
      'IfcBeam:8x1',
    ]);
    expect(counts(MODELS[3]?.[1] as string)).toEqual([
      'Räume:10x38',
      'IfcWindow:8x70',
      'IfcDoor:8x42',
      'IfcWall:6x12',
      'IfcSlab:5x4',
    ]);
  });
});

describe('ifcToTable — complete mode', () => {
  it('orders rooms, elements, structure, types and „Alle Werte“', () => {
    const { tables } = complete(SMALL);
    expect(ifcTablesInOrder(tables).map((t) => t.name)).toEqual([
      'Räume',
      'IfcDoor',
      'IfcProject',
      'IfcBuildingStorey',
      'IfcDoorType',
      'Alle Werte',
    ]);
  });

  it('lists every field any element carries, partly filled ones with empty cells, numbers exact', () => {
    const { tables, report } = complete(SMALL);
    const doors = table(tables, 'IfcDoor');
    const byKey = (key: string) => doors.spalten.find((c) => c.key === key);
    expect(byKey('pset:Pset_Buero.Hinweis')?.label).toBe('Hinweis');
    expect(doors.zeilen.map((r) => r['pset:Pset_Buero.Hinweis'])).toEqual([null, 'nur T-02']);
    // From the type's own HasPropertySets, the complex property flattened.
    expect(doors.zeilen.map((r) => r['pset:Pset_DoorCommon.FireRating'])).toEqual(['T30', 'T30']);
    expect(byKey('pset:Pset_DoorCommon.Zarge.Tiefe')).toMatchObject({ label: 'Tiefe', einheit: 'm' });
    expect(doors.zeilen[0]?.['pset:Pset_DoorCommon.Zarge.Tiefe']).toBe(0.125);
    // 885 mm is 0,885 m, not 0,89.
    expect(doors.zeilen[0]?.['attr:OverallWidth']).toBe(0.885);
    expect(doors.zeilen[0]?.['qto:Qto_DoorBaseQuantities.Width']).toBe(0.885);
    expect(byKey('attr:OverallWidth')?.einheit).toBe('m');
    // Nothing is unchosen, nothing rounded.
    expect(report.some((m) => m.text.includes('nicht gewählt'))).toBe(false);
    expect(report.some((m) => m.text.includes('zwei Nachkommastellen'))).toBe(false);
  });

  it('sets a column’s unit only when all its values share it', () => {
    const { tables } = complete(SMALL);
    const all = table(tables, 'Alle Werte');
    expect(all.spalten.find((c) => c.key === 'wert')?.einheit).toBeUndefined();
    const storey = table(tables, 'IfcBuildingStorey');
    expect(storey.spalten.find((c) => c.key === 'attr:Elevation')?.einheit).toBe('m');
  });

  it('writes one row per value, with origin, set, measure and the file’s number', () => {
    const { tables } = complete(SMALL);
    const rows = table(tables, 'Alle Werte').zeilen;
    expect(rows).toContainEqual({
      globalid: '0DOR000000000000000001',
      klasse: 'IfcDoor',
      name: 'T-01',
      herkunft: 'Menge',
      satz: 'Qto_DoorBaseQuantities',
      bezeichnung: 'Width',
      wert: 0.885,
      einheit: 'm',
      messart: 'IfcQuantityLength',
      wert_datei: 885,
    });
    expect(rows).toContainEqual(
      expect.objectContaining({ name: 'T-02', herkunft: 'Typ', satz: 'Pset_DoorCommon', bezeichnung: 'FireRating', wert: 'T30', messart: 'IfcLabel' }),
    );
    expect(rows).toContainEqual(
      expect.objectContaining({ name: 'T-01', herkunft: 'Attribut', bezeichnung: 'Attribut 11 (ohne Namen)', wert: 'DOOR' }),
    );
    expect(rows).toContainEqual(
      expect.objectContaining({ name: 'T-01', herkunft: 'Beziehung', bezeichnung: 'Geschoss', wert: 'EG' }),
    );
  });

  it('proves completeness in the report', () => {
    const { report } = complete(SMALL);
    const texts = report.map((m) => `${m.art}: ${m.text}`);
    expect(texts).toContain('info: Vollständig ausgelesen: 5 Objekte in 6 Tabellen, 23 Werte im Blatt „Alle Werte“.');
    expect(texts).toContain(
      'verworfen: Eigenschaften in der Datei: 6 (IfcPropertySingleValue (4), IfcComplexProperty (1), IfcPropertyTableValue (1)); übertragen: 4; nicht übertragen: 2, Gründe in den folgenden Zeilen.',
    );
    expect(texts).toContain('verworfen: Eigenschafts- und Mengenarten nicht gelesen, ihre Werte fehlen: IfcPropertyTableValue (1).');
    expect(texts).toContain('verworfen: 1 Eigenschafts- oder Mengensätze an keinem Objekt, nicht übertragen: Pset_Verwaist.');
    expect(texts).toContain('verworfen: 1 Eigenschaften stehen in keinem Satz an einem Objekt (Satz ohne Objekt, an einem Material oder Profil, ohne Namen) und sind nicht übertragen.');
    expect(texts).toContain('info: Mengen in der Datei: 1 (IfcQuantityLength (1)); übertragen: 1.');
  });

  it('lists objects with an invalid GlobalId and says so', () => {
    const { tables, report } = complete(sample('Modell_Sonnenhof_Ausschnitt.ifc'));
    expect(table(tables, 'IfcDoor').zeilen).toHaveLength(5);
    expect(table(tables, 'IfcWindow').zeilen).toHaveLength(2);
    expect(table(tables, 'IfcDoor').zeilen[0]?.['attr:GlobalId']).toHaveLength(23);
    expect(
      report.some((m) => m.art === 'unklar' && m.text.includes('ungültiger GlobalId') && m.text.includes('IfcDoor (5)')),
    ).toBe(true);
  });

  it('puts every space value into „Räume“, which stays first; nothing is reported as not taken', () => {
    const { tables, report } = complete(sample('Modell_Sonnenhof_Ausschnitt.ifc'));
    const rooms = ifcTablesInOrder(tables)[0] as ConvertedTable;
    expect(rooms.name).toBe('Räume');
    expect(rooms.spalten.slice(0, 10).map((c) => c.key)).toEqual(
      ['nummer', 'name', 'geschoss', 'flaeche', 'flaeche_herkunft', 'hoehe', 'hoehe_herkunft', 'umfang', 'umfang_herkunft', 'globalid'],
    );
    expect(rooms.spalten.some((c) => c.key === 'pset:Pset_SpaceCoveringRequirements.FloorCovering')).toBe(true);
    expect(rooms.spalten.some((c) => c.key === 'qto:Qto_SpaceBaseQuantities.NetFloorArea')).toBe(true);
    expect(report.some((m) => m.text.includes('nicht als Spalte übernommen'))).toBe(false);
  });

  it('continues „Alle Werte“ on further sheets and says so', () => {
    const { tables, report } = complete(SMALL, 'klein.ifc', { zeilenJeBlatt: 10 });
    expect(tables.alleWerte?.map((t) => `${t.name}:${t.zeilen.length}`)).toEqual([
      'Alle Werte:10',
      'Alle Werte 2:10',
      'Alle Werte 3:3',
    ]);
    expect(report.some((m) => m.text.includes('auf 3 Blätter verteilt'))).toBe(true);
  });

  it('names geometry as not transferred, with its count', () => {
    const { report } = complete(sample('lindenhof/05_Lindenhof_Stand-2026-10-14.ifc'));
    const line = report.find((m) => m.text.startsWith('Geometrie, Platzierungen und Darstellungen'));
    expect(line?.text).toMatch(/nicht übertragen: \d+ Einträge/);
  });

  it('writes to Excel; a sheet wider than Excel fails with a German message, not a broken file', () => {
    const { tables } = complete(SMALL);
    expect(tableToXlsx(ifcTablesInOrder(tables)).ok).toBe(true);
    const wide: ConvertedTable = {
      name: 'IfcWall',
      spalten: Array.from({ length: 16385 }, (_, i) => ({ key: `k${i}`, label: `k${i}` })),
      zeilen: [],
      hinweise: [],
    };
    const r = tableToXlsx([wide]);
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.fehler).toBe('Blatt „IfcWall“: mehr als 16384 Spalten.');
  });
});

/** Every id inside a value, also in a typed list (IFC4's IfcPropertySetDefinitionSet). */
function deepRefs(value: SpfValue | undefined): number[] {
  if (!value) return [];
  if (value.kind === 'ref') return [value.id];
  if (value.kind === 'list' || value.kind === 'typed') return value.items.flatMap(deepRefs);
  return [];
}

describe('completeness on the demo models', () => {
  it.each(MODELS)('%s: every single value and every quantity attached to an object is in „Alle Werte“', (name, text) => {
    const { tables } = complete(text, name);
    const written = new Set(
      (tables.alleWerte ?? []).flatMap((t) => t.zeilen.map((r) => `${r.globalid}|${r.satz}|${r.bezeichnung}`)),
    );
    const model = parseSpf(text);
    let checked = 0;
    for (const id of model.byType.get('IFCRELDEFINESBYPROPERTIES') ?? []) {
      const relation = model.entities.get(id);
      const objects = refs(relation?.attributes[4]).map((o) => model.entities.get(o));
      for (const setId of deepRefs(relation?.attributes[5])) {
        const set = model.entities.get(setId);
        if (!set) continue;
        const setName = str(set.attributes[2]);
        const members =
          set.type === 'IFCPROPERTYSET'
            ? refs(set.attributes[4]).filter((p) => model.entities.get(p)?.type === 'IFCPROPERTYSINGLEVALUE')
            : set.type === 'IFCELEMENTQUANTITY'
              ? refs(set.attributes[5])
              : [];
        for (const object of objects) {
          for (const member of members) {
            const entity = model.entities.get(member);
            const key = `${str(object?.attributes[0])}|${setName}|${str(entity?.attributes[0])}`;
            expect(written.has(key), key).toBe(true);
            checked += 1;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(0);
  });
});
