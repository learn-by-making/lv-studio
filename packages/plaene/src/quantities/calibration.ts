import type { ConverterResult } from '@lv-studio/wandler';
import { distance } from '../view/geometry.js';
import type { Point, PageModel } from '../view/types.js';
import type { PlanLabel } from './labels.js';
import { germanNumber, scaleText } from './count.js';

/**
 * The scale of a page. **No calibration, no quantity**: every measuring
 * function refuses without one, and one read from the plan header is only a
 * proposal until the planner confirms it.
 *
 * Two ways in, and the calibration says which one it was:
 * - `zwei-punkte`: two points on the page and the distance the planner knows
 *   between them („kalibriert an 5,00 m");
 * - `massstab`: a declared 1:n, with the page unit (1/72 inch × UserUnit),
 *   either typed by the planner or read from the plan header.
 */
export interface Calibration {
  art: 'zwei-punkte' | 'massstab';
  seite: number;
  /** Metres in the building per page unit. */
  meterJeEinheit: number;
  /** n of 1:n; derived for a two-point calibration. */
  massstab: number;
  quelle: 'planer' | 'plankopf';
  /** Only a confirmed calibration yields quantities. */
  bestaetigt: boolean;
  punkte?: [Point, Point];
  /** The known distance in metres (two-point). */
  strecke?: number;
  /** For the formula: „Maßstab 1:100 (kalibriert an 5,00 m)". */
  satz: string;
}

export function calibrateTwoPoints(
  model: PageModel,
  a: Point,
  b: Point,
  distanceMetres: number,
): ConverterResult<Calibration> {
  const d = distance(a, b);
  if (!(d > 0)) {
    return {
      ok: false,
      fehler: 'Die beiden Punkte fallen zusammen; daran lässt sich nichts kalibrieren.',
      bericht: [],
    };
  }
  if (!(distanceMetres > 0) || !Number.isFinite(distanceMetres)) {
    return {
      ok: false,
      fehler: 'Die bekannte Strecke fehlt oder ist nicht größer als 0.',
      bericht: [],
    };
  }
  const metresPerUnit = distanceMetres / d;
  const scale = metresPerUnit / model.einheitMeter;
  return {
    ok: true,
    ergebnis: {
      art: 'zwei-punkte',
      seite: model.seite,
      meterJeEinheit: metresPerUnit,
      massstab: scale,
      quelle: 'planer',
      bestaetigt: true,
      punkte: [a, b],
      strecke: distanceMetres,
      satz: `Maßstab 1:${scaleText(scale)} (kalibriert an ${germanNumber(distanceMetres)} m)`,
    },
    bericht: [],
  };
}

export function calibrateScale(model: PageModel, n: number): ConverterResult<Calibration> {
  if (!(n > 0) || !Number.isFinite(n)) {
    return { ok: false, fehler: 'Der Maßstab fehlt oder ist nicht größer als 0.', bericht: [] };
  }
  return {
    ok: true,
    ergebnis: {
      art: 'massstab',
      seite: model.seite,
      meterJeEinheit: model.einheitMeter * n,
      massstab: n,
      quelle: 'planer',
      bestaetigt: true,
      satz: `Maßstab 1:${scaleText(n)} (vom Planer angegeben)`,
    },
    bericht: [],
  };
}

/**
 * The plan header's Maßstab as a **proposal**: `bestaetigt: false`, marked
 * „aus Plankopf gelesen, zu bestätigen". `null` when the header has none or
 * several different ones.
 */
export function calibrationFromTitleBlock(
  model: PageModel,
  labels: readonly PlanLabel[],
): { vorschlag: Calibration | null; grund: string | null } {
  const values = [
    ...new Set(
      labels
        .filter((b) => b.art === 'massstab' && b.zahl !== null)
        .map((b) => b.zahl as number),
    ),
  ];
  if (values.length === 0) return { vorschlag: null, grund: 'Kein Maßstab im Plankopf gelesen.' };
  if (values.length > 1) {
    return {
      vorschlag: null,
      grund: `Mehrere Maßstäbe auf der Seite (${values.map((w) => `1:${scaleText(w)}`).join(', ')}); welcher gilt, entscheidet der Planer.`,
    };
  }
  const n = values[0] as number;
  return {
    vorschlag: {
      art: 'massstab',
      seite: model.seite,
      meterJeEinheit: model.einheitMeter * n,
      massstab: n,
      quelle: 'plankopf',
      bestaetigt: false,
      satz: `Maßstab 1:${scaleText(n)} (aus Plankopf gelesen, zu bestätigen)`,
    },
    grund: null,
  };
}

/** The planner confirms a proposal; the source stays „Plankopf". */
export function confirmCalibration(k: Calibration): Calibration {
  if (k.bestaetigt) return k;
  return {
    ...k,
    bestaetigt: true,
    satz: `Maßstab 1:${scaleText(k.massstab)} (aus Plankopf gelesen, vom Planer bestätigt)`,
  };
}

/** Two calibrations of one page side by side — a report, nothing is changed. */
export function compareCalibration(
  a: Calibration,
  b: Calibration,
): {
  abweichungProzent: number;
  satz: string;
} {
  const p = ((b.meterJeEinheit - a.meterJeEinheit) / a.meterJeEinheit) * 100;
  return {
    abweichungProzent: p,
    satz: `${a.satz} gegen ${b.satz}: Abweichung ${germanNumber(p, 2)} %.`,
  };
}

/** Why a calibration cannot be used for quantities, or `null` when it can. */
export function calibrationUnusable(
  k: Calibration | null | undefined,
  model: PageModel,
): string | null {
  if (!k) return 'Keine Kalibrierung: ohne Maßstab keine Menge.';
  if (k.seite !== model.seite)
    return `Die Kalibrierung gilt für Seite ${k.seite}, nicht für Seite ${model.seite}.`;
  if (!k.bestaetigt) return `${k.satz} — noch nicht bestätigt, daher keine Menge.`;
  return null;
}
