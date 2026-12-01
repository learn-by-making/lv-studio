import { namesWord, ruleFor, type ComparisonRule } from './comparison-rules.js';
import {
  type CostFinding,
  finding,
  eur,
  fmtPercent,
  fmtNumber,
  type CostRules,
  type NotChecked,
  type RuleValue,
  ruleText,
  round2,
  defaultRules,
} from './base.js';
import { type KbRow, type CostCalculation, costGroupBelow } from './cost-calculation.js';
import { normalUnit } from './estimated-prices.js';
import type { AssignedPosition, CostAssignment } from './assignment.js';

/**
 * Kostenberechnung against the LV in **quantities and prices**, per cost group
 * that the Kostenberechnung prices as a Kennwert (Menge × €/Einheit).
 *
 * A difference in money has two causes, and the planner has to see which:
 *
 *   Differenz    = Betrag LV − Betrag KB
 *   Mengeneffekt = (Leitmenge LV − Menge KB) × Kennwert KB
 *   Preiseffekt  = (Kennwert LV − Kennwert KB) × Leitmenge LV
 *
 * The two effects add up to the difference exactly. The Kennwert of the KB is
 * its amount divided by its quantity (not the EP column) so that the identity
 * holds even where the file rounds. The Kennwert of the LV is the sum of every
 * position assigned to the cost group divided by the lead quantity — skirting,
 * Nebenleistungen and Zulagen are part of the Kennwert, which is the point of
 * a Kennwert.
 *
 * The lead quantity is a choice. Several positions in the KB's unit often
 * measure the same surface (primer, screed, covering): adding them up would
 * count the floor three times. The default is the one with the largest
 * quantity, it is marked as the default, and the planner can name another.
 *
 * Each position's ratio to the lead quantity (0,42 m Sockel je m²) and its
 * share of the Kennwert (€ je m²) is the breakdown read out of this LV —
 * measured, not assumed. Missing is never 0: a missing quantity or price
 * leaves the effect it would need empty and says why.
 */

export interface KeyFigurePart {
  key: string;
  oz: string;
  kurztext: string;
  einheit: string | null;
  menge: number | null;
  ep: number | null;
  /** EP × Menge; `null` when either is missing. */
  gp: number | null;
  /** Menge ÷ Leitmenge (any unit: m je m², St je m²). */
  verhaeltnis: number | null;
  /** GP ÷ Leitmenge: what this position adds to the Kennwert, € je KB-Einheit. */
  anteil: number | null;
  leit: boolean;
}

export type KeyFigureCause = 'menge' | 'preis' | 'beide' | 'keine';

export interface KeyFigureRow {
  kg: string;
  name: string | null;
  kb: {
    menge: number | null;
    einheit: string | null;
    /** Betrag ÷ Menge. */
    kennwert: number | null;
    betrag: number | null;
    zeilen: number[];
  };
  lv: {
    leitmenge: number | null;
    leitKey: string | null;
    /** How the lead quantity was chosen, in words. */
    leitWeg: string;
    /** Sum of EP × Menge over the positions that have both. */
    betrag: number;
    positionen: number;
    ohnePreis: number;
    ohneMenge: number;
    kennwert: number | null;
  };
  bestandteile: KeyFigurePart[];
  mengenDifferenz: number | null;
  mengenProzent: number | null;
  kennwertDifferenz: number | null;
  kennwertProzent: number | null;
  differenz: number | null;
  differenzProzent: number | null;
  mengenEffekt: number | null;
  preisEffekt: number | null;
  /** Which effect carries the difference (≥ two thirds of it), `beide` otherwise. */
  ursache: KeyFigureCause | null;
  status: 'im-band' | 'auffaellig' | 'nicht-geprueft';
  /** Why the status, or why something stays empty. */
  grund: string;
}

export interface KeyFigureComparison {
  zeilen: KeyFigureRow[];
  /** Cost groups whose rows carry no single quantity: compared in money only (Kostenabgleich). */
  nurBetrag: NotChecked[];
  toleranz: RuleValue;
  befunde: CostFinding[];
}

export interface KeyFigureOptions {
  /** The planner's lead position per cost group: `{ '352': '<position key>' }`. */
  leitpositionen?: Readonly<Record<string, string>>;
  /** The own setting per cost group (`vergleichsregeln.ts`): used when the planner chose none. */
  eigeneRegeln?: readonly ComparisonRule[];
  regeln?: CostRules;
}

const percent = (part: number | null, base: number | null): number | null =>
  part === null || base === null || base === 0 ? null : round2((part / base) * 100);

/** The KB rows booked directly on a cost group, when they carry one quantity in one unit. */
function kbQuantity(
  lines: readonly KbRow[],
): { menge: number; einheit: string; betrag: number | null } | { grund: string } {
  if (lines.length === 0) return { grund: 'keine eigene Zeile in der Kostenberechnung' };
  const withoutQuantity = lines.filter((z) => z.menge === null || !z.einheit);
  if (withoutQuantity.length > 0) {
    return {
      grund: `Kostenberechnung ohne Menge und Einheit (Zeile ${withoutQuantity.map((z) => z.zeile).join(', ')})`,
    };
  }
  const units = [...new Set(lines.map((z) => normalUnit(z.einheit)))];
  if (units.length > 1) {
    return {
      grund: `Kostenberechnung führt diese KG in mehreren Einheiten (${lines.map((z) => z.einheit).join(', ')}) — keine eine Menge`,
    };
  }
  const withoutAmount = lines.some((z) => z.betrag === null);
  return {
    menge: round2(lines.reduce((s, z) => s + (z.menge as number), 0)),
    einheit: lines[0]?.einheit as string,
    betrag: withoutAmount ? null : round2(lines.reduce((s, z) => s + (z.betrag as number), 0)),
  };
}

/** Each position goes to the deepest cost group with its own quantity rows that contains it. */
function distribute(
  quantityCostGroups: readonly string[],
  positionList: readonly AssignedPosition[],
): Map<string, AssignedPosition[]> {
  const out = new Map<string, AssignedPosition[]>(quantityCostGroups.map((k) => [k, []]));
  for (const z of positionList) {
    if (z.kg === null) continue;
    const kg = z.kg;
    const target = quantityCostGroups.filter((k) => costGroupBelow(kg, k)).sort((a, b) => b.length - a.length)[0];
    if (target) out.get(target)?.push(z);
  }
  return out;
}

function causeOf(difference: number, quantityEffect: number, priceEffect: number): KeyFigureCause {
  if (Math.abs(difference) < 0.005) return 'keine';
  const m = Math.abs(quantityEffect);
  const p = Math.abs(priceEffect);
  if (m >= 2 * p) return 'menge';
  if (p >= 2 * m) return 'preis';
  return 'beide';
}

export const CAUSE_TEXT: Record<KeyFigureCause, string> = {
  menge: 'vor allem Menge',
  preis: 'vor allem Kennwert (Preis)',
  beide: 'Menge und Kennwert',
  keine: 'keine Abweichung',
};

export function keyFigureComparison(
  kb: CostCalculation,
  assignment: CostAssignment,
  options: KeyFigureOptions = {},
): KeyFigureComparison {
  const rules = options.regeln ?? defaultRules();
  const tolerance = rules.toleranzProzent;
  const amountOnly: NotChecked[] = [];
  const candidates: {
    kg: string;
    name: string | null;
    zeilen: KbRow[];
    menge: ReturnType<typeof kbQuantity>;
  }[] = [];
  for (const g of kb.gruppen) {
    if (g.zeilen.length === 0) continue;
    const lines = kb.zeilen.filter((z) => g.zeilen.includes(z.zeile));
    const quantity = kbQuantity(lines);
    if ('grund' in quantity) {
      amountOnly.push({ was: `KG ${g.kg}`, grund: `${quantity.grund} — nur im Betrag verglichen` });
      continue;
    }
    candidates.push({ kg: g.kg, name: g.name, zeilen: lines, menge: quantity });
  }
  const toCostGroup = distribute(
    candidates.map((k) => k.kg),
    assignment.positionen,
  );

  const lines: KeyFigureRow[] = [];
  const findings: CostFinding[] = [];
  let run = 0;
  for (const k of candidates) {
    if ('grund' in k.menge) continue;
    const { menge: mKb, einheit: unit, betrag: bKb } = k.menge;
    const kfKb = bKb === null || mKb === 0 ? null : round2(bKb / mKb);
    const assignedTo = toCostGroup.get(k.kg) ?? [];
    const ps = assignedTo.map((z) => z.position);
    let amount = 0;
    let withoutPrice = 0;
    let withoutQuantity = 0;
    for (const p of ps) {
      if (p.ep === null) withoutPrice += 1;
      if (p.menge === null) withoutQuantity += 1;
      if (p.ep !== null && p.menge !== null) amount += p.ep * p.menge;
    }
    amount = round2(amount);

    // The lead quantity: the planner's position, else the largest in the KB's unit.
    const inUnit = ps.filter(
      (p) => p.menge !== null && normalUnit(p.einheit) === normalUnit(unit),
    );
    const chosen = options.leitpositionen?.[k.kg];
    let guide = chosen ? ps.find((p) => p.key === chosen) : undefined;
    let guidePath: string;
    if (chosen && !guide) {
      guidePath = 'die gewählte Leitposition ist dieser KG nicht mehr zugeordnet';
    } else if (guide) {
      guidePath =
        guide.menge === null
          ? `Leitposition ${guide.oz} (Planer) hat keine Menge`
          : normalUnit(guide.einheit) !== normalUnit(unit)
            ? `Leitposition ${guide.oz} (Planer) ist in ${guide.einheit ?? '—'}, die Kostenberechnung in ${unit}`
            : `Menge von ${guide.oz} (vom Planer gewählt)`;
      if (guide.menge === null || normalUnit(guide.einheit) !== normalUnit(unit))
        guide = undefined;
    } else if (ruleFor(options.eigeneRegeln, k.kg)) {
      const rule = ruleFor(options.eigeneRegeln, k.kg) as ComparisonRule;
      const hits = inUnit.filter((p) => namesWord(p.kurztext, rule.leitWort)).sort((a, b) => (b.menge as number) - (a.menge as number));
      guide = hits[0];
      guidePath = guide
        ? `Menge von ${guide.oz} nach eigener Vergleichsregel „${rule.leitWort}“ für KG ${k.kg}${hits.length > 1 ? ` (${hits.length} Positionen passen, die größte gilt)` : ''}`
        : `Eigene Vergleichsregel „${rule.leitWort}“ passt auf keine Position in ${unit} — Mengen nicht verglichen`;
    } else {
      guide = [...inUnit].sort((a, b) => (b.menge as number) - (a.menge as number))[0];
      guidePath = guide
        ? `Menge von ${guide.oz}, größte Menge in ${unit} (default — andere Leitposition wählbar)`
        : ps.length === 0
          ? 'keine LV-Position zugeordnet'
          : `keine zugeordnete Position mit Menge in ${unit}`;
    }
    const guideQuantity = guide ? (guide.menge as number) : null;
    const complete = ps.length > 0 && withoutPrice === 0 && withoutQuantity === 0;
    const kfLv =
      guideQuantity === null || guideQuantity === 0 || !complete ? null : round2(amount / guideQuantity);

    const parts: KeyFigurePart[] = ps.map((p) => {
      const gp = p.ep !== null && p.menge !== null ? round2(p.ep * p.menge) : null;
      return {
        key: p.key,
        oz: p.oz,
        kurztext: p.kurztext,
        einheit: p.einheit,
        menge: p.menge,
        ep: p.ep,
        gp,
        verhaeltnis:
          guideQuantity && p.menge !== null ? Math.round((p.menge / guideQuantity) * 1000) / 1000 : null,
        anteil: guideQuantity && gp !== null ? round2(gp / guideQuantity) : null,
        leit: p.key === guide?.key,
      };
    });

    const quantityDifference = guideQuantity === null ? null : round2(guideQuantity - mKb);
    const keyFigureDifference = kfLv === null || kfKb === null ? null : round2(kfLv - kfKb);
    const difference = bKb === null || !complete ? null : round2(amount - bKb);
    let quantityEffect: number | null = null;
    let priceEffect: number | null = null;
    let cause: KeyFigureCause | null = null;
    if (difference !== null && quantityDifference !== null && kfKb !== null && guideQuantity !== null) {
      quantityEffect = round2((quantityDifference * (bKb as number)) / mKb);
      priceEffect = round2(difference - quantityEffect);
      cause = causeOf(difference, quantityEffect, priceEffect);
    }
    const differencePercent = percent(difference, bKb);

    let statusValue: KeyFigureRow['status'] = 'nicht-geprueft';
    let reason: string;
    const gaps = [
      withoutPrice ? `${withoutPrice} ohne Preis` : '',
      withoutQuantity ? `${withoutQuantity} ohne Menge` : '',
    ]
      .filter(Boolean)
      .join(', ');
    if (ps.length === 0) reason = 'keine LV-Position zugeordnet';
    else if (bKb === null) reason = 'Kostenberechnung ohne Betrag';
    else if (gaps)
      reason = `${gaps} — Betrag und Kennwert des LV unvollständig, Mengen trotzdem verglichen`;
    else if (guideQuantity === null) reason = `${guidePath} — Mengen nicht vergleichbar, nur der Betrag`;
    else if (tolerance.value === null) reason = 'Toleranz nicht gesetzt — nicht angewendet';
    else if (differencePercent === null) reason = 'Kostenberechnung 0 €';
    else if (Math.abs(differencePercent) > tolerance.value) {
      statusValue = 'auffaellig';
      reason = `${differencePercent > 0 ? 'über' : 'unter'} der Toleranz ±${tolerance.value} %${cause ? `, ${CAUSE_TEXT[cause]}` : ''}`;
    } else {
      statusValue = 'im-band';
      reason = `innerhalb ±${tolerance.value} %`;
    }

    const line: KeyFigureRow = {
      kg: k.kg,
      name: k.name,
      kb: {
        menge: mKb,
        einheit: unit,
        kennwert: kfKb,
        betrag: bKb,
        zeilen: k.zeilen.map((z) => z.zeile),
      },
      lv: {
        leitmenge: guideQuantity,
        leitKey: guide?.key ?? null,
        leitWeg: guidePath,
        betrag: amount,
        positionen: ps.length,
        ohnePreis: withoutPrice,
        ohneMenge: withoutQuantity,
        kennwert: kfLv,
      },
      bestandteile: parts,
      mengenDifferenz: quantityDifference,
      mengenProzent: percent(quantityDifference, mKb),
      kennwertDifferenz: keyFigureDifference,
      kennwertProzent: percent(keyFigureDifference, kfKb),
      differenz: difference,
      differenzProzent: differencePercent,
      mengenEffekt: quantityEffect,
      preisEffekt: priceEffect,
      ursache: cause,
      status: statusValue,
      grund: reason,
    };
    lines.push(line);
    if (statusValue === 'auffaellig') {
      findings.push(
        finding(
          'auffaellig',
          `kg:${k.kg}`,
          `KG ${k.kg}: LV gegenüber dem Kennwert der Kostenberechnung auffällig (${reason}).`,
          [
            {
              label: 'Menge KB / LV',
              value: `${fmtNumber(mKb)} / ${fmtNumber(guideQuantity)} ${unit} (${fmtPercent(line.mengenProzent)})`,
            },
            {
              label: 'Kennwert KB / LV',
              value: `${eur(kfKb)} / ${eur(kfLv)} je ${unit} (${fmtPercent(line.kennwertProzent)})`,
            },
            { label: 'Differenz', value: `${eur(difference)} (${fmtPercent(differencePercent)})` },
            { label: 'davon Menge', value: eur(quantityEffect) },
            { label: 'davon Kennwert', value: eur(priceEffect) },
            { label: 'Leitmenge', value: guidePath },
            { label: 'Toleranz', value: ruleText(tolerance) },
          ],
          ++run,
        ),
      );
    }
  }
  return { zeilen: lines, nurBetrag: amountOnly, toleranz: tolerance, befunde: findings };
}
