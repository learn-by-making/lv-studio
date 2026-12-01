import {
  distance,
  corners,
  gaussArea,
  hasCurves,
  isClosed,
  flattenCurve,
} from '../view/geometry.js';
import type { Path, Point, PageModel, Subpath } from '../view/types.js';
import { type Calibration, calibrationUnusable } from './calibration.js';
import { germanNumber } from './count.js';

/**
 * Lengths and areas on the render model.
 *
 * The shoelace runs on the **exact vertices** the PDF wrote (after the CTM).
 * A Bézier segment is not approximated: such a path is reported „Kurve,
 * Fläche nicht exakt" and left out, unless the planner explicitly accepts a
 * flattening with a stated tolerance (default off). Then the formula says
 * „Kurven angenähert, Toleranz …", so nobody takes the number for exact.
 */

export interface PlanSelection {
  pfad: number;
  /** 1-based sub-path; without it the path must have exactly one (areas) or all count (lengths). */
  teilpfad?: number;
}

export interface MeasureOptions {
  /** Explicitly accepted flattening of curves, tolerance in metres. Default: none. */
  abflachen?: { toleranzMeter: number };
}

export type PlanMeasurement =
  | {
      ok: true;
      wert: number;
      einheit: 'm' | 'm²';
      /** „Fläche aus Pfad 14, Seite 1, Maßstab 1:100 (kalibriert an 5,00 m)". */
      formel: string;
      /** True when curves were flattened at the planner's request. */
      naeherung: boolean;
      auswahl: PlanSelection;
    }
  | { ok: false; grund: string; auswahl: PlanSelection };

function pathOf(model: PageModel, a: PlanSelection): Path | string {
  const p = model.pfade.find((x) => x.id === a.pfad);
  if (!p) return `Pfad ${a.pfad} gibt es auf Seite ${model.seite} nicht.`;
  if (a.teilpfad !== undefined && !p.teilpfade[a.teilpfad - 1])
    return `Pfad ${a.pfad} hat keinen Teilpfad ${a.teilpfad}.`;
  return p;
}

function name(a: PlanSelection): string {
  return a.teilpfad === undefined ? `Pfad ${a.pfad}` : `Pfad ${a.pfad}.${a.teilpfad}`;
}

function extra(approximation: boolean, o: MeasureOptions): string {
  return approximation && o.abflachen
    ? `; Kurven angenähert, Toleranz ${germanNumber(o.abflachen.toleranzMeter * 100, 1)} cm (vom Planer angenommen)`
    : '';
}

/** Vertices of a sub-path; curves flattened only when accepted. `null` when a curve is in the way. */
function cornerPoints(t: Subpath, toleranceUnits: number | null): Point[] | null {
  const out: Point[] = [t.start];
  for (const s of t.segmente) {
    if (s.art === 'linie') out.push(s.bis);
    else if (toleranceUnits === null) return null;
    else out.push(...flattenCurve(s, toleranceUnits));
  }
  return out;
}

export function measureArea(
  model: PageModel,
  selection: PlanSelection,
  cal: Calibration | null | undefined,
  options: MeasureOptions = {},
): PlanMeasurement {
  const no = (reason: string): PlanMeasurement => ({ ok: false, grund: reason, auswahl: selection });
  const k = calibrationUnusable(cal, model);
  if (k) return no(k);
  const calibration = cal as Calibration;
  const p = pathOf(model, selection);
  if (typeof p === 'string') return no(p);
  let t: Subpath;
  if (selection.teilpfad !== undefined) t = p.teilpfade[selection.teilpfad - 1] as Subpath;
  else if (p.teilpfade.length === 1) t = p.teilpfade[0] as Subpath;
  else
    return no(
      `${name(selection)} besteht aus ${p.teilpfade.length} Teilpfaden; ob einer davon eine Aussparung ist, sagt die Füllregel, nicht der Umriss — bitte einen Teilpfad wählen.`,
    );
  const closed = isClosed(t);
  if (!closed && !p.fuellung)
    return no(`${name(selection)} ist nicht geschlossen; keine Fläche.`);
  const curves = hasCurves(t);
  if (curves && !options.abflachen)
    return no(`${name(selection)}: Kurve, Fläche nicht exakt — nicht gemessen.`);
  const tol = options.abflachen
    ? options.abflachen.toleranzMeter / calibration.meterJeEinheit
    : null;
  const pts = curves ? (cornerPoints(t, tol) as Point[]) : corners(t);
  const a = Math.abs(gaussArea(pts)) * calibration.meterJeEinheit ** 2;
  const isOpen = closed ? '' : ' (durch Füllung geschlossen)';
  return {
    ok: true,
    wert: a,
    einheit: 'm²',
    naeherung: curves,
    auswahl: selection,
    formel: `Fläche aus ${name(selection)}${isOpen}, Seite ${model.seite}, ${calibration.satz}${extra(curves, options)}`,
  };
}

export function measureLength(
  model: PageModel,
  selection: PlanSelection,
  cal: Calibration | null | undefined,
  options: MeasureOptions = {},
): PlanMeasurement {
  const no = (reason: string): PlanMeasurement => ({ ok: false, grund: reason, auswahl: selection });
  const k = calibrationUnusable(cal, model);
  if (k) return no(k);
  const calibration = cal as Calibration;
  const p = pathOf(model, selection);
  if (typeof p === 'string') return no(p);
  const pieces =
    selection.teilpfad !== undefined ? [p.teilpfade[selection.teilpfad - 1] as Subpath] : p.teilpfade;
  const curves = pieces.some((t) => hasCurves(t));
  if (curves && !options.abflachen)
    return no(`${name(selection)}: Kurve, Länge nicht exakt — nicht gemessen.`);
  const tol = options.abflachen
    ? options.abflachen.toleranzMeter / calibration.meterJeEinheit
    : null;
  let sumValue = 0;
  for (const t of pieces) {
    const pts = cornerPoints(t, tol) as Point[];
    if (t.geschlossen) pts.push(t.start);
    for (let i = 1; i < pts.length; i += 1) sumValue += distance(pts[i - 1] as Point, pts[i] as Point);
  }
  return {
    ok: true,
    wert: sumValue * calibration.meterJeEinheit,
    einheit: 'm',
    naeherung: curves,
    auswahl: selection,
    formel: `Länge aus ${name(selection)}${pieces.length > 1 ? ` (${pieces.length} Teilpfade)` : ''}, Seite ${model.seite}, ${calibration.satz}${extra(curves, options)}`,
  };
}

/** A distance between two picked points (no path needed), e.g. to check a dimension text. */
export function measureDistance(
  model: PageModel,
  a: Point,
  b: Point,
  cal: Calibration | null | undefined,
): { ok: true; wert: number; formel: string } | { ok: false; grund: string } {
  const k = calibrationUnusable(cal, model);
  if (k) return { ok: false, grund: k };
  const calibration = cal as Calibration;
  return {
    ok: true,
    wert: distance(a, b) * calibration.meterJeEinheit,
    formel: `Strecke zwischen zwei Punkten, Seite ${model.seite}, ${calibration.satz}`,
  };
}
