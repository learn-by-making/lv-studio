import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { CHECK_MODEL_IFC } from './fixtures/check-model.js';
import { checkModelOf } from './model.js';
import { withStatus, checkValue, StatusError, setFindingStatus } from './check.js';
import {
  exampleRuleSets,
  RULE_SET_FORMAT,
  type RuleSet,
  ruleSwitch,
} from './rule-set.js';

const SONNENHOF = readFileSync(
  new URL('../../../beispiele/Modell_Sonnenhof_Ausschnitt.ifc', import.meta.url),
  'utf8',
);

const [reason, floor, doors] = exampleRuleSets() as [RuleSet, RuleSet, RuleSet];
const model = () => checkModelOf(CHECK_MODEL_IFC, 'Pruefmuster.ifc');

describe('Prüflauf', () => {
  it('keeps „ran", „notRun" and switched-off rules apart', () => {
    const report = checkValue(reason, model());
    expect(report.ran.map((r) => r.regelId)).toEqual(['konsistenz', 'raeume']);
    expect(report.notRun).toEqual([
      {
        regelId: 'klassifikation-bauteile',
        titel: 'Wände und Decken klassifiziert',
        grund: 'ausgeschaltet',
      },
    ]);
  });

  it('an empty threshold is a rule that did not run, with its reason', () => {
    const report = checkValue(doors, model());
    const dimensions = report.notRun.find((n) => n.regelId === 'tuer-masse');
    expect(dimensions?.grund).toContain('Keine Mindestmaße gesetzt');
  });

  it('groups by rule and severity and counts', () => {
    const report = checkValue(floor, model());
    expect(report.gruppen[0]?.schwere).toBe('kritisch');
    expect(report.zaehler.gesamt).toBe(report.ergebnisse.length);
    const { kritisch: critical, mittel: mean, gering: low } = report.zaehler.nachSchwere;
    expect(critical + mean + low).toBe(report.zaehler.gesamt);
    expect(report.zaehler.nachBefund.doppelt).toBe(2);
    const rooms = report.gruppen.find((g) => g.regelId === 'raeume');
    expect(rooms?.nachBefund.fehlt?.length).toBe(4);
  });

  it('a rule that throws is reported, the others still run', () => {
    const broken: RuleSet = {
      ...reason,
      regeln: [
        {
          id: 'x',
          titel: 'Kaputt',
          schwere: 'gering',
          aktiv: true,
          parameter: {
            vorlage: 'werte',
            klassen: ['IFCDOOR'],
            feld: 'attr:Tag',
            bedingung: null as never,
          },
        },
        ...reason.regeln,
      ],
    };
    const report = checkValue(broken, model());
    expect(report.notRun[0]?.grund).toMatch(/^Fehler beim Prüfen/);
    expect(report.ran.length).toBe(2);
  });

  it('elements sharing a GlobalId do not share a finding key', () => {
    const report = checkValue(doors, model());
    const keys = report.ergebnisse.map((e) => e.schluessel);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('checking changes nothing in the model', () => {
    const m = model();
    const before = JSON.stringify([...m.spf.entities.values()]);
    for (const set of exampleRuleSets()) checkValue(set, m, { vorher: model() });
    expect(JSON.stringify([...m.spf.entities.values()])).toBe(before);
  });

  it('runs on the Sonnenhof example', () => {
    const report = checkValue(floor, checkModelOf(SONNENHOF, 'Modell_Sonnenhof_Ausschnitt.ifc'));
    const rooms = report.ergebnisse.filter((e) => e.regelId === 'raeume');
    // 0.23 Ruheraum carries only an outline: its declared area is missing.
    expect(rooms.map((e) => `${e.element.name}:${e.text}`)).toContain('0.23:Fläche fehlt');
    expect(report.notRun).toEqual([]);
  });

  it('a switched-off rule is a „Schalter": one call, a new set', () => {
    const from = ruleSwitch(floor, 'bodenbelag', false);
    expect(floor.regeln.find((r) => r.id === 'bodenbelag')?.aktiv).toBe(true);
    expect(checkValue(from, model()).notRun.map((n) => n.regelId)).toEqual(['bodenbelag']);
  });

  it('an empty rule set runs and says it checked nothing', () => {
    const report = checkValue(
      {
        format: RULE_SET_FORMAT,
        name: 'leer',
        spur: '',
        beschreibung: '',
        herkunft: 'planer',
        regeln: [],
      },
      model(),
    );
    expect(report.ran).toEqual([]);
    expect(report.zaehler.gesamt).toBe(0);
  });
});

describe('Status', () => {
  const time = '2026-10-21T10:00:00Z';

  it('accepting needs a reason', () => {
    const [first] = checkValue(floor, model()).ergebnisse;
    expect(() => setFindingStatus({}, first as never, 'akzeptiert', time)).toThrow(StatusError);
    expect(
      setFindingStatus({}, first as never, 'akzeptiert', time, 'Lager ohne Belag')[
        first?.schluessel ?? ''
      ]?.grund,
    ).toBe('Lager ohne Belag');
  });

  it('a re-run keeps decisions by key; the report itself is untouched', () => {
    const firstOnly = checkValue(floor, model());
    const target = firstOnly.ergebnisse.find(
      (e) => e.regelId === 'bodenbelag',
    ) as (typeof firstOnly.ergebnisse)[number];
    const book = setFindingStatus({}, target, 'abgelehnt', time);
    const again = withStatus(checkValue(floor, model()), book);
    expect(again.ergebnisse.find((e) => e.schluessel === target.schluessel)?.status).toBe(
      'abgelehnt',
    );
    expect(again.nachStatus.abgelehnt).toBe(1);
    expect(again.nachStatus.offen).toBe(again.ergebnisse.length - 1);
    expect('status' in target).toBe(false);
  });

  it('a decision whose finding disappeared is reported, not deleted and not „erledigt"', () => {
    const firstOnly = checkValue(floor, model());
    const target = firstOnly.ergebnisse.find(
      (e) => e.regelId === 'bodenbelag' && e.element.globalId === '1KSK000000000000000E02',
    ) as (typeof firstOnly.ergebnisse)[number];
    const book = setFindingStatus({}, target, 'abgelehnt', time);
    const fixed = CHECK_MODEL_IFC.replace('(#100),#301)', '(#100,#101),#301)');
    const after = withStatus(checkValue(floor, checkModelOf(fixed, 'Pruefmuster.ifc')), book);
    expect(after.nichtMehrGefunden.map((n) => [n.schluessel, n.eintrag.status])).toEqual([
      [target.schluessel, 'abgelehnt'],
    ]);
  });
});
