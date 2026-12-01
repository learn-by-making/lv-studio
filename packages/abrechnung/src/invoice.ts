import type { Measurement } from './measurement.js';
import { type ChangeOrder, checkChangeOrder } from './change-order.js';
import { measurementPerAgreementOz, type Agreement } from './agreement.js';

/**
 * Rechnungsprüfung: an Abschlags- or Schlussrechnung recalculated from the contract and the Aufmaß
 * (cumulative up to this invoice), plus the approved Nachträge, minus what earlier invoices were
 * checked at, minus a retention, plus VAT — against what the contractor asks for.
 *
 * The figures that are a contract's or a law's — Einbehalt, Skonto, Umsatzsteuer — are **project
 * values** the planner enters. VAT ships `vorbelegt` 19 %, unconfirmed; Einbehalt and Skonto ship
 * empty (`null` = not applied, said so). Each position can be ticked („abgehakt") or corrected with a
 * reason by the planner; the check proposes, the planner signs off.
 */

export interface ProjectValue {
  value: number | null;
  source: 'vorbelegt' | 'planer';
  confirmed: boolean;
}

export interface InvoiceValues {
  /** Retention in % of the net amount (Sicherheitseinbehalt); `null` = none. */
  einbehaltProzent: ProjectValue;
  /** Discount in % if paid in time; `null` = none. Shown, not deducted from the check. */
  skontoProzent: ProjectValue;
  umsatzsteuerProzent: ProjectValue;
}

export function defaultInvoiceValues(): InvoiceValues {
  return {
    einbehaltProzent: { value: null, source: 'vorbelegt', confirmed: false },
    skontoProzent: { value: null, source: 'vorbelegt', confirmed: false },
    umsatzsteuerProzent: { value: 19, source: 'vorbelegt', confirmed: false },
  };
}

export interface Invoice {
  id: string;
  /** „3. AR", „SR". */
  nr: string;
  art: 'abschlag' | 'schluss';
  datum: string | null;
  /** The contractor's net amount claimed, cumulative (as invoices usually state it); `null` = not entered. */
  angefordertNetto: number | null;
  /** The Aufmaße this invoice covers (cumulative). */
  aufmassIds: string[];
  /** Planner's tick per OZ. */
  abgehakt: Record<string, boolean>;
  /** Planner's correction per OZ: quantity, with reason. */
  korrekturen: Record<string, { menge: number; grund: string }>;
  /**
   * The net amount this invoice adds, as checked: cumulative Leistung − earlier invoices (before
   * retention). Set when the planner signs it off; the sum over all invoices is the checked total.
   */
  geprueftNetto: number | null;
  status: 'offen' | 'geprüft';
}

export interface InvoiceRow {
  oz: string;
  kurztext: string;
  einheit: string;
  ep: number | null;
  /** Cumulative quantity from the Aufmaß, or the planner's correction. */
  menge: number | null;
  korrigiert: boolean;
  betrag: number | null;
  abgehakt: boolean;
  hinweis: string | null;
}

export interface InvoiceCheck {
  nr: string;
  zeilen: InvoiceRow[];
  nachtraege: { nr: string; betrag: number | null }[];
  /** Σ positions + approved Nachträge, cumulative. */
  leistungNetto: number;
  /** Positions without a price or quantity — not in the sum. */
  ohneBetrag: number;
  /** Earlier invoices' checked amounts (cumulative logic: this one pays the difference). */
  vorherGeprueft: number;
  /** Leistung − vorher: what this invoice adds before retention (its `geprueftNetto` when signed off). */
  zuwachsNetto: number;
  einbehalt: number | null;
  zahlbarNetto: number;
  umsatzsteuer: number | null;
  zahlbarBrutto: number | null;
  skonto: number | null;
  /** Claimed − checked (cumulative net), when a claim is entered. */
  differenzZurForderung: number | null;
  abgehakt: number;
  hinweise: string[];
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function checkInvoice(
  r: Invoice,
  agreement: Agreement,
  measurements: readonly Measurement[],
  changeOrders: readonly ChangeOrder[],
  previous: readonly Invoice[],
  values: InvoiceValues = defaultInvoiceValues(),
): InvoiceCheck {
  const hints: string[] = [];
  const used = measurements.filter((a) => r.aufmassIds.includes(a.id));
  if (used.length === 0) hints.push('Kein Aufmaß zugeordnet — keine Leistung nachgewiesen.');
  const { je: per, fremd: foreign } = measurementPerAgreementOz(agreement, used);
  if (foreign.length > 0) hints.push(`${foreign.length} aufgemessene OZ nicht im Auftrags-LV (${foreign.map((f) => f.oz).join(', ')}) — nicht vergütet, ggf. Nachtrag.`);
  let sumValue = 0;
  let without = 0;
  const lines: InvoiceRow[] = [];
  for (const p of agreement.positionen) {
    const s = per.get(p.oz);
    const k = r.korrekturen[p.oz];
    if (!s && !k) continue;
    const quantity = k ? k.menge : (s?.summe ?? null);
    let hint: string | null = k ? `korrigiert: ${k.grund}` : null;
    if (!k && s && s.offen > 0) hint = `${s.offen} Ansatz/Ansätze ohne Ergebnis — Menge unvollständig`;
    if (!k && s?.schaetz) hint = `${hint ? `${hint} · ` : ''}enthält Schätzmenge`;
    const amount = quantity === null || p.ep === null ? null : r2(quantity * p.ep);
    if (amount === null) without += 1;
    else sumValue += amount;
    lines.push({ oz: p.oz, kurztext: p.kurztext, einheit: p.einheit, ep: p.ep, menge: quantity, korrigiert: !!k, betrag: amount, abgehakt: r.abgehakt[p.oz] === true, hinweis: hint });
  }
  const nt = changeOrders
    .filter((n) => n.status === 'beauftragt')
    .map((n) => {
      const p = checkChangeOrder(n, agreement);
      return { nr: n.nr, betrag: p.summeGeprueft ?? p.summeAngeboten };
    });
  for (const n of nt) if (n.betrag !== null) sumValue += n.betrag;
  const openChangeOrders = changeOrders.filter((n) => n.status !== 'beauftragt' && n.status !== 'abgelehnt' && n.status !== 'zurückgezogen');
  if (openChangeOrders.length > 0) hints.push(`${openChangeOrders.length} Nachtrag/Nachträge nicht beauftragt (${openChangeOrders.map((n) => n.nr).join(', ')}) — nicht in der Rechnung.`);
  const service = r2(sumValue);
  const previousValue = r2(previous.reduce((s, x) => s + (x.geprueftNetto ?? 0), 0));
  const withoutCheck = previous.filter((x) => x.geprueftNetto === null);
  if (withoutCheck.length > 0) hints.push(`Frühere Rechnung(en) ${withoutCheck.map((x) => x.nr).join(', ')} ohne geprüften Betrag: nicht abgezogen. Geprüften Betrag eintragen.`);
  const increase = r2(service - previousValue);
  const retention = values.einbehaltProzent.value === null ? null : r2((increase * values.einbehaltProzent.value) / 100);
  if (retention === null) hints.push('Einbehalt nicht gesetzt — nicht abgezogen.');
  const payableNet = r2(increase - (retention ?? 0));
  const vat = values.umsatzsteuerProzent.value === null ? null : r2((payableNet * values.umsatzsteuerProzent.value) / 100);
  if (!values.umsatzsteuerProzent.confirmed) hints.push(`Umsatzsteuer ${values.umsatzsteuerProzent.value ?? '—'} % ${values.umsatzsteuerProzent.source}, vom Planer zu bestätigen.`);
  const gross = vat === null ? null : r2(payableNet + vat);
  const cashDiscount = values.skontoProzent.value === null || gross === null ? null : r2((gross * values.skontoProzent.value) / 100);
  return {
    nr: r.nr,
    zeilen: lines,
    nachtraege: nt,
    leistungNetto: service,
    ohneBetrag: without,
    vorherGeprueft: previousValue,
    zuwachsNetto: increase,
    einbehalt: retention,
    zahlbarNetto: payableNet,
    umsatzsteuer: vat,
    zahlbarBrutto: gross,
    skonto: cashDiscount,
    differenzZurForderung: r.angefordertNetto === null ? null : r2(r.angefordertNetto - service),
    abgehakt: lines.filter((z) => z.abgehakt).length,
    hinweise: hints,
  };
}
