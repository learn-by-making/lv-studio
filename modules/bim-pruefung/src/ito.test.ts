import { DEMO_IFC, elementTable } from '@lv-studio/bim';
import { describe, expect, it } from 'vitest';
import { CHECK_MODEL_IFC } from './fixtures/check-model.js';
import { evaluation, type ItoDefinition, sumText } from './ito.js';
import { checkModelOf } from './model.js';
import { exampleRuleSets } from './rule-set.js';

const FLOORING = 'pset:Pset_SpaceCoveringRequirements.FloorCovering';
const AREA = 'qto:Qto_SpaceBaseQuantities.NetFloorArea';

describe('Informationsauswertung', () => {
  it('produces exactly the list elementTable gives adoptElementList', () => {
    const model = checkModelOf(DEMO_IFC, 'Beispiel_Buerohaus.ifc');
    const definition: ItoDefinition = {
      id: 't',
      name: 'Türen',
      klasse: 'IFCDOOR',
      spalten: ['attr:Name', 'attr:OverallWidth', 'pset:Pset_DoorCommon.FireRating'],
      auswahl: [{ field: 'ctx:material', operator: 'enthaelt', values: ['Holz'] }],
    };
    const result = evaluation(definition, model);
    const direct = elementTable(model.spf, 'IFCDOOR', definition.spalten, {
      fileName: 'Beispiel_Buerohaus.ifc',
      filters: definition.auswahl,
    });
    expect(result.liste.table).toEqual(direct.table);
    expect(result.liste.note).toBe(direct.note);
    expect(result.listenName).toBe(
      `Beispiel_Buerohaus.ifc · IfcDoor · ${direct.selection.sentence}`,
    );
  });

  it('proposes a grouping with exact sums and names elements without a value', () => {
    const model = checkModelOf(CHECK_MODEL_IFC, 'Pruefmuster.ifc');
    const definition = exampleRuleSets()[1]?.auswertungen?.[0] as ItoDefinition;
    const result = evaluation(definition, model);
    expect(result.groupBy).toEqual(['FloorCovering']);
    const by = Object.fromEntries(
      result.gruppen.map((g) => [
        g.werte.FloorCovering || 'ohne Angabe',
        sumText(g, result.summeEinheit),
      ]),
    );
    expect(by).toEqual({
      Naturstein: '22,00 m²',
      'Estrich geschliffen': '80,00 m²',
      'ohne Angabe': '12,50 m²',
    });
    // The Lager has neither covering nor area: named, not counted as zero.
    expect(result.probleme.join(' ')).toContain(
      'ohne Qto_SpaceBaseQuantities.NetFloorArea in Gruppe ohne Angabe: 1KSK000000000000000E04',
    );
    expect(result.probleme.join(' ')).toContain('nur in 2 von 4');
  });

  it('a grouping field that is not a column is added, and said so', () => {
    const model = checkModelOf(CHECK_MODEL_IFC, 'Pruefmuster.ifc');
    const result = evaluation(
      {
        id: 'x',
        name: 'x',
        klasse: 'IFCSPACE',
        spalten: ['attr:Name', AREA],
        gruppierung: [FLOORING],
      },
      model,
    );
    expect(result.liste.table.header).toEqual(['Name', 'NetFloorArea', 'FloorCovering']);
    expect(result.probleme[0]).toContain('als Spalte ergänzt');
  });

  it('a column the model does not have stays empty and is reported', () => {
    const model = checkModelOf(CHECK_MODEL_IFC, 'Pruefmuster.ifc');
    const result = evaluation(
      {
        id: 'x',
        name: 'x',
        klasse: 'IFCDOOR',
        spalten: ['attr:Name', 'pset:Pset_DoorCommon.AcousticRating'],
      },
      model,
    );
    expect(result.liste.table.rows.every((row) => row[1] === '')).toBe(true);
    expect(result.probleme.join(' ')).toContain('in keinem IfcDoor');
  });
});

describe('TGA lengths (shipped example set)', () => {
  // Fictional IFC4 excerpt: two ducts of one size, one riser pipe, a cable tray without length.
  const TGA_IFC = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION(('ViewDefinition [ReferenceView]'),'2;1');
FILE_NAME('TGA_Auszug.ifc','2026-10-28T00:00:00',('lv-studio'),('lv-studio'),'lv-studio','lv-studio','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,$,.METRE.);
#2=IFCUNITASSIGNMENT((#1));
#3=IFCPROJECT('0TGA000000000000000001',$,'TGA',$,$,$,$,$,#2);
#10=IFCDUCTSEGMENT('1TGA000000000000000D01',$,'Luftkanal 800 x 400',$,$,$,$,$,.RIGIDSEGMENT.);
#11=IFCDUCTSEGMENT('1TGA000000000000000D02',$,'Luftkanal 800 x 400',$,$,$,$,$,.RIGIDSEGMENT.);
#12=IFCQUANTITYLENGTH('Length',$,$,12.5,$);
#13=IFCELEMENTQUANTITY('2TGA000000000000000001',$,'Qto_DuctSegmentBaseQuantities',$,$,(#12));
#14=IFCRELDEFINESBYPROPERTIES('2TGA000000000000000002',$,$,$,(#10),#13);
#15=IFCQUANTITYLENGTH('Length',$,$,7.25,$);
#16=IFCELEMENTQUANTITY('2TGA000000000000000003',$,'Qto_DuctSegmentBaseQuantities',$,$,(#15));
#17=IFCRELDEFINESBYPROPERTIES('2TGA000000000000000004',$,$,$,(#11),#16);
#20=IFCPIPESEGMENT('1TGA000000000000000P01',$,'Steigleitung DN 50',$,$,$,$,$,.RIGIDSEGMENT.);
#21=IFCQUANTITYLENGTH('Length',$,$,11.4,$);
#22=IFCELEMENTQUANTITY('2TGA000000000000000005',$,'Qto_PipeSegmentBaseQuantities',$,$,(#21));
#23=IFCRELDEFINESBYPROPERTIES('2TGA000000000000000006',$,$,$,(#20),#22);
#30=IFCCABLECARRIERSEGMENT('1TGA000000000000000K01',$,'Kabelrinne 300',$,$,$,$,$,.CABLETRAYSEGMENT.);
ENDSEC;
END-ISO-10303-21;
`;
  const sentence = exampleRuleSets().find((s) => s.name === 'Mengenermittlung TGA-Längen');

  it('sums duct lengths per designation', () => {
    const model = checkModelOf(TGA_IFC, 'TGA_Auszug.ifc');
    const channel = sentence?.auswertungen?.find((a) => a.klasse === 'IFCDUCTSEGMENT') as ItoDefinition;
    const result = evaluation(channel, model);
    expect(
      result.gruppen.map((g) => [g.werte.Name, sumText(g, result.summeEinheit)]),
    ).toEqual([['Luftkanal 800 x 400', '19,75 m']]);
  });

  it('counts a vertical riser with its length', () => {
    const model = checkModelOf(TGA_IFC, 'TGA_Auszug.ifc');
    const pipe = sentence?.auswertungen?.find((a) => a.klasse === 'IFCPIPESEGMENT') as ItoDefinition;
    const result = evaluation(pipe, model);
    expect(sumText(result.gruppen[0]!, result.summeEinheit)).toBe('11,40 m');
  });

  it('names a segment without a length instead of counting it as 0', () => {
    const model = checkModelOf(TGA_IFC, 'TGA_Auszug.ifc');
    const gutter = sentence?.auswertungen?.find(
      (a) => a.klasse === 'IFCCABLECARRIERSEGMENT',
    ) as ItoDefinition;
    const result = evaluation(gutter, model);
    expect(result.probleme).toContain(
      '1 Element(e) ohne Qto_CableCarrierSegmentBaseQuantities.Length in Gruppe Kabelrinne 300: Kabelrinne 300 — nicht mitgezählt.',
    );
  });
});
