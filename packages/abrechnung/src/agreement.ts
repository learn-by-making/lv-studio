import type { AvaFile, BidComparison } from '@lv-studio/rueckimport';
import { ozKey } from '@lv-studio/rueckimport';
import type { Measurement, PositionSum } from './measurement.js';
import { sumsPerOz } from './measurement.js';

/**
 * The Auftrags-LV: what was awarded, at which unit prices. Everything after the award is measured
 * against it — Aufmaß, Nachträge, Rechnungen. It comes from the Preisspiegel (the bidder the planner
 * names) or from an X86. The Vergabe itself stays the client's; this only records whose prices.
 */

export interface AgreementPosition {
  oz: string;
  kurztext: string;
  einheit: string;
  /** The awarded quantity (LV quantity), `null` when the LV has none. */
  menge: number | null;
  /** The awarded unit price, `null` when the bid has none. */
  ep: number | null;
}

export interface Agreement {
  /** „Hanseklar Trockenbau (aus dem Preisspiegel)", „Auftrag.X86". */
  quelle: string;
  auftragnehmer: string;
  /** ISO date of the award, when entered. */
  datum: string | null;
  /** Where the prices come from: the bidder chosen in the Preisspiegel (an X84), or an X86. */
  art?: 'preisspiegel' | 'x86';
  /**
   * The Vergabe Spur the contract was taken over from (0058), so the Abrechnung
   * can say when that Vergabe withdrew its Auftrag. Missing on contracts taken over before, and on
   * every contract from a file or the Abrechnung's own Preisspiegel.
   */
  vergabe?: string;
  positionen: AgreementPosition[];
}

/** The awarded bidder's prices from the Preisspiegel, on the LV's quantities. */
export function agreementFromBidComparison(mirror: BidComparison, bidder: number, date: string | null = null): Agreement {
  const name = mirror.bieter[bidder] ?? `Bieter ${bidder + 1}`;
  return {
    quelle: `${name} (aus dem Preisspiegel)`,
    auftragnehmer: name,
    datum: date,
    art: 'preisspiegel',
    positionen: mirror.zeilen.map((z) => ({ oz: z.oz, kurztext: z.kurztext, einheit: z.einheit, menge: z.menge, ep: z.eps[bidder] ?? null })),
  };
}

/** An X86 (Auftrag) as the contract. The bidder's name is the planner's — no GAEB element is read for it. */
export function agreementFromX86(file: AvaFile, contractor: string, date: string | null = null): Agreement {
  return {
    quelle: file.dateiName,
    auftragnehmer: contractor,
    datum: date,
    art: 'x86',
    positionen: file.positionen.filter((p) => !p.doppelt).map((p) => ({ oz: p.oz, kurztext: p.kurztext, einheit: p.einheit, menge: p.menge, ep: p.ep })),
  };
}

/** Σ Menge × EP; positions without either are counted, not added as 0. */
export function agreementSum(v: Agreement): { summe: number; ohne: number } {
  let sumValue = 0;
  let without = 0;
  for (const p of v.positionen) {
    if (p.menge === null || p.ep === null) without += 1;
    else sumValue += p.menge * p.ep;
  }
  return { summe: Math.round(sumValue * 100) / 100, ohne: without };
}

/** One key per OZ that ignores how a tool pads its parts (`1.1.10` = `1.01.0010`). */
export function sameOz(a: string, b: string): boolean {
  return ozKey(a) === ozKey(b);
}

export function findPosition<T extends { oz: string }>(list: readonly T[], oz: string): T | undefined {
  const k = ozKey(oz);
  return list.find((p) => ozKey(p.oz) === k);
}

/** The Aufmaß sums keyed like the contract's OZ (so `1.1.10` from DA11 meets `1.01.0010`). */
export function measurementPerAgreementOz(agreement: Agreement, measurements: readonly Measurement[]): {
  je: Map<string, PositionSum>;
  fremd: PositionSum[];
} {
  const raw = sumsPerOz(measurements);
  const per = new Map<string, PositionSum>();
  const foreign: PositionSum[] = [];
  for (const s of raw.values()) {
    const p = findPosition(agreement.positionen, s.oz);
    if (p) per.set(p.oz, { ...s, oz: p.oz });
    else foreign.push(s);
  }
  return { je: per, fremd: foreign };
}
