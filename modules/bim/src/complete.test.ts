import { describe, expect, it } from 'vitest';
import { namedAttributesOf, readModelComplete, type FullObject, type FullValue } from './complete.js';
import { readElements } from './elements.js';
import { parseSpf } from './spf.js';

/** A fictional IFC4 model in millimetres with every relation the complete readout reads. */
const COMPLETE_IFC4 = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION((''),'2;1');
FILE_NAME('vollstaendig.ifc','2026-01-01T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCPROJECT('0PRJ000000000000000001',$,'Projekt Musterhaus',$,$,'Langname','Entwurf',$,#3);
#2=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#3=IFCUNITASSIGNMENT((#2));
#10=IFCBUILDING('0BLD000000000000000001',$,'Haus A',$,$,$,$,$,.ELEMENT.,500.,$,$);
#11=IFCBUILDINGSTOREY('0STO000000000000000001',$,'EG',$,$,$,$,'Erdgeschoss',.ELEMENT.,3000.);
#12=IFCRELAGGREGATES('0AGG000000000000000001',$,$,$,#1,(#10));
#13=IFCRELAGGREGATES('0AGG000000000000000002',$,$,$,#10,(#11));
#20=IFCWALL('0WAL000000000000000001',$,'Wand 1',$,$,$,$,'W1',.STANDARD.);
#21=IFCOPENINGELEMENT('0OPE000000000000000001',$,'Oeffnung 1',$,$,$,$,$,.OPENING.);
#22=IFCDOOR('0DOR000000000000000001',$,'T-01',$,$,$,$,'T-01',2135.,885.,.DOOR.,.SINGLE_SWING_LEFT.,$);
#23=IFCRELVOIDSELEMENT('0VOI000000000000000001',$,$,$,#20,#21);
#24=IFCRELFILLSELEMENT('0FIL000000000000000001',$,$,$,#21,#22);
#25=IFCRELCONTAINEDINSPATIALSTRUCTURE('0CON000000000000000001',$,$,$,(#20,#22,#30),#11);
#30=IFCSTAIR('0STA000000000000000001',$,'Treppe 1',$,$,$,$,$,.STRAIGHT_RUN_STAIR.);
#31=IFCSTAIRFLIGHT('0STF000000000000000001',$,'Lauf 1',$,$,$,$,$,12,11,175.,280.,.STRAIGHT.);
#32=IFCRELAGGREGATES('0AGG000000000000000003',$,$,$,#30,(#31));
#40=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('T30'),$);
#41=IFCPROPERTYSINGLEVALUE('AcousticRating',$,IFCLABEL('32 dB'),$);
#42=IFCPROPERTYSINGLEVALUE('Breite',$,IFCLENGTHMEASURE(885.),$);
#43=IFCCOMPLEXPROPERTY('Zarge',$,'Zarge',(#44,#45));
#44=IFCPROPERTYSINGLEVALUE('Material',$,IFCLABEL('Stahl'),$);
#45=IFCPROPERTYSINGLEVALUE('Tiefe',$,IFCLENGTHMEASURE(125.),$);
#46=IFCPROPERTYSET('0PST000000000000000001',$,'Pset_DoorCommon',$,(#40,#41));
#47=IFCPROPERTYSET('0PST000000000000000002',$,'Hersteller',$,(#42,#43));
#48=IFCDOORTYPE('0DTY000000000000000001',$,'Typ T30',$,'IfcDoor',(#46,#47),$,'DT1','Drehtuer',.DOOR.,.SINGLE_SWING_LEFT.,$,$);
#49=IFCRELDEFINESBYTYPE('0RDT000000000000000001',$,$,$,(#22),#48);
#50=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('T30-RS'),$);
#51=IFCPROPERTYSINGLEVALUE('Masse',$,IFCMASSMEASURE(42.5),$);
#52=IFCPROPERTYSINGLEVALUE('Leer',$,$,$);
#53=IFCPROPERTYSINGLEVALUE('Spaltmass',$,IFCLENGTHMEASURE(4.),#2);
#55=IFCPROPERTYTABLEVALUE('Kennlinie',$,(IFCREAL(1.)),(IFCREAL(2.)),$,$,$,$);
#56=IFCPROPERTYSET('0PST000000000000000003',$,'Pset_DoorCommon',$,(#50,#51,#52,#53,#55));
#57=IFCRELDEFINESBYPROPERTIES('0RDP000000000000000001',$,$,$,(#22),#56);
#60=IFCQUANTITYWEIGHT('GrossWeight',$,$,42.5,$);
#61=IFCQUANTITYAREA('Area','Flaeche der Oeffnung',$,1889475.,$);
#62=IFCELEMENTQUANTITY('0QTO000000000000000001',$,'Qto_DoorBaseQuantities',$,$,(#60,#61));
#63=IFCRELDEFINESBYPROPERTIES('0RDP000000000000000002',$,$,$,(#22),IFCPROPERTYSETDEFINITIONSET((#62)));
#70=IFCPROPERTYSINGLEVALUE('Waise',$,IFCLABEL('x'),$);
#71=IFCPROPERTYSET('0PST000000000000000004',$,'Pset_Verwaist',$,(#70));
#80=IFCCLASSIFICATION('DIN',$,$,'DIN 276',$,$,$);
#81=IFCCLASSIFICATIONREFERENCE($,'344','Innentueren',#80,$,$);
#82=IFCRELASSOCIATESCLASSIFICATION('0RAC000000000000000001',$,$,$,(#22),#81);
#83=IFCCLASSIFICATIONREFERENCE($,'Ss_25','Doors',#84,$,$);
#84=IFCCLASSIFICATION('NBS',$,$,'Uniclass',$,$,$);
#85=IFCRELASSOCIATESCLASSIFICATION('0RAC000000000000000002',$,$,$,(#48),#83);
#90=IFCSYSTEM('0SYS000000000000000001',$,'Brandschutz',$,$);
#91=IFCRELASSIGNSTOGROUP('0RAG000000000000000001',$,$,$,(#22,#20),$,#90);
#95=IFCRELNESTS('0NES000000000000000001',$,$,$,#20,(#21));
#96=IFCCARTESIANPOINT((0.,0.,0.));
ENDSEC;
END-ISO-10303-21;
`;

/** The same idea in IFC2x3: a door style that carries its property set itself. */
const COMPLETE_IFC2X3 = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION((''),'2;1');
FILE_NAME('stil.ifc','2026-01-01T00:00:00',(''),(''),'','','');
FILE_SCHEMA(('IFC2X3'));
ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);
#10=IFCDOOR('0DOR000000000000000002',$,'T-02',$,$,$,$,'T-02',2.135,0.885);
#20=IFCPROPERTYSINGLEVALUE('FireRating',$,IFCLABEL('T90'),$);
#21=IFCPROPERTYSET('0PST000000000000000005',$,'Pset_DoorCommon',$,(#20));
#22=IFCDOORSTYLE('0DST000000000000000001',$,'Stil A',$,$,(#21),$,'S1',.SINGLE_SWING_LEFT.,.WOOD.,.F.,.F.);
#23=IFCRELDEFINESBYTYPE('0RDT000000000000000002',$,$,$,(#10),#22);
ENDSEC;
END-ISO-10303-21;
`;

function only(readout: ReturnType<typeof readModelComplete>, type: string): FullObject {
  const objects = readout.byType.get(type);
  if (objects?.length !== 1) throw new Error(`${type}: ${objects?.length ?? 0} objects`);
  return objects[0] as FullObject;
}

function value(object: FullObject, key: string): FullValue | undefined {
  return object.values.find((v) => v.key === key);
}

describe('readModelComplete — IFC4', () => {
  const model = parseSpf(COMPLETE_IFC4);
  const readout = readModelComplete(model);
  const door = only(readout, 'IFCDOOR');

  it('inherits the type object’s own HasPropertySets; the element’s value wins', () => {
    expect(value(door, 'pset:Pset_DoorCommon.FireRating')).toMatchObject({ value: 'T30-RS', origin: 'eigenschaft' });
    expect(value(door, 'pset:Pset_DoorCommon.AcousticRating')).toMatchObject({ value: '32 dB', origin: 'typ' });
    expect(value(door, 'pset:Hersteller.Breite')).toMatchObject({
      value: 0.885,
      unit: 'm',
      raw: 885,
      measure: 'IfcLengthMeasure',
      origin: 'typ',
    });
    // The type object lists them as its own.
    const type = only(readout, 'IFCDOORTYPE');
    expect(value(type, 'pset:Pset_DoorCommon.FireRating')).toMatchObject({ value: 'T30', origin: 'eigenschaft' });
  });

  it('flattens a complex property as Set.Complex.Name', () => {
    expect(value(door, 'pset:Hersteller.Zarge.Material')).toMatchObject({ set: 'Hersteller', name: 'Zarge.Material', value: 'Stahl' });
    expect(value(door, 'pset:Hersteller.Zarge.Tiefe')?.value).toBe(0.125);
  });

  it('keeps numbers exact, the file’s number beside a scaled one, and a declared unit unconverted', () => {
    expect(value(door, 'attr:OverallWidth')).toMatchObject({ value: 0.885, raw: 885, unit: 'm' });
    expect(value(door, 'qto:Qto_DoorBaseQuantities.Area')).toMatchObject({ value: 1.889475, unit: 'm²', raw: 1889475 });
    expect(value(door, 'qto:Qto_DoorBaseQuantities.GrossWeight')).toMatchObject({
      value: 42.5,
      unit: null,
      measure: 'IfcQuantityWeight',
      raw: null,
    });
    expect(value(door, 'pset:Pset_DoorCommon.Masse')).toMatchObject({ value: 42.5, unit: null, measure: 'IFCMASSMEASURE' });
    expect(value(door, 'pset:Pset_DoorCommon.Spaltmass')).toMatchObject({ value: 4, unit: null, raw: null });
    expect(value(door, 'pset:Pset_DoorCommon.Leer')).toMatchObject({ value: null });
    expect(readout.stats.ownUnit).toBe(1);
    expect(readout.stats.emptyProperties).toBe(1);
  });

  it('reads the relations: classification, group, whole, host', () => {
    expect(value(door, 'ctx:klassifikation')?.value).toBe('DIN 276: 344 Innentueren / Uniclass: Ss_25 Doors');
    expect(value(door, 'ctx:gruppe')?.value).toBe('Brandschutz (IfcSystem)');
    expect(value(door, 'ctx:eingebaut_in')?.value).toBe('Wand 1 (IfcWall)');
    expect(value(door, 'ctx:typ')?.value).toBe('Typ T30');
    expect(value(door, 'ctx:geschoss')?.value).toBe('EG');
    expect(value(only(readout, 'IFCOPENINGELEMENT'), 'ctx:oeffnung_in')?.value).toBe('Wand 1 (IfcWall)');
    expect(value(only(readout, 'IFCSTAIRFLIGHT'), 'ctx:teil_von')?.value).toBe('Treppe 1 (IfcStair)');
    expect(value(only(readout, 'IFCWALL'), 'ctx:gruppe')?.value).toBe('Brandschutz (IfcSystem)');
  });

  it('names only certain attributes; the rest is „Attribut n (ohne Namen)“, numbers unscaled', () => {
    expect(value(door, 'attr:Attribut 11 (ohne Namen)')?.value).toBe('DOOR');
    const flight = only(readout, 'IFCSTAIRFLIGHT');
    expect(value(flight, 'attr:Attribut 11 (ohne Namen)')).toMatchObject({ value: 175, unit: null, raw: null });
    const storey = only(readout, 'IFCBUILDINGSTOREY');
    expect(value(storey, 'attr:Elevation')).toMatchObject({ value: 3, unit: 'm', raw: 3000 });
    expect(value(storey, 'attr:LongName')?.value).toBe('Erdgeschoss');
    expect(value(only(readout, 'IFCBUILDING'), 'attr:ElevationOfRefHeight')?.value).toBe(0.5);
    const project = only(readout, 'IFCPROJECT');
    expect(value(project, 'attr:Phase')?.value).toBe('Entwurf');
    // RepresentationContexts and UnitsInContext are references, OwnerHistory too: no values.
    expect(project.values.map((v) => v.key)).toEqual([
      'attr:GlobalId',
      'attr:Name',
      'attr:LongName',
      'attr:Phase',
    ]);
    const type = only(readout, 'IFCDOORTYPE');
    expect(value(type, 'attr:ApplicableOccurrence')?.value).toBe('IfcDoor');
    expect(value(type, 'attr:ObjectType')).toBeUndefined();
    expect(value(type, 'attr:Tag')?.value).toBe('DT1');
    expect(value(type, 'attr:ElementType')?.value).toBe('Drehtuer');
  });

  it('counts what it could not write', () => {
    const { stats } = readout;
    expect([...(stats.unreadKinds.get('IFCPROPERTYTABLEVALUE') ?? [])]).toEqual([55]);
    expect(stats.orphanSets.map((s) => s.name)).toEqual(['Pset_Verwaist']);
    expect(stats.propertiesInFile.get('IFCPROPERTYSINGLEVALUE')).toBe(10);
    // 9 single values reach the door or its type; the orphan's does not.
    expect([...stats.propertiesWritten].filter((id) => model.entities.get(id)?.type === 'IFCPROPERTYSINGLEVALUE')).toHaveLength(9);
    expect(stats.propertiesWritten.has(43)).toBe(true);
    expect(stats.quantitiesWritten.size).toBe(2);
    expect(stats.descriptions).toBe(1);
    expect(stats.relations.get('IFCRELNESTS')).toEqual({ count: 1, read: false });
    expect(stats.relations.get('IFCRELFILLSELEMENT')).toEqual({ count: 1, read: true });
    expect(stats.geometry.get('IFCCARTESIANPOINT')).toBe(1);
    expect(stats.other.get('IFCSIUNIT')).toBe(1);
  });

  it('leaves the shared reader alone: readElements() still ignores HasPropertySets and the typed set', () => {
    const [read] = readElements(model, 'IFCDOOR');
    expect(read?.values.get('pset:Pset_DoorCommon.FireRating')).toBe('T30-RS');
    expect(read?.values.has('pset:Hersteller.Breite')).toBe(false);
    expect(read?.values.has('pset:Pset_DoorCommon.AcousticRating')).toBe(false);
    expect(read?.values.has('qto:Qto_DoorBaseQuantities.Area')).toBe(false);
    expect(read?.values.has('ctx:klassifikation')).toBe(false);
  });
});

describe('readModelComplete — IFC2x3', () => {
  it('reads a door style’s own property sets and its Tag, but no ElementType', () => {
    const model = parseSpf(COMPLETE_IFC2X3);
    const readout = readModelComplete(model);
    const door = only(readout, 'IFCDOOR');
    expect(value(door, 'pset:Pset_DoorCommon.FireRating')).toMatchObject({ value: 'T90', origin: 'typ' });
    expect(value(door, 'attr:OverallHeight')).toMatchObject({ value: 2.135, raw: null });
    const style = only(readout, 'IFCDOORSTYLE');
    expect(value(style, 'attr:Tag')?.value).toBe('S1');
    expect(value(style, 'attr:ElementType')).toBeUndefined();
    expect(value(style, 'attr:Attribut 9 (ohne Namen)')?.value).toBe('SINGLE_SWING_LEFT');
    // The shared reader: unchanged, the style's own set is not read there.
    expect(readElements(model, 'IFCDOOR')[0]?.values.has('pset:Pset_DoorCommon.FireRating')).toBe(false);
  });
});

describe('namedAttributesOf', () => {
  it('names Tag on product types only and ElementType on element types only', () => {
    const names = (type: string) => namedAttributesOf(type).map((a) => `${a.index}:${a.name}`);
    expect(names('IFCWALLTYPE')).toEqual(['0:GlobalId', '2:Name', '3:Description', '4:ApplicableOccurrence', '7:Tag', '8:ElementType']);
    expect(names('IFCWINDOWSTYLE')).toEqual(['0:GlobalId', '2:Name', '3:Description', '4:ApplicableOccurrence', '7:Tag']);
    expect(names('IFCTASKTYPE')).toEqual(['0:GlobalId', '2:Name', '3:Description', '4:ApplicableOccurrence']);
    expect(names('IFCLABORRESOURCETYPE')).not.toContain('7:Tag');
    expect(names('IFCBUILDINGSTOREY')).toContain('9:Elevation');
    expect(names('IFCSPACE')).not.toContain('9:PredefinedType');
  });

  it('names Tag at 7 only on an IfcElement, never on a port, a proxy, a group or an unknown class', () => {
    const tag = (type: string) => namedAttributesOf(type).some((a) => a.index === 7 && a.name === 'Tag');
    expect(tag('IFCDOOR')).toBe(true);
    expect(tag('IFCOPENINGELEMENT')).toBe(true);
    expect(tag('IFCBUILDINGELEMENTPROXY')).toBe(true);
    expect(tag('IFCDISTRIBUTIONPORT')).toBe(false);
    expect(tag('IFCPROXY')).toBe(false);
    expect(tag('IFCSYSTEM')).toBe(false);
    expect(tag('IFCSPATIALZONE')).toBe(false);
    expect(tag('IFCERFUNDENESELEMENT')).toBe(false);
  });
});
