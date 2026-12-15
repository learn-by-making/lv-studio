import { describe, expect, it } from 'vitest';
import { elementFields, elementTypes, readElements } from './elements.js';
import { LVS_FIELD, lvsAssignment } from './lvs.js';
import { parseSpf } from './spf.js';

/**
 * Fictional IFC4 excerpt in the shape `bauablauf-4d` writes („Bürohaus Kanalbogen", hand-written,
 * metres): a duct segment with its length and the LVS_ sets, a wall covering (CLADDING), a space
 * with LVS_Raum, an element whose OZ list holds one malformed entry.
 */
const LVS_IFC = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');
FILE_NAME('Kanalbogen_Auszug.ifc','2026-10-28T00:00:00',('lv-studio'),('lv-studio'),'lv-studio','lv-studio','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);
#2=IFCUNITASSIGNMENT((#1));
#3=IFCPROJECT('0LVS000000000000000001',$,'Kanalbogen',$,$,$,$,$,#2);
#10=IFCDUCTSEGMENT('1LVS000000000000000D01',$,'Luftkanal 800 x 400',$,$,$,$,$,.RIGIDSEGMENT.);
#11=IFCQUANTITYLENGTH('Length',$,$,12.5,$);
#12=IFCELEMENTQUANTITY('2LVS000000000000000001',$,'Qto_DuctSegmentBaseQuantities',$,$,(#11));
#13=IFCRELDEFINESBYPROPERTIES('2LVS000000000000000002',$,$,$,(#10),#12);
#14=IFCPROPERTYSINGLEVALUE('Bauteilschluessel',$,IFCLABEL('LK'),$);
#15=IFCPROPERTYSINGLEVALUE('Bauabschnitt',$,IFCLABEL('BA2'),$);
#16=IFCPROPERTYSINGLEVALUE('Seite',$,IFCLABEL(''),$);
#17=IFCPROPERTYSET('3LVS000000000000000001',$,'LVS_Bauteil',$,(#14,#15,#16));
#18=IFCRELDEFINESBYPROPERTIES('2LVS000000000000000003',$,$,$,(#10),#17);
#19=IFCPROPERTYSINGLEVALUE('OZ',$,IFCLABEL('6.01.0010; 6.01.0020;;6.01.0010'),$);
#20=IFCPROPERTYSET('3LVS000000000000000002',$,'LVS_Zuordnung',$,(#19));
#21=IFCRELDEFINESBYPROPERTIES('2LVS000000000000000004',$,$,$,(#10,#30),#20);
#30=IFCCOVERING('1LVS000000000000000C01',$,'Anstrich 0.01 S1',$,$,$,$,$,.CLADDING.);
#31=IFCQUANTITYAREA('NetArea',$,$,8.4,$);
#32=IFCELEMENTQUANTITY('2LVS000000000000000005',$,'Qto_CoveringBaseQuantities',$,$,(#31));
#33=IFCRELDEFINESBYPROPERTIES('2LVS000000000000000006',$,$,$,(#30),#32);
#40=IFCSPACE('1LVS000000000000000S01',$,'0.01','Empfang',$,$,$,$,.ELEMENT.,.INTERNAL.,$);
#41=IFCPROPERTYSINGLEVALUE('BelagBoden',$,IFCLABEL('Linoleum'),$);
#42=IFCPROPERTYSINGLEVALUE('Bauabschnitt',$,IFCLABEL('BA1'),$);
#43=IFCPROPERTYSET('3LVS000000000000000003',$,'LVS_Raum',$,(#41,#42));
#44=IFCRELDEFINESBYPROPERTIES('2LVS000000000000000007',$,$,$,(#40),#43);
#50=IFCPIPESEGMENT('1LVS000000000000000P01',$,'Steigleitung DN 50',$,$,$,$,$,.RIGIDSEGMENT.);
#51=IFCPROPERTYSINGLEVALUE('OZ',$,IFCLABEL('5.01.0010;Rohr DN 50'),$);
#52=IFCPROPERTYSET('3LVS000000000000000004',$,'LVS_Zuordnung',$,(#51));
#53=IFCRELDEFINESBYPROPERTIES('2LVS000000000000000008',$,$,$,(#50),#52);
ENDSEC;
END-ISO-10303-21;
`;

describe('LVS_ property sets (bauablauf-4d)', () => {
  const model = parseSpf(LVS_IFC);
  const z = lvsAssignment(model);

  it('reads each component’s OZ list: trimmed, empty parts and repeats dropped', () => {
    const duct = z.elements.find((e) => e.globalId === '1LVS000000000000000D01');
    expect(duct?.oz).toEqual(['6.01.0010', '6.01.0020']);
    expect(duct?.features).toEqual({ Bauteilschluessel: 'LK', Bauabschnitt: 'BA2' });
  });

  it('indexes OZ → GlobalIds, one set shared by two components', () => {
    expect(z.byOz.get('6.01.0010')).toEqual(['1LVS000000000000000D01', '1LVS000000000000000C01']);
    expect(z.byOz.get('5.01.0010')).toEqual(['1LVS000000000000000P01']);
  });

  it('names a malformed OZ instead of dropping it silently', () => {
    expect(z.problems).toEqual([
      'Steigleitung DN 50: OZ „Rohr DN 50“ in LVS_Zuordnung.OZ ist keine OZ (ein bis vier Gliederungsebenen und die Position) — nicht zugeordnet.',
    ]);
    expect(z.byOz.has('Rohr DN 50')).toBe(false);
  });

  it('reads LVS_Raum on a space as its properties', () => {
    const spaceEntry = z.elements.find((e) => e.type === 'IFCSPACE');
    expect(spaceEntry?.features).toEqual({ BelagBoden: 'Linoleum', Bauabschnitt: 'BA1' });
    expect(spaceEntry?.oz).toEqual([]);
  });

  it('offers the OZ as an element field under its fixed key', () => {
    const keysFound = elementFields(model, 'IFCDUCTSEGMENT').map((f) => f.key);
    expect(keysFound).toContain(LVS_FIELD.oz);
    expect(keysFound).toContain(LVS_FIELD.bauabschnitt);
  });
});

describe('TGA segments and coverings', () => {
  const model = parseSpf(LVS_IFC);

  it('spells the segment classes like the specification does', () => {
    const labels = elementTypes(model).map((t) => t.label);
    expect(labels).toContain('IfcDuctSegment');
    expect(labels).toContain('IfcPipeSegment');
  });

  it('offers a duct segment’s length from its quantity set, and its PredefinedType', () => {
    const keysFound = elementFields(model, 'IFCDUCTSEGMENT').map((f) => f.key);
    expect(keysFound).toContain('qto:Qto_DuctSegmentBaseQuantities.Length');
    const [duct] = readElements(model, 'IFCDUCTSEGMENT');
    expect(duct?.values.get('qto:Qto_DuctSegmentBaseQuantities.Length')).toBe('12,50');
    expect(duct?.values.get('attr:PredefinedType')).toBe('RIGIDSEGMENT');
  });

  it('tells a wall covering from a floor covering by PredefinedType', () => {
    const [anstrich] = readElements(model, 'IFCCOVERING');
    expect(anstrich?.values.get('attr:PredefinedType')).toBe('CLADDING');
  });
});
