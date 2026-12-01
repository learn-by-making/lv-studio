import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { readIds } from './ids.js';
import { checkModelOf } from './model.js';
import { checkValue } from './check.js';
import { RULE_SET_FORMAT } from './rule-set.js';

/**
 * Against the demo project another part of v2 writes into
 * beispiele/kulturspeicher-kranhafen/. Skipped while it does not exist.
 */
const dir = new URL('../../../beispiele/kulturspeicher-kranhafen/', import.meta.url);
const files = {
  alt: new URL('01_Kranhafen_Modell_Stand-2026-10-05.ifc', dir),
  neu: new URL('02_Kranhafen_Modell_Stand-2026-10-19.ifc', dir),
  ids: new URL('04_Modellanforderungen_Kranhafen.ids', dir),
};
const present = Object.values(files).every((url) => existsSync(url));

describe.skipIf(!present)('Kulturspeicher Kranhafen (Demo)', () => {
  const read = (url: URL) => readFileSync(url, 'utf8');

  it('reads the IDS file and runs it without a rule left unexplained', () => {
    const { regelsatz: ruleSet, nichtUnterstuetzt: notSupported } = readIds(read(files.ids));
    expect(ruleSet.regeln.length).toBeGreaterThan(0);
    const report = checkValue(ruleSet, checkModelOf(read(files.neu), 'Stand 19.10.'));
    expect(report.ran.length + report.notRun.length).toBe(ruleSet.regeln.length);
    // The property facet also covers quantity sets: NetFloorArea is found.
    const area = report.ergebnisse.filter(
      (e) => e.feld === 'eig:Qto_SpaceBaseQuantities.NetFloorArea' && e.befund === 'fehlt',
    );
    const rooms = checkModelOf(read(files.neu)).elemente('IFCSPACE').length;
    expect(area.length).toBeLessThan(rooms);
    for (const n of notSupported) expect(n.grund).not.toBe('');
  });

  it('compares the two model versions by GlobalId', () => {
    const report = checkValue(
      {
        format: RULE_SET_FORMAT,
        name: 'Vergleich',
        spur: '',
        beschreibung: '',
        herkunft: 'planer',
        regeln: [
          {
            id: 'v',
            titel: 'Vergleich',
            schwere: 'mittel',
            aktiv: true,
            parameter: { vorlage: 'vergleich' },
          },
        ],
      },
      checkModelOf(read(files.neu), 'Stand 19.10.'),
      { vorher: checkModelOf(read(files.alt), 'Stand 05.10.') },
    );
    const findings = new Set(report.ergebnisse.map((e) => e.befund));
    expect(findings.has('neu') || findings.has('entfernt') || findings.has('geaendert')).toBe(true);
  });
});
