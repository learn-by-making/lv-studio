import { parseSpf } from '@lv-studio/bim';
import type { ConfirmableValue } from '@lv-studio/module-api';
import { describe, expect, it } from 'vitest';
import {
  constructionTimePerTrade,
  facadesFromIfc,
  facadesFromList,
  proposeScaffolding,
  defaultScaffoldingRules,
} from './index.js';
import { demoProcesses, ifcText, KRANHAFEN_BZP, KRANHAFEN_IFC } from './test-helpers.js';

const planner = (c: ConfirmableValue, value: number, unit = c.unit): ConfirmableValue => ({
  ...c,
  value,
  unit,
  source: 'planer',
  confirmed: true,
});

const SMALL = `ISO-10303-21;
HEADER;
FILE_DESCRIPTION((''),'2;1');
FILE_NAME('t.ifc','',(''),(''),'','','');
FILE_SCHEMA(('IFC4'));
ENDSEC;
DATA;
#1=IFCSIUNIT(*,.LENGTHUNIT.,.MILLI.,.METRE.);
#10=IFCWALL('0WAL000000000000000001',$,'Wand Ost',$,$,$,$,$,$);
#11=IFCPROPERTYSINGLEVALUE('IsExternal',$,IFCBOOLEAN(.T.),$);
#12=IFCPROPERTYSET('0PSE000000000000000001',$,'Pset_WallCommon',$,(#11));
#13=IFCRELDEFINESBYPROPERTIES('0REL000000000000000001',$,$,$,(#10,#30),#12);
#14=IFCQUANTITYLENGTH('Length',$,$,12000.,$);
#15=IFCQUANTITYLENGTH('Height',$,$,6500.,$);
#16=IFCELEMENTQUANTITY('0QTO000000000000000001',$,'Qto_WallBaseQuantities',$,$,(#14,#15));
#17=IFCRELDEFINESBYPROPERTIES('0REL000000000000000002',$,$,$,(#10),#16);
#20=IFCWALLSTANDARDCASE('0WAL000000000000000002',$,'Wand ohne Pset',$,$,$,$,$,$);
#30=IFCWALL('0WAL000000000000000003',$,'Wand Nord',$,$,$,$,$,$);
#31=IFCQUANTITYLENGTH('Length',$,$,8000.,$);
#32=IFCELEMENTQUANTITY('0QTO000000000000000002',$,'Qto_WallBaseQuantities',$,$,(#31));
#33=IFCRELDEFINESBYPROPERTIES('0REL000000000000000003',$,$,$,(#30),#32);
ENDSEC;
END-ISO-10303-21;
`;

describe('Gerüst: Fassadenflächen from the model, exact values only', () => {
  it('Kranhafen 05.10.: 16 external walls with base quantities — Length × Height per wall', () => {
    const f = facadesFromIfc(parseSpf(ifcText(KRANHAFEN_IFC)));
    expect(f).toMatchObject({ waende: 25, extern: 16, nichtExtern: 9 });
    expect(f.ohneKennzeichen).toEqual([]);
    expect(f.ohneMengen).toEqual([]);
    expect(f.fassaden).toHaveLength(16);
    expect(f.fassaden[0]).toMatchObject({ laenge: 49.02, hoehe: 4.9 });
    expect(f.fassaden[0]?.fassade).toContain('Außenwand Süd (EG)');
    // Per storey 2 × 49,02 + 2 × 20,00 = 138,04 m, heights 4,9 + 3,6 + 3,6 + 3,3 = 15,4 m.
    const r = proposeScaffolding({ gewerk: 'Fassade', fassaden: f.fassaden });
    expect(r.gesamtflaeche).toBe(2125.82);
    expect(r.proposals[0]?.quantity).toBe(2125.82);
    expect(r.proposals[0]?.mengeFehlt).toBeFalsy();
    expect(r.proposals[0]?.skipped).toHaveLength(0);
  });

  it('a millimetre model is scaled; a wall without the flag is named; one quantity missing is named', () => {
    const f = facadesFromIfc(parseSpf(SMALL));
    expect(f.waende).toBe(3);
    expect(f.ohneKennzeichen).toEqual(['Wand ohne Pset [0WAL000000000000000002]']);
    expect(f.fassaden.find((x) => x.fassade.startsWith('Wand Ost'))).toMatchObject({
      laenge: 12,
      hoehe: 6.5,
    });
    expect(f.ohneMengen).toEqual([
      'Wand Nord [0WAL000000000000000003]: ohne Qto_WallBaseQuantities.Height',
    ]);
  });
});

describe('Gerüst: Fläche, Zuschläge, Vorhaltung', () => {
  const list = facadesFromList([
    { fassade: 'Nord', laenge: 48, hoehe: 18.5 },
    { fassade: 'Süd', laenge: 48, hoehe: 18.5 },
    { fassade: 'Ost', laenge: 20, hoehe: null },
  ]);

  it('ships every factor empty and unconfirmed — nothing pre-filled as normative', () => {
    const r = defaultScaffoldingRules();
    for (const v of Object.values(r)) {
      expect(v.value).toBeNull();
      expect(v.confirmed).toBe(false);
      expect(v.source).toBe('vorbelegt');
    }
  });

  it('without factors: Σ Länge × Höhe, the factors listed as not applied', () => {
    const r = proposeScaffolding({ gewerk: 'Fassade', fassaden: list });
    expect(r.gesamtflaeche).toBe(1776);
    expect(r.nichtAngewendet).toHaveLength(3);
    expect(r.proposals[0]?.formula).toContain('Nicht angewendet');
    expect(r.proposals[0]?.skipped).toEqual(['Ost: Höhe fehlt — keine Fläche']);
    expect(r.warnings.some((w) => w.kind === 'geruest-fassade-ohne-mass')).toBe(true);
  });

  it('breaks the area down per façade, each row about a component (bauteil), never a room', () => {
    const r = proposeScaffolding({ gewerk: 'Fassade', fassaden: list });
    const rows = r.proposals[0]?.contributions ?? [];
    expect(rows.map((c) => [c.subjectKind, c.roomName, c.quantity])).toEqual([
      ['bauteil', 'Nord', 888],
      ['bauteil', 'Süd', 888],
    ]);
    // The façade without a height has no row; the rows add up to the quantity.
    expect(rows.reduce((s, c) => s + c.quantity, 0)).toBe(r.gesamtflaeche);
  });

  it('with the planner’s Zuschläge: (L + 2a + 2ü) × (H + ü oben), each named in the formula', () => {
    const s = defaultScaffoldingRules();
    const rules = {
      ...s,
      wandabstand: planner(s.wandabstand, 0.3),
      ueberstandSeitlich: planner(s.ueberstandSeitlich, 0.5),
      ueberstandOben: planner(s.ueberstandOben, 1),
    };
    const r = proposeScaffolding({ gewerk: 'Fassade', fassaden: list, regeln: rules });
    // (48 + 0,6 + 1,0) × (18,5 + 1) = 49,6 × 19,5 = 967,2 per side
    expect(r.flaechen[0]?.flaeche).toBe(967.2);
    expect(r.gesamtflaeche).toBe(1934.4);
    expect(r.proposals[0]?.formula).toContain('2 × 0,3 m Wandabstand (projekt, bestätigt)');
    expect(r.proposals[0]?.formula).toContain('1 m Überstand oben');
    expect(r.nichtAngewendet).toEqual([]);
  });

  it('a factor in another unit is not applied', () => {
    const s = defaultScaffoldingRules();
    const r = proposeScaffolding({
      gewerk: 'Fassade',
      fassaden: list,
      regeln: { ...s, wandabstand: planner(s.wandabstand, 30, 'cm') },
    });
    expect(r.gesamtflaeche).toBe(1776);
    expect(r.nichtAngewendet[0]).toContain('Einheit „cm“ statt „m“');
  });

  it('Vorhaltung = Fläche × (Standzeit − Grundstandzeit), Standzeit from the Kranhafen Bauzeitenplan', () => {
    const facade = constructionTimePerTrade(demoProcesses(KRANHAFEN_BZP), ['Fassade']).bauzeiten[0];
    expect(facade?.kalendertage).toBe(117);
    const s = defaultScaffoldingRules();
    const r = proposeScaffolding({
      gewerk: 'Fassade',
      fassaden: list,
      bauzeit: facade ?? null,
      regeln: { ...s, grundstandzeit: planner(s.grundstandzeit, 4) },
    });
    const v = r.proposals.find((p) => p.key.endsWith(':vorhaltung'));
    // 117 KT ÷ 7 = 16,71 Wo; 16,71 − 4 = 12,71; 1776 × 12,71
    expect(v).toMatchObject({ unit: 'm²Wo', quantity: 22572.96 });
    expect(v?.formula).toContain('Grundstandzeit 4 Wo');
    expect(v?.formula).toContain('15.11.2027–10.03.2028');
  });

  it('no Grundstandzeit → Vorhaltung without quantity; within it → no position', () => {
    const without = proposeScaffolding({ gewerk: 'Fassade', fassaden: list, standzeitWochen: 10 });
    const v = without.proposals.find((p) => p.key.endsWith(':vorhaltung'));
    expect(v?.mengeFehlt).toBe(true);
    expect(without.fehlend.map((f) => f.feld)).toEqual(['grundstandzeit']);
    const s = defaultScaffoldingRules();
    const short = proposeScaffolding({
      gewerk: 'Fassade',
      fassaden: list,
      standzeitWochen: 3,
      regeln: { ...s, grundstandzeit: planner(s.grundstandzeit, 4) },
    });
    expect(short.proposals.some((p) => p.key.endsWith(':vorhaltung'))).toBe(false);
    expect(short.warnings.some((w) => w.kind === 'geruest-keine-vorhaltung')).toBe(true);
  });

  it('Gerüst- and Breitenklasse appear only when the planner set them, with the citation', () => {
    const empty = proposeScaffolding({ gewerk: 'Fassade', fassaden: list });
    expect(empty.proposals[0]?.longText).toBe('[Text vom Büro]');
    expect(empty.warnings.find((w) => w.kind === 'geruest-zeile-weggelassen')?.text).toContain(
      'Gerüstklasse, Breitenklasse, Grundstandzeit',
    );
    const s = defaultScaffoldingRules();
    const isSet = proposeScaffolding({
      gewerk: 'Fassade',
      fassaden: list,
      regeln: {
        ...s,
        geruestklasse: {
          ...s.geruestklasse,
          value: '4',
          source: 'planer',
          reference: 'Norm X',
          clause: 'Abschnitt 1',
          edition: '2020-01',
        },
        breitenklasse: { ...s.breitenklasse, value: 'W09', source: 'planer' },
      },
    });
    const text = isSet.proposals[0]?.longText ?? '';
    expect(text).toContain('Gerüstklasse: 4 (projekt; Norm X, Abschnitt 1, Ausgabe 2020-01)');
    expect(text).toContain('Breitenklasse: W09 (projekt)');
  });
});
