/**
 * Vergabeart: EU-weit or national per Los, the 80/20 contingent, and whether
 * the chosen procedure fits the value. Reports; changes nothing.
 */
import type { ScheduleLot } from './construction-schedule.js';
import { type ScheduleFinding, finding, euro, type NotChecked, percent } from './finding.js';
import { workingDaysBetween, type IsoDate, plusKT } from './calendar.js';
import { forwards } from './chain.js';
import { type LotPlanning, lots as loseVon, type Schedule } from './plan';
import { quoteText } from './rule.js';
import { type ScheduleRange, type DateRail, PROCEDURE, type ProcedureKind } from './procedure.js';

export interface TotalValue {
  /** Sum of the Lose that have a value. */
  summe: number;
  vollstaendig: boolean;
  /** Lose without any estimate. */
  ohneWert: string[];
  /** Lose where only some Vorgänge carry an estimate. */
  teilweise: string[];
}

export function totalValue(lots: ScheduleLot[]): TotalValue {
  let sumValue = 0;
  const withoutValue: string[] = [];
  const partial: string[] = [];
  for (const l of lots) {
    if (l.kostenschaetzung === null) withoutValue.push(l.id);
    else {
      sumValue += l.kostenschaetzung;
      if (l.ohneKosten.length > 0) partial.push(l.id);
    }
  }
  return { summe: sumValue, vollstaendig: withoutValue.length === 0, ohneWert: withoutValue, teilweise: partial };
}

export type ProcedureSource = 'planer' | 'vorschlag' | 'vorlaeufig';

export interface LotAward {
  losId: string;
  /** `null` = cannot be decided (total incomplete or threshold not set). */
  bereich: ScheduleRange | null;
  imKontingent: boolean;
  verfahren: ProcedureKind;
  verfahrenQuelle: ProcedureSource;
  grund: string;
}

export interface AwardResult {
  gesamtwert: TotalValue;
  schwelle: number | null;
  /** `null` = undecided. */
  euWeit: boolean | null;
  lose: LotAward[];
  befunde: ScheduleFinding[];
  nichtGeprueft: NotChecked[];
}

const PROPOSAL_WORD: Record<ScheduleRange, ProcedureKind> = {
  eu: 'offenes-verfahren',
  national: 'oeffentliche-ausschreibung',
  privat: 'preisanfrage',
};

export function decideAward(plan: Schedule): AwardResult {
  const e = plan.einstellungen;
  const all = loseVon(plan);
  const gw = totalValue(all);
  const findings: ScheduleFinding[] = [];
  const notChecked: NotChecked[] = [];
  const threshold = e.schwellenwertBau.value;
  const planning = (id: string): LotPlanning =>
    plan.lose.find((l) => l.losId === id) ?? {
      losId: id,
      verfahren: null,
      terminschieneId: null,
      imKontingent: false,
    };

  let euWide: boolean | null = null;
  if (e.auftraggeber === 'privat') {
    euWide = false;
  } else {
    if (gw.ohneWert.length > 0) {
      findings.push(
        finding(
          'gesamtwert-unvollstaendig',
          'fehler',
          `Gesamtwert unvollständig: ${gw.ohneWert.length} Los(e) ohne Kostenschätzung. EU-weit oder national wird nicht entschieden.`,
          { bekannteSumme: gw.summe, loseOhneWert: gw.ohneWert.join(', '), schwelle: threshold },
        ),
      );
    }
    for (const id of gw.teilweise) {
      const l = all.find((x) => x.id === id)!;
      findings.push(
        finding(
          'loswert-teilweise',
          'hinweis',
          `Los ${l.gewerkName}: nur ein Teil der Vorgänge hat eine Kostenschätzung; als Loswert gilt die Summe der vorhandenen.`,
          { loswert: l.kostenschaetzung, vorgaengeOhneWert: l.ohneKosten.join(', ') },
          { losId: id },
        ),
      );
    }
    if (threshold === null) {
      notChecked.push({
        pruefung: 'EU-Schwellenwert',
        grund: 'Schwellenwert nicht gesetzt; nicht angewendet',
      });
    } else if (gw.vollstaendig) {
      euWide = gw.summe >= threshold;
    }
    if (e.auftraggeber === 'sektor') {
      findings.push(
        finding(
          'sektor-nicht-abgebildet',
          'hinweis',
          'Sektorenauftraggeber: Verfahrenswahl und Fristen der SektVO sind nicht abgebildet; die Terminschienen der VOB/A EU dienen als Annäherung.',
          { auftraggeber: 'sektor' },
        ),
      );
    }
  }

  const results: LotAward[] = all.map((l) => {
    const p = planning(l.id);
    let range: ScheduleRange | null;
    let reason: string;
    if (e.auftraggeber === 'privat') {
      range = 'privat';
      reason = 'Privater Auftraggeber: kein Vergaberecht, Verfahren frei wählbar';
    } else if (euWide === null) {
      range = null;
      reason = threshold === null ? 'Schwellenwert nicht gesetzt' : 'Gesamtwert unvollständig';
    } else if (euWide && p.imKontingent) {
      range = 'national';
      reason = 'Im 80/20-Kontingent: nationale Vergabe';
    } else if (euWide) {
      range = 'eu';
      reason = `Gesamtwert ${euro(gw.summe)} erreicht den Schwellenwert ${euro(threshold!)}`;
    } else {
      range = 'national';
      reason = `Gesamtwert ${euro(gw.summe)} unter dem Schwellenwert ${euro(threshold!)}`;
    }
    let procedure: ProcedureKind;
    let source: ProcedureSource;
    if (p.verfahren) {
      procedure = p.verfahren;
      source = 'planer';
    } else if (range) {
      procedure = PROPOSAL_WORD[range];
      source = 'vorschlag';
    } else {
      // Safe side while undecided: the longer EU deadlines. Marked as provisional.
      procedure = 'offenes-verfahren';
      source = 'vorlaeufig';
    }
    return {
      losId: l.id,
      bereich: range,
      imKontingent: p.imKontingent,
      verfahren: procedure,
      verfahrenQuelle: source,
      grund: reason,
    };
  });

  // Consistency of the chosen procedure with the value.
  for (const v of results) {
    const l = all.find((x) => x.id === v.losId)!;
    const info = PROCEDURE[v.verfahren];
    if (v.imKontingent && euWide === false && e.auftraggeber !== 'privat') {
      findings.push(
        finding(
          'kontingent-ohne-wirkung',
          'hinweis',
          `Los ${l.gewerkName} ist im Kontingent, der Gesamtwert liegt aber unter dem Schwellenwert.`,
          { gesamtwert: gw.summe, schwelle: threshold },
          { losId: v.losId },
        ),
      );
    }
    if (v.bereich && info.bereich !== v.bereich) {
      findings.push(
        finding(
          'verfahren-passt-nicht',
          'warnung',
          `Los ${l.gewerkName}: ${info.label} passt nicht zur Vergabeart (${v.bereich === 'eu' ? 'EU-weit' : v.bereich === 'national' ? 'national' : 'privat'}). Die Wahl bleibt bestehen.`,
          {
            verfahren: info.label,
            bereich: v.bereich,
            loswert: l.kostenschaetzung,
            gesamtwert: gw.summe,
            schwelle: threshold,
          },
          { losId: v.losId },
        ),
      );
    }
    if (v.verfahrenQuelle === 'planer' && info.bereich === 'eu' && !info.freiWaehlbar) {
      findings.push(
        finding(
          'verfahren-mit-voraussetzungen',
          'hinweis',
          `Los ${l.gewerkName}: ${info.label} ist nur unter Voraussetzungen zulässig; die Begründung ist zu dokumentieren.`,
          { verfahren: info.label, fundstelle: info.fundstelle ?? null },
          { losId: v.losId },
        ),
      );
    }
    if (v.verfahrenQuelle === 'planer' && info.bereich === 'national') {
      const lw = e.landesWertgrenzen;
      const ruleFor =
        v.verfahren === 'beschraenkte-ausschreibung-ohne-tw'
          ? lw?.beschraenktOhneTw
          : v.verfahren === 'freihaendige-vergabe'
            ? lw?.freihaendig
            : v.verfahren === 'direktauftrag'
              ? lw?.direktauftrag
              : undefined;
      const relevant =
        v.verfahren === 'beschraenkte-ausschreibung-ohne-tw' ||
        v.verfahren === 'freihaendige-vergabe' ||
        v.verfahren === 'direktauftrag';
      if (relevant) {
        if (!ruleFor || ruleFor.value === null) {
          notChecked.push({
            pruefung: `Wertgrenze ${info.label} (${l.gewerkName})`,
            grund: 'Landeswertgrenze nicht gesetzt; nicht angewendet',
          });
        } else if (l.kostenschaetzung === null) {
          notChecked.push({
            pruefung: `Wertgrenze ${info.label} (${l.gewerkName})`,
            grund: 'Loswert fehlt',
          });
        } else if (l.kostenschaetzung > ruleFor.value) {
          findings.push(
            finding(
              'wertgrenze-ueberschritten',
              'warnung',
              `Los ${l.gewerkName}: Loswert über der Wertgrenze für ${info.label}; nur mit Ausnahmegrund zulässig.`,
              {
                loswert: l.kostenschaetzung,
                wertgrenze: ruleFor.value,
                fundstelle: quoteText(ruleFor.citation),
              },
              { losId: v.losId },
            ),
          );
        }
      }
    }
  }
  return { gesamtwert: gw, schwelle: threshold, euWeit: euWide, lose: results, befunde: findings, nichtGeprueft: notChecked };
}

export interface QuotaCheck {
  summe: number;
  /** `null` when the total is incomplete or a rule is not set. */
  budget: number | null;
  /** Share of the total in %, `null` when unknown. */
  anteil: number | null;
  lose: string[];
  befunde: ScheduleFinding[];
  nichtGeprueft: NotChecked[];
}

/** 80/20 check: sum ≤ share of the total, each Los below the per-lot limit. */
export function checkQuota(plan: Schedule, lotIds?: string[]): QuotaCheck {
  const e = plan.einstellungen;
  const all = loseVon(plan);
  const ids = lotIds ?? plan.lose.filter((l) => l.imKontingent).map((l) => l.losId);
  const gw = totalValue(all);
  const findings: ScheduleFinding[] = [];
  const notChecked: NotChecked[] = [];
  let sumValue = 0;
  const limit = e.losgrenze.value;
  for (const id of ids) {
    const l = all.find((x) => x.id === id);
    if (!l) {
      findings.push(
        finding(
          'kontingent-los-unbekannt',
          'fehler',
          `Los „${id}" gibt es im Bauzeitenplan nicht.`,
          { losId: id },
        ),
      );
      continue;
    }
    if (l.kostenschaetzung === null) {
      findings.push(
        finding(
          'kontingent-los-ohne-wert',
          'fehler',
          `Los ${l.gewerkName} hat keine Kostenschätzung; ob es ins Kontingent passt, ist offen.`,
          { losId: id, loswert: null },
          { losId: id },
        ),
      );
      continue;
    }
    sumValue += l.kostenschaetzung;
    if (limit === null) {
      notChecked.push({
        pruefung: `Losgrenze (${l.gewerkName})`,
        grund: 'Losgrenze nicht gesetzt',
      });
    } else if (l.kostenschaetzung >= limit) {
      findings.push(
        finding(
          'kontingent-losgrenze',
          'fehler',
          `Los ${l.gewerkName}: ${euro(l.kostenschaetzung)} liegt nicht unter der Losgrenze von ${euro(limit)}.`,
          {
            loswert: l.kostenschaetzung,
            losgrenze: limit,
            fundstelle: quoteText(e.losgrenze.citation),
          },
          { losId: id },
        ),
      );
    }
  }
  const shareRule = e.kontingentAnteil.value;
  let budget: number | null = null;
  let share: number | null = null;
  if (shareRule === null) {
    notChecked.push({
      pruefung: 'Kontingentanteil',
      grund: 'Anteil nicht gesetzt; nicht angewendet',
    });
  } else if (!gw.vollstaendig) {
    notChecked.push({
      pruefung: 'Kontingentanteil',
      grund: `Gesamtwert unvollständig (ohne Wert: ${gw.ohneWert.join(', ')})`,
    });
  } else if (gw.summe > 0) {
    budget = (gw.summe * shareRule) / 100;
    share = (sumValue / gw.summe) * 100;
    if (sumValue > budget) {
      findings.push(
        finding(
          'kontingent-ueberschritten',
          'fehler',
          `Kontingent überschritten: ${euro(sumValue)} sind ${percent(share)} des Gesamtwerts, zulässig sind ${percent(shareRule)} (${euro(budget)}).`,
          {
            summe: sumValue,
            gesamtwert: gw.summe,
            anteilProzent: Math.round(share * 100) / 100,
            budget,
            fundstelle: quoteText(e.kontingentAnteil.citation),
          },
        ),
      );
    }
  }
  return { summe: sumValue, budget, anteil: share, lose: ids, befunde: findings, nichtGeprueft: notChecked };
}

/** Resolves the project's Terminschiene for a Los. */
export function railFor(
  plan: Schedule,
  p: LotPlanning | undefined,
  procedure: ProcedureKind,
): DateRail | null {
  if (p?.terminschieneId) {
    return plan.terminschienen.find((s) => s.id === p.terminschieneId) ?? null;
  }
  return plan.terminschienen.find((s) => s.verfahren === procedure) ?? null;
}

export interface QuotaCandidate {
  losId: string;
  gewerkName: string;
  loswert: number;
  ausfuehrungsbeginn: IsoDate;
  /** Arbeitstage of slack if awarded EU-wide; negative = EU procedure does not fit. `null` = not computable. */
  reserveEuAT: number | null;
  /** Arbeitstage gained by the national procedure. */
  gewinnAT: number | null;
  gewaehlt: boolean;
  grund: string;
}

export interface QuotaProposal {
  losIds: string[];
  summe: number;
  budget: number | null;
  kandidaten: QuotaCandidate[];
  heuristik: string;
  befunde: ScheduleFinding[];
}

export const QUOTA_HEURISTIC =
  'Vorschlag: Lose unter der Losgrenze, geordnet nach der geringsten Zeitreserve bei EU-weiter Vergabe ' +
  '(frühestes Ende des EU-Verfahrens ab heute gegen den Ausführungsbeginn), dann nach frühem Ausführungsbeginn, ' +
  'dann nach kleinerem Loswert; aufgefüllt, solange das Kontingent reicht. Nationale Verfahren sind kürzer, ' +
  'deshalb hilft das Kontingent dort am meisten, wo die Zeit knapp ist. Entscheidung beim Planer.';

/** A proposal only — nothing is set. Adopt with `setzeKontingent()`. */
export function quotaProposal(plan: Schedule, today: IsoDate): QuotaProposal {
  const e = plan.einstellungen;
  const all = loseVon(plan);
  const gw = totalValue(all);
  const findings: ScheduleFinding[] = [];
  const shareRule = e.kontingentAnteil.value;
  const limit = e.losgrenze.value;
  if (!gw.vollstaendig || shareRule === null || limit === null) {
    findings.push(
      finding(
        'kontingent-kein-vorschlag',
        'hinweis',
        'Kein Kontingentvorschlag: Gesamtwert unvollständig oder Regel nicht gesetzt.',
        { loseOhneWert: gw.ohneWert.join(', ') || null, anteil: shareRule, losgrenze: limit },
      ),
    );
    return {
      losIds: [],
      summe: 0,
      budget: null,
      kandidaten: [],
      heuristik: QUOTA_HEURISTIC,
      befunde: findings,
    };
  }
  const budget = (gw.summe * shareRule) / 100;
  const duration = (procedure: ProcedureKind, lotId: string, startDate: IsoDate): number | null => {
    const s = railFor(plan, undefined, procedure);
    if (!s) return null;
    const r = forwards(
      s.schritte,
      today,
      plan.kalender,
      plan.ist.filter((i) => i.losId === lotId),
    );
    if (!r.ok) return null;
    const end = r.lagen[r.lagen.length - 1]!.ende;
    return workingDaysBetween(end, plusKT(startDate, -1), plan.kalender);
  };
  const candidates: QuotaCandidate[] = [];
  for (const l of all) {
    if (l.kostenschaetzung === null || l.kostenschaetzung >= limit) continue;
    const p = plan.lose.find((x) => x.losId === l.id);
    const euProcedure =
      p?.verfahren && PROCEDURE[p.verfahren].bereich === 'eu' ? p.verfahren : 'offenes-verfahren';
    const reserveEu = duration(euProcedure, l.id, l.ausfuehrungsbeginn);
    const reserveNat = duration('oeffentliche-ausschreibung', l.id, l.ausfuehrungsbeginn);
    candidates.push({
      losId: l.id,
      gewerkName: l.gewerkName,
      loswert: l.kostenschaetzung,
      ausfuehrungsbeginn: l.ausfuehrungsbeginn,
      reserveEuAT: reserveEu,
      gewinnAT: reserveEu !== null && reserveNat !== null ? reserveNat - reserveEu : null,
      gewaehlt: false,
      grund: '',
    });
  }
  candidates.sort(
    (a, b) =>
      (a.reserveEuAT ?? Number.POSITIVE_INFINITY) - (b.reserveEuAT ?? Number.POSITIVE_INFINITY) ||
      a.ausfuehrungsbeginn.localeCompare(b.ausfuehrungsbeginn) ||
      a.loswert - b.loswert,
  );
  let sumValue = 0;
  for (const k of candidates) {
    if (sumValue + k.loswert <= budget) {
      sumValue += k.loswert;
      k.gewaehlt = true;
      k.grund =
        k.reserveEuAT === null
          ? 'Passt ins Kontingent (Reserve nicht berechenbar)'
          : `Reserve bei EU-Vergabe ${k.reserveEuAT} AT; passt ins Kontingent`;
    } else {
      k.grund = `Passt nicht mehr ins Kontingent (Rest ${euro(budget - sumValue)})`;
    }
  }
  return {
    losIds: candidates.filter((k) => k.gewaehlt).map((k) => k.losId),
    summe: sumValue,
    budget,
    kandidaten: candidates,
    heuristik: QUOTA_HEURISTIC,
    befunde: findings,
  };
}
