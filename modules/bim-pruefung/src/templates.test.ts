import { DEMO_IFC } from '@lv-studio/bim';
import { describe, expect, it } from 'vitest';
import { CHECK_MODEL_IFC } from './fixtures/check-model.js';
import { checkModelOf } from './model.js';
import type { RuleInstance, RuleParameter } from './types.js';
import { RULE_TEMPLATES, type RuleTemplateAnswer } from './templates.js';

const rule = (parameter: RuleParameter, id = 'r'): RuleInstance => ({
  id,
  titel: id,
  schwere: 'mittel',
  aktiv: true,
  parameter,
});

function run(parameter: RuleParameter, ifc = CHECK_MODEL_IFC, previousIfc?: string) {
  const model = checkModelOf(ifc, 'Pruefmuster.ifc');
  const previousValue = previousIfc ? checkModelOf(previousIfc, 'Pruefmuster_alt.ifc') : undefined;
  return RULE_TEMPLATES[parameter.vorlage].pruefe(rule(parameter), { modell: model, vorher: previousValue });
}

function ran(answer: RuleTemplateAnswer) {
  if (!answer.lief) throw new Error(`nicht gelaufen: ${answer.grund}`);
  return answer;
}

const DOOR_FIRE = 'pset:Pset_DoorCommon.FireRating';

describe('Eigenschaft vorhanden', () => {
  it('reports an absent property as „fehlt", with the element and no value', () => {
    const { ergebnisse: results } = ran(
      run({ vorlage: 'eigenschaft', klassen: ['IFCDOOR'], feld: DOOR_FIRE }),
    );
    const t02 = results.find((e) => e.element.name === 'T-E02');
    expect(t02?.befund).toBe('fehlt');
    expect(t02?.wert).toBeNull();
    expect(t02?.belege.find((b) => b.label === 'GlobalId')?.value).toBe('4KSK000000000000000002');
    expect(t02?.belege.find((b) => b.label === 'Gefunden')?.value).toBe('kein Wert');
    expect(results.some((e) => e.element.name === 'T-E01')).toBe(false);
  });

  it('every finding carries evidence', () => {
    for (const template of ['eigenschaft'] as const) {
      const { ergebnisse: results } = ran(
        run({ vorlage: template, klassen: ['IFCDOOR', 'IFCSPACE'], feld: 'attr:Name' }),
      );
      expect(results.length).toBeGreaterThan(0);
      for (const e of results) expect(e.belege.length).toBeGreaterThan(0);
    }
  });

  it('„nicht vorhanden" reports a present value', () => {
    const { ergebnisse: results } = ran(
      run({
        vorlage: 'eigenschaft',
        klassen: ['IFCDOOR'],
        feld: DOOR_FIRE,
        erwartung: 'nichtVorhanden',
      }),
    );
    expect(results.map((e) => [e.element.name, e.befund, e.wert])).toEqual([
      ['T-E01', 'vorhanden', 'T30'],
    ]);
  });

  it('applies criteria through selectElements and counts what they excluded', () => {
    const { ergebnisse: results, anwendung: application } = ran(
      run({
        vorlage: 'eigenschaft',
        klassen: ['IFCDOOR'],
        feld: DOOR_FIRE,
        auswahl: [{ field: 'attr:Name', operator: 'ist', values: ['T-E02'] }],
      }),
    );
    expect(results.map((e) => e.element.name)).toEqual(['T-E02']);
    expect(application).toMatchObject({ gesamt: 3, geprueft: 1, ausgeschlossen: 1, unklar: 1 });
    expect(application.auswahl).toBe('Name ist T-E02');
  });

  it('an element the criterion cannot judge is left out unless „mitUnklaren"', () => {
    const base = {
      vorlage: 'eigenschaft' as const,
      klassen: ['IFCDOOR'],
      feld: 'attr:Tag',
      auswahl: [{ field: 'attr:Name', operator: 'enthaelt' as const, values: ['T-'] }],
    };
    expect(ran(run(base)).ergebnisse).toHaveLength(0);
    const withUnclear = ran(run({ ...base, mitUnklaren: true }));
    expect(withUnclear.anwendung.unklar).toBe(1);
    expect(withUnclear.ergebnisse.map((e) => e.feld)).toEqual(['attr:Tag']);
  });

  it('a class the model does not have is „nicht geprüft", not „nichts gefunden"', () => {
    const answer = run({ vorlage: 'eigenschaft', klassen: ['IFCSTAIR'], feld: 'attr:Name' });
    expect(answer.lief).toBe(false);
    if (!answer.lief) expect(answer.grund).toContain('IfcStair');
  });
});

describe('Werte', () => {
  it('a value outside the list is „abweichend", a missing one „unklar"', () => {
    const { ergebnisse: results } = ran(
      run({
        vorlage: 'werte',
        klassen: ['IFCSPACE'],
        feld: 'pset:Pset_SpaceCoveringRequirements.FloorCovering',
        bedingung: { art: 'liste', werte: ['naturstein'] },
      }),
    );
    const by = Object.fromEntries(results.map((e) => [e.element.globalId, e.befund]));
    expect(by['1KSK000000000000000E01']).toBeUndefined(); // case-insensitive like judge()
    expect(by['1KSK000000000000000E03']).toBe('abweichend');
    expect(by['1KSK000000000000000E02']).toBe('unklar');
    expect(by['1KSK000000000000000E04']).toBe('unklar');
  });

  it('absence can be declared „fehlt" or „erlaubt"', () => {
    const p = {
      vorlage: 'werte' as const,
      klassen: ['IFCSPACE'],
      feld: 'pset:Pset_SpaceCoveringRequirements.FloorCovering',
      bedingung: { art: 'liste' as const, werte: ['Naturstein', 'Estrich geschliffen'] },
    };
    expect(ran(run({ ...p, fehlend: 'fehlt' })).ergebnisse.map((e) => e.befund)).toEqual([
      'fehlt',
      'fehlt',
    ]);
    const allowed = ran(run({ ...p, fehlend: 'erlaubt' }));
    expect(allowed.ergebnisse).toHaveLength(0);
    expect(allowed.hinweise[0]).toContain('2 Element(e)');
  });

  it('checks a pattern, anchored', () => {
    const { ergebnisse: results } = ran(
      run({
        vorlage: 'werte',
        klassen: ['IFCDOOR'],
        feld: 'attr:Tag',
        bedingung: { art: 'muster', muster: 'T-E0' },
      }),
    );
    expect(results.filter((e) => e.befund === 'abweichend')).toHaveLength(2);
  });

  it('an unreadable pattern is not run', () => {
    const answer = run({
      vorlage: 'werte',
      klassen: ['IFCDOOR'],
      feld: 'attr:Tag',
      bedingung: { art: 'muster', muster: '(' },
    });
    expect(answer.lief).toBe(false);
  });

  it('compares the exact number, not the rounded table value', () => {
    // 0,885 m reads „0,89" in the table; against 0,89 m it must fall short.
    const { ergebnisse: results } = ran(
      run({
        vorlage: 'werte',
        klassen: ['IFCDOOR'],
        feld: 'attr:OverallWidth',
        bedingung: { art: 'bereich', min: 0.89, einheit: 'm' },
      }),
    );
    expect(results.map((e) => e.wert)).toEqual(['0,885 m', '0,885 m']);
  });

  it('converts the rule unit (mm) and accepts the boundary value', () => {
    const { ergebnisse: results } = ran(
      run({
        vorlage: 'werte',
        klassen: ['IFCDOOR'],
        feld: 'attr:OverallWidth',
        bedingung: { art: 'bereich', min: 885, max: 1010, einheit: 'mm' },
      }),
    );
    expect(results).toHaveLength(0);
  });

  it('a millimetre model is compared in metres', () => {
    const { ergebnisse: results } = ran(
      run(
        {
          vorlage: 'werte',
          klassen: ['IFCDOOR'],
          feld: 'attr:OverallWidth',
          bedingung: { art: 'bereich', min: 1.05, einheit: 'm' },
        },
        DEMO_IFC,
      ),
    );
    expect(results.map((e) => [e.element.name, e.wert])).toEqual([['T-02', '1,01 m']]);
  });

  it('a rule in another unit is not applied (m against an area)', () => {
    const { ergebnisse: results, hinweise: hints } = ran(
      run({
        vorlage: 'werte',
        klassen: ['IFCSPACE'],
        feld: 'qto:Qto_SpaceBaseQuantities.NetFloorArea',
        bedingung: { art: 'bereich', min: 50, einheit: 'm' },
      }),
    );
    expect(results.filter((e) => e.befund === 'abweichend')).toHaveLength(0);
    expect(hints.join(' ')).toContain('andere');
  });

  it('a property with a declared length measure is read as a length', () => {
    const { ergebnisse: results } = ran(
      run({
        vorlage: 'werte',
        klassen: ['IFCDOOR'],
        feld: 'pset:Pset_Kranhafen.ClearWidth',
        bedingung: { art: 'bereich', min: 90, einheit: 'cm' },
        fehlend: 'erlaubt',
      }),
    );
    expect(results.map((e) => e.wert)).toEqual(['88,50 cm']);
  });

  it('bounds without min and max are not run', () => {
    expect(
      run({
        vorlage: 'werte',
        klassen: ['IFCDOOR'],
        feld: 'attr:OverallWidth',
        bedingung: { art: 'bereich', einheit: 'm' },
      }).lief,
    ).toBe(false);
  });
});

describe('Raumprüfung', () => {
  it('reports duplicate numbers on both rooms, naming the other', () => {
    const { ergebnisse: results } = ran(run({ vorlage: 'raum' }));
    const duplicate = results.filter((e) => e.befund === 'doppelt');
    expect(duplicate.map((e) => e.element.name).sort()).toEqual(['E.02', 'E.02']);
    expect(duplicate[0]?.weitere?.[0]?.globalId).toBe(duplicate[1]?.element.globalId);
  });

  it('reports missing number, area, height and storey', () => {
    const { ergebnisse: results } = ran(run({ vorlage: 'raum' }));
    const storeroom = results
      .filter((e) => e.element.globalId === '1KSK000000000000000E04')
      .map((e) => e.text);
    expect(storeroom).toEqual(['Raumnummer fehlt', 'Fläche fehlt', 'Höhe fehlt', 'Raum ohne Geschoss']);
  });

  it('reports declared area against outline area side by side, never merged', () => {
    const { ergebnisse: results } = ran(run({ vorlage: 'raum' }));
    const foyer = results.find((e) => e.befund === 'auffaellig');
    expect(foyer?.element.globalId).toBe('1KSK000000000000000E01');
    expect(foyer?.belege.find((b) => b.label === 'Deklariert')?.value).toContain('22,00 m²');
    expect(foyer?.belege.find((b) => b.label === 'Aus Umriss')?.value).toContain('20,00 m²');
    expect(foyer?.belege.find((b) => b.label === 'Toleranz')?.value).toContain(
      'vom Planer zu bestätigen',
    );
  });

  it('an empty tolerance means the comparison is not applied, and says so', () => {
    const { ergebnisse: results, hinweise: hints } = ran(
      run({
        vorlage: 'raum',
        flaechenToleranz: {
          label: 'x',
          value: null,
          unit: '%',
          source: 'vorbelegt',
          confirmed: false,
        },
      }),
    );
    expect(results.some((e) => e.befund === 'auffaellig')).toBe(false);
    expect(hints[0]).toContain('nicht angewendet');
  });

  it('a room with only an outline area still lacks its declared area', () => {
    const { ergebnisse: results } = ran(run({ vorlage: 'raum' }, DEMO_IFC));
    expect(results.filter((e) => e.element.name === '0.03').map((e) => e.text)).toContain(
      'Fläche fehlt',
    );
    expect(results.some((e) => e.befund === 'auffaellig')).toBe(false); // 0.01 and 0.02 agree
  });
});

describe('Modellkonsistenz', () => {
  it('finds the duplicate GlobalId, the proxy, the door without storey and name', () => {
    const { ergebnisse: results } = ran(run({ vorlage: 'konsistenz' }));
    const texts = results.map((e) => `${e.befund}:${e.element.klasse}`);
    expect(texts.filter((t) => t === 'doppelt:IfcDoor')).toHaveLength(2);
    expect(texts).toContain('auffaellig:IfcBuildingElementProxy');
    expect(results.find((e) => e.befund === 'auffaellig')?.belege).toContainEqual({
      label: 'Proxy-Elemente im Modell',
      value: '1',
    });
    expect(results.filter((e) => e.feld === 'ctx:geschoss')).toHaveLength(1);
    expect(results.filter((e) => e.feld === 'attr:Name')).toHaveLength(1);
  });

  it('an element contained in the building, not a storey, says where it is', () => {
    const ifc = CHECK_MODEL_IFC.replace(
      '(#400,#401,#410,#420,#421),#30)',
      '(#400,#401,#410,#420,#421),#20)',
    );
    const { ergebnisse: results } = ran(
      run(
        { vorlage: 'konsistenz', klassen: ['IFCWALL'], doppelteGlobalId: false, proxies: false },
        ifc,
      ),
    );
    expect(results.map((e) => e.text)).toEqual([
      'Bauteil ohne Geschoss: in IfcBuilding „Kulturspeicher“, nicht in einem Geschoss',
      'Bauteil ohne Geschoss: in IfcBuilding „Kulturspeicher“, nicht in einem Geschoss',
    ]);
  });
});

describe('Klassifikation', () => {
  it('reads references on the element and on its type', () => {
    const walls = ran(
      run({ vorlage: 'klassifikation', klassen: ['IFCWALL'], system: 'Bauteilkatalog Kranhafen' }),
    );
    expect(walls.ergebnisse.map((e) => e.element.name)).toEqual(['IW-01']);
    const doors = ran(run({ vorlage: 'klassifikation', klassen: ['IFCDOOR'] }));
    expect(doors.ergebnisse.some((e) => e.element.name === 'T-E02')).toBe(false); // from IfcDoorType
  });

  it('an identification that does not fit the pattern is „abweichend"', () => {
    const { ergebnisse: results } = ran(
      run({ vorlage: 'klassifikation', klassen: ['IFCWALL'], muster: '340\\..*' }),
    );
    const aw = results.find((e) => e.element.name === 'AW-01');
    expect(aw?.befund).toBe('abweichend');
    expect(aw?.wert).toContain('330.10');
  });
});

describe('Tür- und Fenstermaße', () => {
  it('ships with empty thresholds and then does not run', () => {
    const answer = run({ vorlage: 'lichte', klassen: ['IFCDOOR'] });
    expect(answer.lief).toBe(false);
    if (!answer.lief) expect(answer.grund).toContain('nicht angewendet');
  });

  it('with a planner value it reports doors below it, and says what OverallWidth is', () => {
    const { ergebnisse: results, hinweise: hints } = ran(
      run({
        vorlage: 'lichte',
        klassen: ['IFCDOOR'],
        minBreite: { label: 'Breite', value: 0.9, unit: 'm', source: 'planer', confirmed: true },
      }),
    );
    expect(results.filter((e) => e.befund === 'abweichend').map((e) => e.wert)).toEqual([
      '0,885 m',
      '0,885 m',
    ]);
    expect(hints.join(' ')).toContain('nicht zwingend die lichte');
    expect(hints.join(' ')).toContain('Mindest-Höhe: kein Wert');
  });

  it('a threshold in another unit is not applied', () => {
    const answer = run({
      vorlage: 'lichte',
      klassen: ['IFCDOOR'],
      minBreite: { label: 'Breite', value: 90, unit: 'cm', source: 'planer', confirmed: false },
    });
    expect(answer.lief).toBe(false);
  });
});

describe('Modellvergleich', () => {
  it('without an earlier version it does not run', () => {
    expect(run({ vorlage: 'vergleich' }).lief).toBe(false);
  });

  it('finds new, removed and changed elements by GlobalId', () => {
    const isNew = CHECK_MODEL_IFC.replace("IFCLABEL('Naturstein')", "IFCLABEL('Terrazzo')")
      .replace(/#401=IFCDOOR\([^\n]*\n/, '')
      .replace(
        '#410=IFCBUILDINGELEMENTPROXY',
        "#412=IFCWINDOW('4KSK000000000000000099',$,'F-E01',$,$,$,$,'F-E01',1.5,1.2,.WINDOW.,.SINGLE_PANEL.,$);\n#410=IFCBUILDINGELEMENTPROXY",
      );
    const { ergebnisse: results, hinweise: hints } = ran(run({ vorlage: 'vergleich' }, isNew, CHECK_MODEL_IFC));
    const by = (finding: string) =>
      results.filter((e) => e.befund === finding).map((e) => e.element.name);
    expect(by('neu')).toEqual(['F-E01']);
    expect(by('entfernt')).toEqual(['T-E02']);
    const changed = results.find(
      (e) => e.feld === 'pset:Pset_SpaceCoveringRequirements.FloorCovering',
    );
    expect(changed?.text).toBe(
      'Pset_SpaceCoveringRequirements.FloorCovering geändert: Naturstein → Terrazzo',
    );
    expect(hints[0]).toContain('4KSK000000000000000001'); // duplicate GUID, not compared
  });

  it('a change below the table rounding is still a change', () => {
    const isNew = CHECK_MODEL_IFC.replace("'T-E02',2.01,0.885,", "'T-E02',2.01,0.886,");
    const { ergebnisse: results } = ran(
      run({ vorlage: 'vergleich', felder: ['attr:OverallWidth'] }, isNew, CHECK_MODEL_IFC),
    );
    expect(results.map((e) => e.text)).toEqual(['OverallWidth geändert: 0,885 → 0,886']);
  });
});
