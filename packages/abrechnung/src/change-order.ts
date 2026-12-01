import { deviationFrom, type BandValue, type ReferencePrice, defaultReferenceBand } from '@lv-studio/rueckimport';
import { findPosition, type Agreement } from './agreement.js';

/**
 * Nachträge: additional or changed work after the award, as their own small LV with cause, status
 * and history. The Nachtragsprüfung holds each offered price against the contract (the position it
 * is based on, `bezugOz`), the office's earlier prices (Preisdatenbank), and recalculates the sum.
 * It reports; the **geprüfter EP** is the planner's entry, with a reason, and until there is one the
 * position counts as „ungeprüft". Approval is a status change the planner makes, logged.
 */

export const CHANGE_ORDER_STATUS = ['angemeldet', 'angeboten', 'in Prüfung', 'beauftragt', 'abgelehnt', 'zurückgezogen'] as const;
export type ChangeOrderStatus = (typeof CHANGE_ORDER_STATUS)[number];

/** Status still open for the cost forecast (neither decided nor gone). */
export const CHANGE_ORDER_OPEN: readonly ChangeOrderStatus[] = ['angemeldet', 'angeboten', 'in Prüfung'];

export interface ChangeOrderPosition {
  oz: string;
  kurztext: string;
  einheit: string;
  menge: number | null;
  /** The contractor's offered EP. */
  ep: number | null;
  /** The contract position the price is derived from, when there is one. */
  bezugOz: string | null;
  /** The planner's checked EP, with its reason; `null` = not yet checked. */
  epGeprueft: number | null;
  grund: string | null;
}

export interface ChangeOrder {
  id: string;
  /** „NT 03". */
  nr: string;
  titel: string;
  /** Why: Planänderung, Behinderung, Mehrmenge … — the planner's words. */
  ursache: string;
  status: ChangeOrderStatus;
  datum: string | null;
  positionen: ChangeOrderPosition[];
  /** The sum the contractor's offer states, when it states one. */
  angebotssumme: number | null;
  historie: { datum: string; status: ChangeOrderStatus; grund: string }[];
}

export interface ChangeOrderCheckRow {
  oz: string;
  kurztext: string;
  menge: number | null;
  ep: number | null;
  epGeprueft: number | null;
  /** The contract's EP of `bezugOz` (same unit only). */
  vertragsEp: number | null;
  referenz: ReferencePrice | null;
  befunde: string[];
  betragAngeboten: number | null;
  betragGeprueft: number | null;
}

export interface ChangeOrderCheck {
  nr: string;
  zeilen: ChangeOrderCheckRow[];
  summeAngeboten: number | null;
  /** Σ with the checked EP where set, the offered one elsewhere — and how many are unchecked. */
  summeGeprueft: number | null;
  ungeprueft: number;
  /** The offer's stated sum against Σ Menge × EP. */
  summenBefund: string | null;
  band: BandValue;
}

const MONEY = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const r2 = (n: number) => Math.round(n * 100) / 100;

export function checkChangeOrder(
  nt: ChangeOrder,
  agreement: Agreement | null,
  referencePrice: ReadonlyMap<string, ReferencePrice> | null = null,
  bandValue: BandValue = defaultReferenceBand(),
): ChangeOrderCheck {
  let offered = 0;
  let checked = 0;
  let withoutBid = 0;
  let unchecked = 0;
  const lines = nt.positionen.map((p) => {
    const findings: string[] = [];
    const reference = p.bezugOz && agreement ? findPosition(agreement.positionen, p.bezugOz) : undefined;
    let agreementUnitPrice: number | null = null;
    if (p.bezugOz && !reference) findings.push(`Bezugsposition ${p.bezugOz} nicht im Auftrags-LV`);
    if (reference) {
      if (reference.einheit.trim() !== p.einheit.trim()) findings.push(`Bezugsposition ${reference.oz} in „${reference.einheit}“, Nachtrag in „${p.einheit}“ — EP nicht verglichen`);
      else {
        agreementUnitPrice = reference.ep;
        const a = deviationFrom(p.ep, reference.ep, bandValue, `dem Vertrags-EP der ${reference.oz}`);
        if (a) findings.push(a.text);
      }
    }
    const ref = referencePrice?.get(p.oz) ?? null;
    if (ref) {
      const a = deviationFrom(p.ep, ref.median, bandValue, 'dem Median der Preisdatenbank');
      if (a) findings.push(`${a.text} — ${ref.quelle}`);
    }
    if (p.ep === null) findings.push('kein EP angeboten');
    if (p.menge === null) findings.push('keine Menge — nicht in der Summe');
    const amountA = p.ep === null || p.menge === null ? null : r2(p.ep * p.menge);
    const epG = p.epGeprueft ?? p.ep;
    const amountG = epG === null || p.menge === null ? null : r2(epG * p.menge);
    if (amountA === null) withoutBid += 1;
    else offered += amountA;
    if (amountG !== null) checked += amountG;
    if (p.epGeprueft === null) unchecked += 1;
    else if (p.ep !== null && p.epGeprueft !== p.ep) findings.push(`geprüft ${MONEY.format(p.epGeprueft)} € statt ${MONEY.format(p.ep)} €${p.grund ? `: ${p.grund}` : ''}`);
    return { oz: p.oz, kurztext: p.kurztext, menge: p.menge, ep: p.ep, epGeprueft: p.epGeprueft, vertragsEp: agreementUnitPrice, referenz: ref, befunde: findings, betragAngeboten: amountA, betragGeprueft: amountG };
  });
  const sumA = nt.positionen.length === 0 || withoutBid === nt.positionen.length ? null : r2(offered);
  let sumsFinding: string | null = null;
  if (nt.angebotssumme !== null && sumA !== null && Math.abs(nt.angebotssumme - sumA) > 0.01) {
    sumsFinding = `Angebotssumme ${MONEY.format(nt.angebotssumme)} €, nachgerechnet ${MONEY.format(sumA)} € — Differenz ${MONEY.format(r2(nt.angebotssumme - sumA))} €`;
  }
  return {
    nr: nt.nr,
    zeilen: lines,
    summeAngeboten: sumA,
    summeGeprueft: sumA === null ? null : r2(checked),
    ungeprueft: unchecked,
    summenBefund: sumsFinding,
    band: bandValue,
  };
}

/** A status change with its reason, appended to the history (never rewritten). */
export function changeOrderStatus(nt: ChangeOrder, status: ChangeOrderStatus, reason: string, date: string): ChangeOrder {
  return { ...nt, status, historie: [...nt.historie, { datum: date, status, grund: reason }] };
}

/** The value of a Nachtrag for the cost tracking: the checked sum, else the offered one. */
export function changeOrderValue(nt: ChangeOrder, agreement: Agreement | null): number | null {
  const p = checkChangeOrder(nt, agreement);
  return p.summeGeprueft ?? p.summeAngeboten;
}
