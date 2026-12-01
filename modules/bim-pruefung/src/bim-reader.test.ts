import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHECK_MODEL_IFC } from './fixtures/check-model.js';
import { checkModelOf } from './model.js';
import { checkValue } from './check.js';
import { exampleRuleSets, type RuleSet } from './rule-set.js';

const SONNENHOF = readFileSync(
  new URL('../../../beispiele/Modell_Sonnenhof_Ausschnitt.ifc', import.meta.url),
  'utf8',
);
const [reason] = exampleRuleSets() as [RuleSet];

describe('the check reads through modules/bim (decision 0024)', () => {
  const model = checkModelOf(CHECK_MODEL_IFC, 'Pruefmuster.ifc');

  it('exact values keep the measure type; zahl() maps them onto the five kinds', () => {
    expect(model.exakt(401, 'eig:Pset_Kranhafen.ClearWidth')).toMatchObject({
      value: 0.885,
      measureLabel: 'IfcPositiveLengthMeasure',
    });
    expect(model.zahl(401, 'attr:OverallWidth')).toEqual({ wert: 0.885, art: 'laenge' });
  });

  it('containment comes from the relations', () => {
    expect(model.lage(400)).toMatchObject({ kind: 'storey', storey: 'EG' });
    expect(model.lage(103)).toBeNull();
  });

  it('classifications keep their origin', () => {
    expect(model.klassifikationen(401)).toEqual([
      { system: 'Bauteilkatalog Kranhafen', kennung: '344.A', name: 'Innentuer', von: 'typ' },
    ]);
  });
});

describe('GlobalIds with 23 characters (Sonnenhof)', () => {
  const model = checkModelOf(SONNENHOF, 'Modell_Sonnenhof_Ausschnitt.ifc');

  it('checks the doors instead of dropping them, and says why the id is wrong', () => {
    expect(model.klassen()).toContain('IFCDOOR');
    const report = checkValue(reason, model);
    const invalid = report.ergebnisse.filter(
      (e) => e.regelId === 'konsistenz' && e.text === 'GlobalId ungültig (23 statt 22 Zeichen)',
    );
    expect(invalid.length).toBeGreaterThanOrEqual(5);
    expect(invalid.every((e) => e.befund === 'abweichend' && e.belege.length > 0)).toBe(true);
    expect(report.modellHinweise?.[0]).toContain('23 statt 22 Zeichen');
  });

  it('a valid model carries no model note', () => {
    expect(checkValue(reason, checkModelOf(CHECK_MODEL_IFC)).modellHinweise).toBeUndefined();
  });
});
