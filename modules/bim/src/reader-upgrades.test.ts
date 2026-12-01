import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { elementTypes, readElements } from './elements.js';
import { exactIndex } from './exact.js';
import { definitionsByObject, extractRoomData } from './extract.js';
import { readFootprints } from './plan.js';
import { propertyValues } from './properties.js';
import {
  classificationIndex,
  containmentByObject,
  globalIdIssues,
  typesByObject,
} from './relations.js';
import { parseSpf } from './spf.js';

/** Fictional, hand-written, in millimetres — so scaling is visible. */
const MODEL = `ISO-10303-21;
HEADER;
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#4=IFCPROJECT('0PRJ000000000000000001',$,'Projekt',$,$,$,$,$,$);
#5=IFCSITE('0PRJ000000000000000002',$,'Grundstück',$,$,$,$,$,.ELEMENT.,$,$,$,$,$);
#6=IFCBUILDING('0PRJ000000000000000003',$,'Haus',$,$,$,$,$,.ELEMENT.,$,$,$);
#7=IFCBUILDINGSTOREY('0PRJ000000000000000004',$,'EG',$,$,$,$,$,.ELEMENT.,0.);
#8=IFCSPACE('0PRJ000000000000000005',$,'0.01',$,$,$,$,'Flur',.ELEMENT.,.INTERNAL.,$);
#10=IFCRELAGGREGATES('0PRJ000000000000000010',$,$,$,#4,(#5));
#11=IFCRELAGGREGATES('0PRJ000000000000000011',$,$,$,#5,(#6));
#12=IFCRELAGGREGATES('0PRJ000000000000000012',$,$,$,#6,(#7));
#13=IFCRELAGGREGATES('0PRJ000000000000000013',$,$,$,#7,(#8));
#20=IFCDOOR('0DOR000000000000000001',$,'T1',$,$,$,$,'T1',2010.,885.,$,$,$);
#21=IFCDOOR('0DOR0000000000000000023',$,'T2',$,$,$,$,'T2',2010.,1010.,$,$,$);
#22=IFCWALL('0WAL000000000000000001',$,'W1',$,$,$,$,$,$);
#23=IFCSTAIR('0STR000000000000000001',$,'Treppe',$,$,$,$,$,$);
#24=IFCSTAIRFLIGHT('0STR000000000000000002',$,'Lauf',$,$,$,$,$,$,$,$,$,$);
#25=IFCWALL('0WAL000000000000000002',$,'W-Gebäude',$,$,$,$,$,$);
#26=IFCWALL('0WAL000000000000000003',$,'W-frei',$,$,$,$,$,$);
#27=IFCFURNITURE('0FUR000000000000000001',$,'Tisch',$,$,$,$,$,$);
#30=IFCRELCONTAINEDINSPATIALSTRUCTURE('0REL000000000000000001',$,$,$,(#20,#21,#22,#23),#7);
#31=IFCRELCONTAINEDINSPATIALSTRUCTURE('0REL000000000000000002',$,$,$,(#25),#6);
#32=IFCRELCONTAINEDINSPATIALSTRUCTURE('0REL000000000000000003',$,$,$,(#27),#8);
#33=IFCRELAGGREGATES('0REL000000000000000004',$,$,$,#23,(#24));
#40=IFCPROPERTYSINGLEVALUE('ClearWidth',$,IFCPOSITIVELENGTHMEASURE(860.),$);
#41=IFCPROPERTYSINGLEVALUE('ThermalTransmittance',$,IFCTHERMALTRANSMITTANCEMEASURE(1.3),$);
#42=IFCPROPERTYENUMERATEDVALUE('Status',$,(IFCLABEL('NEW')),$);
#43=IFCPROPERTYLISTVALUE('Farben',$,(IFCLABEL('weiß'),IFCLABEL('grau')),$);
#44=IFCPROPERTYBOUNDEDVALUE('Temperatur',$,IFCTHERMODYNAMICTEMPERATUREMEASURE(25.),IFCTHERMODYNAMICTEMPERATUREMEASURE(18.),$,$);
#45=IFCPROPERTYTABLEVALUE('Kennlinie',$,$,$,$,$,$,$);
#46=IFCPROPERTYSET('0PST000000000000000001',$,'Pset_Test',$,(#40,#41,#42,#43,#44,#45));
#47=IFCRELDEFINESBYPROPERTIES('0PST000000000000000002',$,$,$,(#20),#46);
#50=IFCQUANTITYLENGTH('Width',$,$,885.,$);
#51=IFCQUANTITYAREA('Area',$,$,1778850.,$);
#52=IFCELEMENTQUANTITY('0QTO000000000000000001',$,'Qto_DoorBaseQuantities',$,$,(#50,#51));
#53=IFCRELDEFINESBYPROPERTIES('0QTO000000000000000002',$,$,$,(#20),#52);
#60=IFCDOORTYPE('0TYP000000000000000001',$,'Typ A',$,$,$,$,$,$,.DOOR.,.SINGLE_SWING_LEFT.,$,$);
#61=IFCRELDEFINESBYTYPE('0TYP000000000000000002',$,$,$,(#21),#60);
#62=IFCPROPERTYSINGLEVALUE('ClearWidth',$,IFCPOSITIVELENGTHMEASURE(950.),$);
#63=IFCPROPERTYSET('0PST000000000000000003',$,'Pset_Test',$,(#62));
#64=IFCRELDEFINESBYPROPERTIES('0PST000000000000000004',$,$,$,(#60),#63);
#70=IFCCLASSIFICATION('Herausgeber','2026',$,'Bauteilkatalog',$,$,$);
#71=IFCCLASSIFICATIONREFERENCE('urn:x',$,'Innenwand',#70,$,$);
#72=IFCCLASSIFICATIONREFERENCE($,'344.A','Innentür',#70,$,$);
#73=IFCRELASSOCIATESCLASSIFICATION('0CLS000000000000000001',$,$,$,(#22),#71);
#74=IFCRELASSOCIATESCLASSIFICATION('0CLS000000000000000002',$,$,$,(#60),#72);
ENDSEC;
END-ISO-10303-21;
`;

const model = parseSpf(MODEL);

describe('exact values with their measure type', () => {
  const index = exactIndex(model);

  it('keeps the number the file wrote next to the scaled SI value', () => {
    expect(index.value(20, 'qto:Qto_DoorBaseQuantities.Width')).toEqual({
      value: 0.885,
      raw: 885,
      measure: 'IFCQUANTITYLENGTH',
      measureLabel: 'IfcQuantityLength',
      kind: 'length',
      unit: 'm',
    });
    expect(index.value(20, 'pset:Pset_Test.ClearWidth')).toMatchObject({
      value: 0.86,
      measureLabel: 'IfcPositiveLengthMeasure',
      unit: 'm',
    });
    const area = index.value(20, 'qto:Qto_DoorBaseQuantities.Area');
    expect(area?.unit).toBe('m²');
    expect(area?.value).toBeCloseTo(1.77885, 10);
  });

  it('reads the door attributes exactly, while the table stays rounded', () => {
    expect(index.value(20, 'attr:OverallWidth')).toMatchObject({
      value: 0.885,
      measure: 'IFCPOSITIVELENGTHMEASURE',
    });
    const read = readElements(model, 'IFCDOOR').find((entry) => entry.id === 20);
    expect(read?.values.get('attr:OverallWidth')).toBe('0,89');
  });

  it('never scales a measure type it does not know, and names it as written', () => {
    expect(index.value(20, 'pset:Pset_Test.ThermalTransmittance')).toEqual({
      value: 1.3,
      raw: 1.3,
      measure: 'IFCTHERMALTRANSMITTANCEMEASURE',
      measureLabel: 'IFCTHERMALTRANSMITTANCEMEASURE',
      kind: 'other',
      unit: null,
    });
  });

  it('falls back to the type object; the element wins; eig: asks pset then qto', () => {
    expect(index.value(21, 'pset:Pset_Test.ClearWidth')?.value).toBeCloseTo(0.95, 10);
    expect(index.value(20, 'eig:Qto_DoorBaseQuantities.Width')?.raw).toBe(885);
    expect(index.value(22, 'pset:Pset_Test.ClearWidth')).toBeNull();
  });
});

describe('property kinds beyond single values', () => {
  const { values, unread } = propertyValues(model, 0.001);
  const door = values.get(20);

  it('reads enumerated, list and bounded values', () => {
    expect(door?.get('Pset_Test.Status')).toEqual({
      kind: 'enumerated',
      text: 'NEW',
      values: ['NEW'],
    });
    expect(door?.get('Pset_Test.Farben')).toMatchObject({ kind: 'list', text: 'weiß / grau' });
    const bounded = door?.get('Pset_Test.Temperatur');
    expect(bounded).toMatchObject({ kind: 'bounded', text: '18 bis 25' });
    if (bounded?.kind === 'bounded') expect(bounded.lower?.exact?.raw).toBe(18);
  });

  it('reports a property it cannot read, and never invents its text', () => {
    expect(unread).toEqual([
      expect.objectContaining({ key: 'Pset_Test.Kennlinie', type: 'IFCPROPERTYTABLEVALUE' }),
    ]);
    expect(door?.has('Pset_Test.Kennlinie')).toBe(false);
    const text = definitionsByObject(model, 0.001).properties.get(20) ?? {};
    expect(text['Pset_Test.Status']).toBe('NEW');
    expect(text['Pset_Test.Kennlinie']).toBeUndefined();
  });

  it('puts the unread property into the warnings', () => {
    const warnings = extractRoomData(MODEL, 'm.ifc').warnings.map((w) => w.text);
    expect(warnings).toContain('1 Eigenschaft(en) nicht gelesen');
  });
});

describe('relations', () => {
  it('exports the type-object lookup', () => {
    expect(typesByObject(model).get(21)).toBe(60);
  });

  it('reads classification references with their system, own before inherited', () => {
    const of = classificationIndex(model);
    expect(of(22)).toEqual([
      {
        system: 'Bauteilkatalog',
        systemSource: 'Herausgeber',
        edition: '2026',
        identification: '',
        name: 'Innenwand',
        location: 'urn:x',
        from: 'element',
      },
    ]);
    expect(of(21)).toEqual([expect.objectContaining({ identification: '344.A', from: 'type' })]);
    expect(of(20)).toEqual([]);
  });

  it('says where every element sits: storey, building, space, part — or nowhere', () => {
    const where = containmentByObject(model);
    expect(where.get(22)).toMatchObject({ kind: 'storey', storey: 'EG', via: 'contained' });
    expect(where.get(25)).toMatchObject({ kind: 'building', storey: '', storeyId: null });
    expect(where.get(27)).toMatchObject({ kind: 'space', storey: 'EG', storeyId: 7 });
    expect(where.get(24)).toMatchObject({ kind: 'storey', via: 'part' });
    expect(where.get(8)).toMatchObject({ kind: 'storey', via: 'aggregated' });
    expect(where.get(6)).toMatchObject({ kind: 'site', via: 'aggregated' });
    expect(where.has(26)).toBe(false);
  });
});

describe('GlobalIds that are not 22 characters', () => {
  it('names them, and accepts the objects when asked', () => {
    expect(globalIdIssues(model)).toEqual([
      {
        id: 21,
        type: 'IFCDOOR',
        globalId: '0DOR0000000000000000023',
        text: 'GlobalId ungültig (23 statt 22 Zeichen)',
      },
    ]);
    const read = readElements(model, 'IFCDOOR').find((entry) => entry.id === 21);
    expect(read?.globalIdIssue).toBe('GlobalId ungültig (23 statt 22 Zeichen)');
  });

  it('keeps the old answer by default and lists Sonnenhof doors on request', () => {
    const sonnenhof = parseSpf(
      readFileSync(
        new URL('../../../beispiele/Modell_Sonnenhof_Ausschnitt.ifc', import.meta.url),
        'utf8',
      ),
    );
    expect(elementTypes(sonnenhof)).toEqual([]);
    const accepted = elementTypes(sonnenhof, { acceptInvalidGlobalId: true });
    expect(accepted.find((t) => t.type === 'IFCDOOR')?.count).toBe(5);
    const warnings = extractRoomData(
      readFileSync(
        new URL('../../../beispiele/Modell_Sonnenhof_Ausschnitt.ifc', import.meta.url),
        'utf8',
      ),
      'S.ifc',
    ).warnings;
    expect(warnings.some((w) => w.kind === 'globalId' && w.text.includes('23 statt 22'))).toBe(
      true,
    );
  });

  it('does not mistake geometry or a colour for an object', () => {
    const other = parseSpf(`ISO-10303-21;
DATA;
#1=IFCCOLOURRGB('ABCDEFGHIJKLMNOPQRSTUVW',0.5,0.5,0.5);
#2=IFCCARTESIANPOINT((0.,0.));
ENDSEC;
`);
    expect(globalIdIssues(other)).toEqual([]);
  });
});

describe('Lindenhof planning model: outlines from IfcIndexedPolyCurve with line segments', () => {
  it('reads every room outline, exactly', () => {
    const lindenhof = parseSpf(
      readFileSync(
        new URL('../../../beispiele/lindenhof/04_Lindenhof_Stand-2026-10-01.ifc', import.meta.url),
        'utf8',
      ),
    );
    const { rooms, skipped } = readFootprints(lindenhof);
    expect(skipped).toEqual([]);
    expect(rooms).toHaveLength(37);
    expect(rooms[0]).toMatchObject({ number: '0.01', area: 54, perimeter: 30 });
  });

  const curve = (segments: string) =>
    parseSpf(`ISO-10303-21;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);
#2=IFCCARTESIANPOINTLIST2D(((0.,0.),(4.,0.),(4.,3.),(0.,3.)));
#3=IFCINDEXEDPOLYCURVE(#2,${segments},$);
#4=IFCARBITRARYCLOSEDPROFILEDEF(.AREA.,$,#3);
#5=IFCDIRECTION((0.,0.,1.));
#6=IFCEXTRUDEDAREASOLID(#4,$,#5,2.5);
#7=IFCSHAPEREPRESENTATION($,'Body','SweptSolid',(#6));
#8=IFCPRODUCTDEFINITIONSHAPE($,$,(#7));
#9=IFCCARTESIANPOINT((0.,0.,0.));
#10=IFCAXIS2PLACEMENT3D(#9,$,$);
#11=IFCLOCALPLACEMENT($,#10);
#12=IFCSPACE('0SPC000000000000000001',$,'R1',$,$,#11,#8,'Raum',.ELEMENT.,.INTERNAL.,$);
ENDSEC;
`);

  it('joins several line segments at their shared point', () => {
    const { rooms } = readFootprints(curve('(IFCLINEINDEX((1,2,3)),IFCLINEINDEX((3,4,1)))'));
    expect(rooms[0]).toMatchObject({ area: 12, perimeter: 14 });
  });

  it('refuses an arc segment and a broken index, with a reason', () => {
    for (const bad of [
      '(IFCLINEINDEX((1,2,3)),IFCARCINDEX((3,4,1)))',
      '(IFCLINEINDEX((1,2,9,1)))',
      '(IFCLINEINDEX((1,2)),IFCLINEINDEX((3,4,1)))',
    ]) {
      const { rooms, skipped } = readFootprints(curve(bad));
      expect(rooms, bad).toEqual([]);
      expect(skipped[0]?.reason).toBe('Profil ist keine Polylinie und kein Rechteck');
    }
  });
});
