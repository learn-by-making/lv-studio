import type { Measurement, CalculationApproach } from './measurement.js';

/**
 * An Aufmaß from measured quantities (PDF tool): every markup that has a value
 * and a position becomes one Rechenansatz in free notation (FN 91), its room in the Erläuterung
 * (Stellen 14–22, nine characters) and its calculation path as a text line before it. Written to
 * DA11 by the existing `schreibeDa11` — no second writer.
 *
 * A quantity without a position or without a value is left out and named; nothing is assigned to
 * a position by guess, and an empty value is never written as 0.
 */
export interface QuantityEntry {
  /** The markup's or row's id, for the report. */
  id: string;
  oz: string;
  /** `null`: not measurable (no calibration) — left out. */
  wert: number | null;
  /** Room or place, e.g. `0.21`. */
  raum: string;
  /** The calculation path in words. */
  text: string;
  abzug?: boolean;
}

export function measurementFromQuantities(name: string, source: string, entries: readonly QuantityEntry[]): { aufmass: Measurement; ausgelassen: string[] } {
  const omitted: string[] = [];
  const rates: CalculationApproach[] = [];
  for (const e of entries) {
    if (!e.oz.trim()) {
      omitted.push(`${e.id}: keine OZ zugeordnet`);
      continue;
    }
    if (e.wert === null) {
      omitted.push(`${e.id}: ohne Menge (nicht kalibriert)`);
      continue;
    }
    rates.push({
      id: e.id,
      oz: e.oz.trim(),
      v: '',
      kz: '',
      erlaeuterung: e.raum.slice(0, 9),
      abzug: e.abzug === true,
      faktor: null,
      fn: '91',
      ausdruck: (Math.round(e.wert * 1000) / 1000).toString().replace('.', ','),
      adresse: null,
      ...(e.text ? { texte: [e.text.slice(0, 56)] } : {}),
    });
  }
  return {
    aufmass: { id: `pdf-${name}`, name, quelle: source, datum: null, kopf: { ueberschrift: name, maske: null, ausgabe: null, auftrag: '' }, ansaetze: rates, meldungen: [] },
    ausgelassen: omitted,
  };
}

/**
 * Field widths of an OZ like `1.01.0010` (Los, Titel, Position) for the DA11 OZ mask; `null` for
 * any other shape — the DA11 writer knows three levels, and another shape is reported, not forced.
 */
export function ozWidths(oz: string): { lot: number; title: number; position: number } | null {
  const parts = oz.split('.');
  if (parts.length !== 3 || parts.some((t) => !/^\d+$/.test(t))) return null;
  return { lot: (parts[0] as string).length, title: (parts[1] as string).length, position: (parts[2] as string).length };
}

/**
 * One mask for several OZ: the widest Los, Titel and Position among them (shorter ones are padded
 * with zeros, as `ozInMaske` does). The DA11 OZ has nine characters; `ok: false` names the first OZ
 * that is not `Los.Titel.Position` or that makes the mask longer than nine.
 */
export function sharedWidths(ozs: readonly string[]): { ok: true; breiten: { lot: number; title: number; position: number } } | { ok: false; oz: string } {
  const widths = { lot: 0, title: 0, position: 0 };
  for (const oz of ozs) {
    const b = ozWidths(oz);
    if (!b) return { ok: false, oz };
    const fresh = { lot: Math.max(widths.lot, b.lot), title: Math.max(widths.title, b.title), position: Math.max(widths.position, b.position) };
    if (fresh.lot + fresh.title + fresh.position > 9) return { ok: false, oz };
    Object.assign(widths, fresh);
  }
  return ozs.length === 0 ? { ok: false, oz: '' } : { ok: true, breiten: widths };
}
