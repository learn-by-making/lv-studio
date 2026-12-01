import type { ConvertedTable } from '@lv-studio/wandler';
import { CHANGE_ORDER_OPEN, type ChangeOrder, changeOrderValue } from './change-order.js';
import type { Invoice } from './invoice.js';
import { type Agreement, agreementSum } from './agreement.js';

/**
 * Kostenverfolgung per Vergabe (Gewerk/Los): Budget → Auftrag → Nachträge (beauftragt / offen) →
 * Prognose → abgerechnet. The usual columns of a cost tracking sheet; every figure says where it
 * comes from, and a missing one stays empty — a Vergabe without a budget has no deviation, not one
 * against 0.
 *
 * Prognose = Auftrag + beauftragte Nachträge + offene Nachträge (with their offered or checked
 * value). The open ones are also shown on their own, so the forecast is never only one number.
 */

export interface AwardStage {
  /** „Trockenbau", „Los 2 Fassade". */
  name: string;
  kg: string | null;
  /** From the Kostenberechnung or entered; `null` = none. */
  budget: number | null;
  vertrag: Agreement | null;
  nachtraege: readonly ChangeOrder[];
  rechnungen: readonly Invoice[];
  /**
   * The Vergabe this contract came from has withdrawn its Auftrag: the row still counts the
   * contract — whether it stands is the planner's call — but says so, never silently.
   */
  auftragZurueckgenommen?: boolean;
}

export interface CostRow {
  name: string;
  kg: string | null;
  budget: number | null;
  auftrag: number | null;
  ntBeauftragt: number;
  ntOffen: number;
  /** Nachträge whose value is missing (no prices yet): counted, not added. */
  ntOhneWert: number;
  prognose: number | null;
  /** Σ checked amounts of signed-off invoices (cumulative: the last one's leistung). */
  abgerechnet: number | null;
  abweichungBudget: number | null;
  abweichungProzent: number | null;
  /** The Vergabe withdrew the Auftrag this row still counts. */
  auftragZurueckgenommen: boolean;
}

const r2 = (n: number) => Math.round(n * 100) / 100;

export function costTracking(awards: readonly AwardStage[]): { zeilen: CostRow[]; summe: CostRow } {
  const lines = awards.map((v) => {
    const contract = v.vertrag ? agreementSum(v.vertrag).summe : null;
    let commissioned = 0;
    let open = 0;
    let withoutValue = 0;
    for (const n of v.nachtraege) {
      if (n.status !== 'beauftragt' && !CHANGE_ORDER_OPEN.includes(n.status)) continue;
      const w = changeOrderValue(n, v.vertrag);
      if (w === null) withoutValue += 1;
      else if (n.status === 'beauftragt') commissioned += w;
      else open += w;
    }
    const forecast = contract === null ? null : r2(contract + commissioned + open);
    const checked = v.rechnungen.filter((r) => r.status === 'geprüft' && r.geprueftNetto !== null);
    const billed = checked.length === 0 ? null : r2(checked.reduce((s, r) => s + (r.geprueftNetto ?? 0), 0));
    const deviation = forecast === null || v.budget === null ? null : r2(forecast - v.budget);
    return {
      name: v.name,
      kg: v.kg,
      budget: v.budget,
      auftrag: contract,
      ntBeauftragt: r2(commissioned),
      ntOffen: r2(open),
      ntOhneWert: withoutValue,
      prognose: forecast,
      abgerechnet: billed,
      abweichungBudget: deviation,
      abweichungProzent: deviation === null || !v.budget ? null : Math.round((deviation / v.budget) * 1000) / 10,
      auftragZurueckgenommen: v.auftragZurueckgenommen === true,
    };
  });
  const sum = (f: (z: CostRow) => number | null): number | null => {
    const w = lines.map(f).filter((x): x is number => x !== null);
    return w.length === 0 ? null : r2(w.reduce((a, b) => a + b, 0));
  };
  const budget = lines.every((z) => z.budget !== null) ? sum((z) => z.budget) : null;
  const forecast = lines.every((z) => z.prognose !== null) ? sum((z) => z.prognose) : null;
  const deviation = budget === null || forecast === null ? null : r2(forecast - budget);
  return {
    zeilen: lines,
    summe: {
      name: 'Summe',
      kg: null,
      budget,
      auftrag: lines.every((z) => z.auftrag !== null) ? sum((z) => z.auftrag) : null,
      ntBeauftragt: sum((z) => z.ntBeauftragt) ?? 0,
      ntOffen: sum((z) => z.ntOffen) ?? 0,
      ntOhneWert: lines.reduce((s, z) => s + z.ntOhneWert, 0),
      prognose: forecast,
      abgerechnet: sum((z) => z.abgerechnet),
      abweichungBudget: deviation,
      abweichungProzent: deviation === null || !budget ? null : Math.round((deviation / budget) * 1000) / 10,
      auftragZurueckgenommen: lines.some((z) => z.auftragZurueckgenommen),
    },
  };
}

/** The default cost tracking sheet (Excel/PDF via `tabelleZuXlsx` / `tabelleZuPdf`). */
export function costTrackingTable(k: ReturnType<typeof costTracking>, header: string[] = []): ConvertedTable {
  const line = (z: CostRow) => ({
    name: z.name,
    kg: z.kg,
    budget: z.budget,
    auftrag: z.auftrag,
    ntBeauftragt: z.ntBeauftragt,
    ntOffen: z.ntOffen,
    prognose: z.prognose,
    abgerechnet: z.abgerechnet,
    abweichung: z.abweichungBudget,
    abweichungProzent: z.abweichungProzent,
    hinweis: z.auftragZurueckgenommen
      ? 'Auftrag in der Vergabe zurückgenommen'
      : z.ntOhneWert > 0 ? `${z.ntOhneWert} Nachtrag/Nachträge ohne Wert` : z.budget === null ? 'kein Budget' : null,
  });
  return {
    name: 'Kostenverfolgung',
    spalten: [
      { key: 'name', label: 'Vergabe' },
      { key: 'kg', label: 'KG' },
      { key: 'budget', label: 'Budget', einheit: '€' },
      { key: 'auftrag', label: 'Auftrag', einheit: '€' },
      { key: 'ntBeauftragt', label: 'Nachträge beauftragt', einheit: '€' },
      { key: 'ntOffen', label: 'Nachträge offen', einheit: '€' },
      { key: 'prognose', label: 'Prognose', einheit: '€' },
      { key: 'abgerechnet', label: 'abgerechnet (geprüft)', einheit: '€' },
      { key: 'abweichung', label: 'Prognose − Budget', einheit: '€' },
      { key: 'abweichungProzent', label: 'Abweichung', einheit: '%' },
      { key: 'hinweis', label: 'Hinweis' },
    ],
    zeilen: [...k.zeilen.map(line), line(k.summe)],
    hinweise: [
      ...header,
      'Prognose = Auftrag + beauftragte + offene Nachträge (geprüfter, sonst angebotener Wert). Netto.',
      'Leer heißt: keine Angabe.',
    ],
  };
}

/** The columns a cost tracking sheet of the office may have — for mapping an own Excel template. */
export const COST_FIELDS = {
  name: ['vergabe', 'gewerk', 'los', 'leistung', 'bezeichnung'],
  kg: ['kg', 'kostengruppe', 'din 276'],
  budget: ['budget', 'kostenberechnung', 'kb', 'kostenanschlag', 'soll'],
  auftrag: ['auftrag', 'auftragssumme', 'vergabesumme', 'auftragswert'],
  ntBeauftragt: ['nachträge beauftragt', 'nachtrag beauftragt', 'nt beauftragt', 'beauftragte nachträge'],
  ntOffen: ['nachträge offen', 'offene nachträge', 'nt offen', 'nachtrag offen'],
  prognose: ['prognose', 'erwartete kosten', 'kostenprognose', 'hochrechnung'],
  abgerechnet: ['abgerechnet', 'abrechnung', 'geprüft', 'abschläge', 'bezahlt'],
  abweichung: ['abweichung', 'differenz', 'mehr/minder'],
} as const;
