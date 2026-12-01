import { describe, expect, it } from 'vitest';
import { componentFacts } from './component-facts.js';
import { parseSpf } from './spf.js';

/**
 * Fictional IFC4 excerpt: an outer load-bearing wall (flags on the element), an inner wall whose
 * flags sit on its type object, a wall that says nothing, a curtain-wall panel and a sprinkler.
 */
const IFC = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');
FILE_NAME('KG_Auszug.ifc','2026-10-28T00:00:00',('lv-studio'),('lv-studio'),'lv-studio','lv-studio','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);
#2=IFCUNITASSIGNMENT((#1));
#3=IFCPROJECT('0KGF000000000000000001',$,'Auszug',$,$,$,$,$,#2);
#10=IFCWALL('1KGF000000000000000W01',$,'AW 36,5',$,$,$,$,$,.SOLIDWALL.);
#11=IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCBOOLEAN(.T.),$);
#12=IFCPROPERTYSINGLEVALUE('LoadBearing',$,IFCBOOLEAN(.T.),$);
#13=IFCPROPERTYSET('3KGF000000000000000001',$,'Pset_WallCommon',$,(#11,#12));
#14=IFCRELDEFINESBYPROPERTIES('2KGF000000000000000001',$,$,$,(#10),#13);
#20=IFCWALL('1KGF000000000000000W02',$,'IW 11,5',$,$,$,$,$,.PARTITIONING.);
#21=IFCWALLTYPE('1KGF000000000000000T01',$,'IW 11,5',$,$,$,$,$,$,.PARTITIONING.);
#22=IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCBOOLEAN(.F.),$);
#24=IFCPROPERTYSINGLEVALUE('LoadBearing',$,IFCBOOLEAN(.F.),$);
#23=IFCPROPERTYSET('3KGF000000000000000002',$,'Pset_WallCommon',$,(#22,#24));
#25=IFCRELDEFINESBYTYPE('2KGF000000000000000002',$,$,$,(#20),#21);
#26=IFCRELDEFINESBYPROPERTIES('2KGF000000000000000004',$,$,$,(#21),#23);
#30=IFCWALL('1KGF000000000000000W03',$,'Wand ohne Angaben',$,$,$,$,$,$);
#31=IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCLOGICAL(.U.),$);
#32=IFCPROPERTYSET('3KGF000000000000000003',$,'Pset_WallCommon',$,(#31));
#33=IFCRELDEFINESBYPROPERTIES('2KGF000000000000000003',$,$,$,(#30),#32);
#40=IFCPLATE('1KGF000000000000000P01',$,'Paneel',$,$,$,$,$,.CURTAIN_PANEL.);
#50=IFCFIRESUPPRESSIONTERMINAL('1KGF000000000000000S01',$,'Sprinkler',$,$,$,$,$,.SPRINKLER.);
ENDSEC;
END-ISO-10303-21;
`;

describe('bauteilFakten (0054)', () => {
  const f = componentFacts(parseSpf(IFC));

  it('reads class, PredefinedType and the Common flags of an element', () => {
    expect(f.get('1KGF000000000000000W01')).toEqual({
      elementId: '1KGF000000000000000W01',
      ifcKlasse: 'IFCWALL',
      predefinedType: 'SOLIDWALL',
      aussen: true,
      tragend: true,
    });
  });

  it('takes the flags from the type object when the element has none', () => {
    expect(f.get('1KGF000000000000000W02')).toMatchObject({ aussen: false, tragend: false });
  });

  it('a missing or unknown flag is null, never „innen" or „nicht tragend"', () => {
    expect(f.get('1KGF000000000000000W03')).toMatchObject({
      predefinedType: null,
      aussen: null,
      tragend: null,
    });
  });

  it('reads the panel and sprinkler types', () => {
    expect(f.get('1KGF000000000000000P01')?.predefinedType).toBe('CURTAIN_PANEL');
    expect(f.get('1KGF000000000000000S01')).toMatchObject({
      ifcKlasse: 'IFCFIRESUPPRESSIONTERMINAL',
      predefinedType: 'SPRINKLER',
    });
  });
});
