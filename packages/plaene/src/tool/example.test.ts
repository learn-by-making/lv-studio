import { beforeAll, describe, expect, it } from 'vitest';
import { planView } from '../view/content.js';
import type { PageModel, PlanTextRun } from '../view/types.js';
import { symbolCandidates } from '../quantities/symbols.js';
import { sonnenhofPdf } from '../test-data/sonnenhof.js';
import { findPattern, detectLegend, dimensionNumbers, patternFrom, withoutLegend, rolesInFrame } from './example.js';

let m: PageModel;
beforeAll(async () => {
  const r = await planView(sonnenhofPdf());
  if (!r.ok) throw new Error(r.fehler);
  m = r.ergebnis;
});

/** A frame around the first window's labels: number box, width, height, BRH (the excerpt plan). */
function frameAroundFirstWindow() {
  const no = m.texte.find((t) => t.text === 'F 0.21') as PlanTextRun;
  const brh = m.texte.filter((t) => t.text === 'BRH 90').sort((a, b) => Math.abs(a.x - no.x) - Math.abs(b.x - no.x))[0] as PlanTextRun;
  return { minX: no.x - 20, maxX: no.x + 60, minY: brh.y - 5, maxY: no.y + 15 };
}

describe('Beispiel zeigen, Stufe A: ein Fenster zeigen, alle finden', () => {
  it('liest hochgestellte Millimeter als Teil der Maßzahl, nie als eigene Zahl', () => {
    const z = dimensionNumbers(m.texte);
    expect(z.some((x) => x.text === '1,265' && Math.abs(x.wert - 1.265) < 1e-9)).toBe(true);
    expect(z.some((x) => x.text === '885' && Math.abs(x.wert - 0.885) < 1e-9)).toBe(true);
    expect(z.some((x) => x.text === '5')).toBe(false);
  });

  it('schlägt die Rollen im Rahmen vor: Nummer, Breite über, Höhe unter der Maßlinie, BRH', () => {
    const roles = rolesInFrame(m, frameAroundFirstWindow());
    const kindValue = (r: string) => roles.find((x) => x.rolle === r);
    expect(kindValue('nummer')?.text).toBe('F 0.21');
    expect(kindValue('breite')?.wert).toBeCloseTo(1.265, 6);
    expect(kindValue('hoehe')?.wert).toBeCloseTo(1.705, 6);
    expect(kindValue('brh')?.wert).toBeCloseTo(0.9, 6);
  });

  it('findet mit dem Muster alle sechs Fenster der Fassade, die Pfeiler dazwischen nicht', () => {
    const pattern = patternFrom(rolesInFrame(m, frameAroundFirstWindow()));
    if (!pattern) throw new Error('kein Muster');
    expect(pattern.nummer).toBe('^F\\s?\\d\\.\\d\\d$');
    const findings = findPattern(m, pattern);
    const safe = findings.filter((f) => f.sicher);
    expect(safe.map((f) => f.nummer).sort()).toEqual(['F 0.21', 'F 0.22', 'F 0.23', 'F 0.24', 'F 0.25', 'F 0.26']);
    // the four door labels (88⁵ over 2,01) look alike but have no BRH and no window number:
    // listed as unsicher with the reason, for the planner to reject — never silently taken
    const uncertain = findings.filter((f) => !f.sicher);
    expect(uncertain.length).toBe(4);
    expect(uncertain.every((f) => f.breite === 0.885 && f.fehlt.length === 2)).toBe(true);
    const f26 = findings.find((f) => f.nummer === 'F 0.26');
    expect([f26?.breite, f26?.hoehe, f26?.brh]).toEqual([1.01, 1.8, 0.9]);
  });

  it('erkennt die Legende und nimmt ihre Symbole aus der Zählung', () => {
    const k = symbolCandidates(m);
    const l = detectLegend(m, k);
    expect(l?.eintraege.length).toBe(2);
    expect(l?.eintraege.map((e) => e.name?.slice(0, 2)).sort()).toEqual(['BT', 'St']);
    expect(withoutLegend(k, l).length).toBe(k.length - 2);
  });
});
