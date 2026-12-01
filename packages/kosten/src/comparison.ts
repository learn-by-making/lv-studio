import {
  type CostFinding,
  type CostEvidence,
  finding,
  eur,
  fmtPercent,
  type CostRules,
  type NotChecked,
  type RuleValue,
  ruleText,
  round2,
  defaultRules,
} from './base.js';
import { type CostCalculation, costGroupBelow } from './cost-calculation.js';
import type { AssignedPosition, CostAssignment } from './assignment.js';

/**
 * Kostenabgleich: KB amount against the LV sum, per cost group and per Gewerk.
 *
 * The LV sum counts only positions with both a price and a quantity. The
 * others are counted, never priced as 0, and a sum with gaps says
 * „ohne Preis — Summe unvollständig". The band is a plausibility band shipped
 * `vorbelegt`; a row outside it is „auffällig", never „falsch".
 */

export interface LvSum {
  /** EP × Menge over the positions that have both. */
  summe: number;
  positionen: number;
  ohnePreis: number;
  ohneMenge: number;
  /** Positions whose assignment is only a proposal. */
  vorschlag: number;
  vollstaendig: boolean;
}

export type ComparisonStatus = 'im-band' | 'auffaellig' | 'nicht-geprueft';

export interface ComparisonRow {
  art: 'kg' | 'gewerk';
  schluessel: string;
  /** KG name from the file, or the Gewerk. */
  name: string | null;
  kb: number | null;
  lv: LvSum;
  /** LV − KB; `null` when the KB has no amount. */
  differenz: number | null;
  differenzProzent: number | null;
  status: ComparisonStatus;
  grund: string;
}

export interface CostComparison {
  kg: ComparisonRow[];
  gewerke: ComparisonRow[];
  ohneKg: AssignedPosition[];
  ohneGewerk: AssignedPosition[];
  toleranz: RuleValue;
  befunde: CostFinding[];
  nichtGeprueft: NotChecked[];
}

export function lvSum(positionList: readonly AssignedPosition[], kindWord: 'kg' | 'gewerk'): LvSum {
  let sum = 0;
  let withoutPrice = 0;
  let withoutQuantity = 0;
  let proposal = 0;
  for (const z of positionList) {
    const p = z.position;
    if (p.ep === null) withoutPrice += 1;
    if (p.menge === null) withoutQuantity += 1;
    if (p.ep !== null && p.menge !== null) sum += p.ep * p.menge;
    const from = kindWord === 'kg' ? z.kgAus : z.gewerkAus;
    if (from?.herkunft === 'vorschlag') proposal += 1;
  }
  return {
    summe: round2(sum),
    positionen: positionList.length,
    ohnePreis: withoutPrice,
    ohneMenge: withoutQuantity,
    vorschlag: proposal,
    vollstaendig: positionList.length > 0 && withoutPrice === 0 && withoutQuantity === 0,
  };
}

/** „3 ohne Preis, 1 ohne Menge — Summe unvollständig" or `null`. */
export function gaps(lv: LvSum): string | null {
  if (lv.vollstaendig || lv.positionen === 0) return null;
  const pieces: string[] = [];
  if (lv.ohnePreis > 0) pieces.push(`${lv.ohnePreis} ohne Preis`);
  if (lv.ohneMenge > 0) pieces.push(`${lv.ohneMenge} ohne Menge`);
  return `${pieces.join(', ')} — Summe unvollständig`;
}

function rateRow(
  kindWord: 'kg' | 'gewerk',
  keyText: string,
  name: string | null,
  kb: number | null,
  inKb: boolean,
  lv: LvSum,
  tolerance: RuleValue,
  kbGap: string | null = null,
): ComparisonRow {
  const difference = kb === null ? null : round2(lv.summe - kb);
  const differencePercent =
    difference === null || kb === null || kb === 0 ? null : round2((difference / kb) * 100);
  const base = { art: kindWord, schluessel: keyText, name, kb, lv, differenz: difference, differenzProzent: differencePercent };
  const notMatching = (reason: string): ComparisonRow => ({ ...base, status: 'nicht-geprueft', grund: reason });
  if (!inKb) return notMatching('nicht in der Kostenberechnung');
  if (kbGap) return notMatching(kbGap);
  if (kb === null) return notMatching('Kostenberechnung ohne Betrag');
  if (lv.positionen === 0) return notMatching('keine LV-Position zugeordnet');
  if (tolerance.value === null) return notMatching('Toleranz nicht gesetzt — nicht angewendet');
  const bandValue = tolerance.value;
  const gapsText = gaps(lv);
  if (differencePercent === null) {
    // KB amount 0: any LV amount is outside every band.
    return lv.summe > 0
      ? { ...base, status: 'auffaellig', grund: 'Kostenberechnung 0 €, LV mit Betrag' }
      : notMatching('Kostenberechnung 0 €');
  }
  if (gapsText) {
    // Missing prices can only raise the LV sum; above the band is therefore certain.
    if (differencePercent > bandValue) {
      return {
        ...base,
        status: 'auffaellig',
        grund: `schon ohne die fehlenden Preise über der Toleranz (${gapsText})`,
      };
    }
    return notMatching(gapsText);
  }
  if (Math.abs(differencePercent) > bandValue) {
    return {
      ...base,
      status: 'auffaellig',
      grund: `${differencePercent > 0 ? 'über' : 'unter'} der Toleranz ±${bandValue} %`,
    };
  }
  return { ...base, status: 'im-band', grund: `innerhalb ±${bandValue} %` };
}

export function costCheck(
  kb: CostCalculation,
  assignment: CostAssignment,
  rules: CostRules = defaultRules(),
): CostComparison {
  const tolerance = rules.toleranzProzent;
  const kg: ComparisonRow[] = [];
  const trades: ComparisonRow[] = [];

  for (const g of kb.gruppen) {
    const assignedTo = assignment.positionen.filter((z) => z.kg !== null && costGroupBelow(z.kg, g.kg));
    const gap =
      g.wert === null && g.ohneBetrag > 0
        ? `Kostenberechnung: ${g.ohneBetrag} Zeile(n) ohne Betrag — Summe unvollständig`
        : null;
    kg.push(
      rateRow('kg', g.kg, g.name, g.wert, true, lvSum(assignedTo, 'kg'), tolerance, gap),
    );
  }
  const knownCostGroups = new Set(kb.gruppen.map((g) => g.kg));
  const foreignCostGroups = [...new Set(assignment.positionen.map((z) => z.kg))].filter(
    (k): k is string => k !== null && !knownCostGroups.has(k),
  );
  for (const k of foreignCostGroups.sort()) {
    const assignedTo = assignment.positionen.filter((z) => z.kg === k);
    kg.push(rateRow('kg', k, null, null, false, lvSum(assignedTo, 'kg'), tolerance));
  }

  for (const g of kb.gewerke) {
    const assignedTo = assignment.positionen.filter((z) => z.gewerk === g.gewerk);
    const gap =
      g.ohneBetrag > 0
        ? `Kostenberechnung: ${g.ohneBetrag} Zeile(n) ohne Betrag — Summe unvollständig`
        : null;
    trades.push(
      rateRow(
        'gewerk',
        g.gewerk,
        g.gewerk,
        g.summe,
        true,
        lvSum(assignedTo, 'gewerk'),
        tolerance,
        gap,
      ),
    );
  }
  const knownTrades = new Set(kb.gewerke.map((g) => g.gewerk));
  const foreignTrades = [...new Set(assignment.positionen.map((z) => z.gewerk))].filter(
    (g): g is string => g !== null && !knownTrades.has(g),
  );
  for (const g of foreignTrades) {
    const assignedTo = assignment.positionen.filter((z) => z.gewerk === g);
    trades.push(
      rateRow('gewerk', g, g, null, false, lvSum(assignedTo, 'gewerk'), tolerance),
    );
  }

  const findings: CostFinding[] = [];
  const notChecked: NotChecked[] = [];
  let run = 0;
  for (const z of [...kg, ...trades]) {
    const what = z.art === 'kg' ? `KG ${z.schluessel}` : `Gewerk „${z.schluessel}“`;
    if (z.status === 'nicht-geprueft') {
      notChecked.push({ was: what, grund: z.grund });
      continue;
    }
    if (z.status !== 'auffaellig') continue;
    const evidenceList: CostEvidence[] = [
      { label: 'Kostenberechnung', value: eur(z.kb) },
      { label: 'LV (EP × Menge)', value: eur(z.lv.summe) },
      { label: 'Differenz', value: `${eur(z.differenz)} (${fmtPercent(z.differenzProzent)})` },
      { label: 'Toleranz', value: ruleText(tolerance) },
    ];
    const l = gaps(z.lv);
    if (l) evidenceList.push({ label: 'Lücken', value: l });
    if (z.lv.vorschlag > 0) {
      evidenceList.push({
        label: 'Zuordnung',
        value: `${z.lv.vorschlag} Position(en) nur per Vorschlag`,
      });
    }
    findings.push(
      finding(
        'auffaellig',
        `${z.art}:${z.schluessel}`,
        `${what}: LV-Summe auffällig gegenüber der Kostenberechnung (${z.grund}).`,
        evidenceList,
        ++run,
      ),
    );
  }
  return {
    kg,
    gewerke: trades,
    ohneKg: assignment.ohneKg,
    ohneGewerk: assignment.ohneGewerk,
    toleranz: tolerance,
    befunde: findings,
    nichtGeprueft: notChecked,
  };
}
