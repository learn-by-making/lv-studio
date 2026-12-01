import type { PageModel } from '../view/types.js';
import type { PlanRoom } from './labels.js';
import type { Calibration } from './calibration.js';
import { measureArea } from './measure.js';
import { germanNumber } from './count.js';

/**
 * Room areas side by side: the figure written in the room stamp, the figure
 * measured from the calibrated polygon, and any further source the app hands
 * in (Raumbuch, IFC). **A report, never merged** — which one is right is a
 * question about the project. Coverage („the Raumbuch has 40 rooms the plan
 * excerpt does not show") is one line, not one warning per room.
 */

export interface ComparisonSource {
  /** „Raumbuch 03_Raumbuch_Kranhafen.xlsx", „IFC 02_…ifc". */
  name: string;
  /** Raumnummer → area in m²; `null` = the source lists the room without an area. */
  flaechen: ReadonlyMap<string, number | null>;
}

export interface AreaComparisonRow {
  raumnummer: string;
  raumname: string | null;
  stempel: number | null;
  gemessen: number | null;
  /** Why there is no measured value (no calibration, curve …). */
  gemessenGrund: string | null;
  gemessenFormel: string | null;
  quellen: { name: string; flaeche: number | null }[];
  /** All values present agree within the tolerance. */
  stimmig: boolean;
}

export interface AreaComparisonFinding {
  raumnummer: string;
  /** „auffällig", never „falsch". */
  text: string;
  evidenz: { quelle: string; wert: number }[];
}

export interface AreaComparison {
  zeilen: AreaComparisonRow[];
  befunde: AreaComparisonFinding[];
  /** One line per coverage gap, never one per room. */
  abdeckung: string[];
  /** The tolerance used, and where it came from. */
  toleranz: { wert: number; quelle: 'vorbelegt' | 'planer' };
}

export function areaComparison(
  model: PageModel,
  rooms: readonly PlanRoom[],
  cal: Calibration | null | undefined,
  sources: readonly ComparisonSource[] = [],
  tolerance: { wert: number; quelle: 'vorbelegt' | 'planer' } = { wert: 0.05, quelle: 'vorbelegt' },
): AreaComparison {
  const lines: AreaComparisonRow[] = [];
  const findings: AreaComparisonFinding[] = [];
  const inPlan = new Set<string>();
  for (const r of rooms) {
    if (!r.nummer) continue;
    inPlan.add(r.nummer);
    const m = measureArea(model, { pfad: r.pfad, teilpfad: r.teilpfad }, cal);
    const measured = m.ok ? m.wert : null;
    const q = sources.map((s) => ({
      name: s.name,
      flaeche: s.flaechen.has(r.nummer as string)
        ? (s.flaechen.get(r.nummer as string) ?? null)
        : null,
    }));
    const evidence: { quelle: string; wert: number }[] = [];
    if (r.stempelFlaeche)
      evidence.push({
        quelle: `Raumstempel (${r.stempelFlaeche.kennung})`,
        wert: r.stempelFlaeche.wert,
      });
    if (measured !== null) evidence.push({ quelle: 'gemessen am Umriss', wert: measured });
    for (const x of q) if (x.flaeche !== null) evidence.push({ quelle: x.name, wert: x.flaeche });
    const values = evidence.map((e) => e.wert);
    const consistent = values.length < 2 || Math.max(...values) - Math.min(...values) <= tolerance.wert;
    if (!consistent) {
      findings.push({
        raumnummer: r.nummer,
        text: `${r.nummer}${r.name ? ` ${r.name}` : ''}: Flächenangaben weichen voneinander ab (auffällig): ${evidence.map((e) => `${e.quelle} ${germanNumber(e.wert)} m²`).join(', ')}.`,
        evidenz: evidence,
      });
    }
    lines.push({
      raumnummer: r.nummer,
      raumname: r.name,
      stempel: r.stempelFlaeche?.wert ?? null,
      gemessen: measured,
      gemessenGrund: m.ok ? null : m.grund,
      gemessenFormel: m.ok ? m.formel : null,
      quellen: q,
      stimmig: consistent,
    });
  }
  const coverage: string[] = [];
  for (const s of sources) {
    const onlyThere = [...s.flaechen.keys()].filter((n) => !inPlan.has(n));
    const onlyPlan = [...inPlan].filter((n) => !s.flaechen.has(n));
    if (onlyThere.length > 0)
      coverage.push(
        `${s.name}: ${onlyThere.length} Räume, die diese Planseite nicht zeigt — nicht verglichen.`,
      );
    if (onlyPlan.length > 0)
      coverage.push(
        `${s.name} nennt ${onlyPlan.length} Räume der Planseite nicht (${onlyPlan.join(', ')}).`,
      );
  }
  return { zeilen: lines, befunde: findings, abdeckung: coverage, toleranz: tolerance };
}
