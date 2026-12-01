import { ADDRESS, compute } from './expression.js';

/**
 * The Aufmaß: Rechenansätze per OZ, as REB-VB 23.003 (Ausgabe 2009) structures them — whether they
 * came from a DA11 file, a table or the planner's hand.
 *
 * - A Rechenansatz has an expression (FN 91, free notation), a factor (Anzahl), a sign (Abzug),
 *   a short note (Erläuterung, ≤ 9 characters in DA11), a Kennzeichen (H Hilfswert, Z
 *   Zwischensumme, P Positionssumme, S Schätzmenge) and an address to be referenced by.
 * - What cannot be evaluated (an FN 01–90 or FN 00 line, a broken expression, a reference to
 *   nothing) has **no** result, with its reason; the position sum is then incomplete and says so —
 *   never a sum that quietly lacks a line.
 * - Results are not rounded inside; the position sum is given to three decimals (2.4).
 */

export type BillingMark = '' | 'H' | 'Z' | 'P' | 'S';

export interface CalculationApproach {
  id: string;
  oz: string;
  /** Zwischensummen-Index (Stelle 12), or ''. */
  v: string;
  kz: BillingMark;
  /** Short note (Stellen 14–22 in DA11): Raum, Achse, Aufmaß-Nr. */
  erlaeuterung: string;
  abzug: boolean;
  /** Anzahl or Faktor; `null` = 1 (not written). */
  faktor: number | null;
  /** `91` free notation, `00` with operators, `01`–`90` a formula number. */
  fn: string;
  /** For FN 91 the expression; for others the value fields as written. */
  ausdruck: string;
  /** `0001A0`, or `null` for an Ansatz typed by hand without one (one is assigned on export). */
  adresse: string | null;
  /** Text lines before this Ansatz (KZ `*`), e.g. „#Bild Bilder\\001.jpg". */
  texte?: string[];
}

export interface Measurement {
  id: string;
  /** „Aufmaß 3 — EG Nord", or the DA00 Überschrift. */
  name: string;
  /** Where it came from: a file name, „von Hand". */
  quelle: string;
  /** Date of the Aufmaß (ISO), when known. */
  datum: string | null;
  /** DA00: OZ-Maske, VB-Ausgabe, Auftrag — kept for writing it back. */
  kopf: { ueberschrift: string; maske: string | null; ausgabe: string | null; auftrag: string };
  ansaetze: CalculationApproach[];
  /** What reading said (lines not understood, encoding, …). */
  meldungen: string[];
}

export interface ApproachResult {
  id: string;
  /** Full precision, with sign and factor; `null` = not evaluated. */
  wert: number | null;
  grund: string | null;
  schaetz: boolean;
}

export interface PositionSum {
  oz: string;
  /** Σ of the evaluated results (H excluded), three decimals; `null` when no line could be evaluated. */
  summe: number | null;
  ansaetze: number;
  /** Lines without a result — the sum lacks them. */
  offen: number;
  /** A Schätzmenge is in it (KZ S, or referenced). */
  schaetz: boolean;
  /** The first reasons, for the screen. */
  gruende: string[];
}

export interface MeasurementResult {
  ergebnisse: Map<string, ApproachResult>;
  summen: PositionSum[];
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

/**
 * Evaluate an Aufmaß: every Ansatz once, references resolved forward and backward, circular ones
 * refused. A reference to a Z or P line takes the subtotal or the position sum up to it (2.2.4).
 */
export function calculate(measurement: Measurement): MeasurementResult {
  const byAddress = new Map<string, CalculationApproach>();
  for (const a of measurement.ansaetze) if (a.adresse) byAddress.set(a.adresse, a);
  const isDone = new Map<string, ApproachResult>();
  const inWork = new Set<string>();

  const sumUntil = (until: CalculationApproach, kindValue: 'Z' | 'P'): { wert: number | null; schaetz: boolean } => {
    const list = measurement.ansaetze;
    const end = list.indexOf(until);
    let startPos = end;
    while (startPos > 0) {
      const before = list[startPos - 1] as CalculationApproach;
      if (before.oz !== until.oz) break;
      if (kindValue === 'Z' && before.v !== until.v) break;
      if (before.kz === 'P' || (kindValue === 'Z' && before.kz === 'Z')) break;
      startPos -= 1;
    }
    let s = 0;
    let estimated = false;
    for (const a of list.slice(startPos, end + 1)) {
      if (a.kz === 'H') continue;
      const e = one(a);
      if (e.wert === null) return { wert: null, schaetz: estimated };
      s += e.wert;
      estimated ||= e.schaetz;
    }
    return { wert: s, schaetz: estimated };
  };

  function one(a: CalculationApproach): ApproachResult {
    const already = isDone.get(a.id);
    if (already) return already;
    if (inWork.has(a.id)) return { id: a.id, wert: null, grund: `Zirkelbezug über ${a.adresse ?? a.id}`, schaetz: false };
    inWork.add(a.id);
    let e: ApproachResult;
    if (a.fn !== '91') {
      e = {
        id: a.id,
        wert: null,
        grund:
          a.fn === '00'
            ? 'FN 00 (stellengerechte Werte) nicht ausgewertet — die Nachkommastellen regelt REB-Allgemein, das hier nicht vorliegt'
            : `FN ${a.fn} nicht ausgewertet — nur die freie Schreibweise FN 91 ist eingebaut`,
        schaetz: false,
      };
    } else {
      let estimated = a.kz === 'S';
      const r = compute(
        a.ausdruck,
        (adr) => {
          const target = byAddress.get(adr);
          if (!target) return null;
          if (target.kz === 'Z' || target.kz === 'P') {
            const s = sumUntil(target, target.kz);
            estimated ||= s.schaetz;
            return s.wert;
          }
          const z = one(target);
          estimated ||= z.schaetz;
          return z.wert;
        },
        (adr) => byAddress.has(adr),
      );
      e = r.ok
        ? { id: a.id, wert: r.wert * (a.faktor ?? 1) * (a.abzug ? -1 : 1), grund: null, schaetz: estimated }
        : { id: a.id, wert: null, grund: r.grund, schaetz: estimated };
    }
    inWork.delete(a.id);
    isDone.set(a.id, e);
    return e;
  }

  for (const a of measurement.ansaetze) one(a);

  const sums = new Map<string, PositionSum>();
  for (const a of measurement.ansaetze) {
    const s = sums.get(a.oz) ?? { oz: a.oz, summe: null, ansaetze: 0, offen: 0, schaetz: false, gruende: [] };
    const e = isDone.get(a.id) as ApproachResult;
    s.ansaetze += 1;
    if (a.kz !== 'H') {
      if (e.wert === null) {
        s.offen += 1;
        if (s.gruende.length < 3 && e.grund) s.gruende.push(`${a.adresse ?? a.erlaeuterung ?? a.id}: ${e.grund}`);
      } else {
        s.summe = (s.summe ?? 0) + e.wert;
        s.schaetz ||= e.schaetz;
      }
    }
    sums.set(a.oz, s);
  }
  return {
    ergebnisse: isDone,
    summen: [...sums.values()].map((s) => ({ ...s, summe: s.summe === null ? null : round3(s.summe) })),
  };
}

/** The Aufmaß sums of several Aufmaße per OZ (cumulative, e.g. up to an Abschlagsrechnung). */
export function sumsPerOz(measurements: readonly Measurement[]): Map<string, PositionSum> {
  const out = new Map<string, PositionSum>();
  for (const a of measurements) {
    for (const s of calculate(a).summen) {
      const previousValue = out.get(s.oz);
      if (!previousValue) out.set(s.oz, { ...s, gruende: [...s.gruende] });
      else {
        previousValue.summe = s.summe === null && previousValue.summe === null ? null : round3((previousValue.summe ?? 0) + (s.summe ?? 0));
        previousValue.ansaetze += s.ansaetze;
        previousValue.offen += s.offen;
        previousValue.schaetz ||= s.schaetz;
        previousValue.gruende.push(...s.gruende.slice(0, 3 - previousValue.gruende.length));
      }
    }
  }
  return out;
}

/** An empty Aufmaß to type into. */
export function newMeasurement(id: string, name: string, date: string | null): Measurement {
  return { id, name, quelle: 'von Hand', datum: date, kopf: { ueberschrift: name, maske: null, ausgabe: '2009', auftrag: '' }, ansaetze: [], meldungen: [] };
}

/** Whether a text is a valid DA11 address (`0001A0`, `27L0`). */
export function isAddress(text: string): boolean {
  return ADDRESS.test(text.trim());
}
