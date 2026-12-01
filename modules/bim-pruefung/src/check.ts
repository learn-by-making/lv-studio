import type { CheckModel } from './model.js';
import type { RuleSet } from './rule-set.js';
import {
  type BimFinding,
  type NotRun,
  type CheckReport,
  type CheckResult,
  type RuleRun,
  SEVERITIES,
  type BimSeverity,
} from './types.js';
import { RULE_TEMPLATES } from './templates.js';

/**
 * The check run: a rule set against a model, and a report.
 *
 * Nothing here writes. The model goes in, a report comes out, and the model
 * is the same object it was — the status a planner gives a finding lives in a
 * separate `Statusbuch`, keyed by the finding, so re-running the check finds
 * the same decisions again and no decision can ever reach the model.
 */
export function checkValue(
  ruleSet: RuleSet,
  model: CheckModel,
  options: { vorher?: CheckModel } = {},
): CheckReport {
  const ran: RuleRun[] = [];
  const notRun: NotRun[] = [];
  const results: CheckResult[] = [];

  for (const rule of ruleSet.regeln) {
    if (!rule.aktiv) {
      notRun.push({ regelId: rule.id, titel: rule.titel, grund: 'ausgeschaltet' });
      continue;
    }
    const template = RULE_TEMPLATES[rule.parameter.vorlage];
    if (!template) {
      notRun.push({
        regelId: rule.id,
        titel: rule.titel,
        grund: `Vorlage „${String(rule.parameter.vorlage)}“ unbekannt`,
      });
      continue;
    }
    let answer: ReturnType<typeof template.pruefe>;
    try {
      answer = template.pruefe(rule, { modell: model, vorher: options.vorher });
    } catch (error) {
      // A partial run is a result: one broken rule does not stop the others.
      notRun.push({
        regelId: rule.id,
        titel: rule.titel,
        grund: `Fehler beim Prüfen: ${(error as Error).message}`,
      });
      continue;
    }
    if (!answer.lief) {
      notRun.push({ regelId: rule.id, titel: rule.titel, grund: answer.grund });
      continue;
    }
    ran.push({
      regelId: rule.id,
      titel: rule.titel,
      vorlage: rule.parameter.vorlage,
      schwere: rule.schwere,
      anwendung: answer.anwendung,
      ergebnisse: answer.ergebnisse.length,
      hinweise: answer.hinweise,
    });
    results.push(...answer.ergebnisse);
  }

  // Two elements sharing a GlobalId would share a finding key, and one
  // decision would silently cover both. The second and later get `#2`, `#3`
  // in file order; the first keeps the plain key.
  const seen = new Map<string, number>();
  for (const entry of results) {
    const count = (seen.get(entry.schluessel) ?? 0) + 1;
    seen.set(entry.schluessel, count);
    if (count > 1) entry.schluessel = `${entry.schluessel}#${count}`;
  }

  const groups = ran.map((run) => {
    const byFinding: Partial<Record<BimFinding, CheckResult[]>> = {};
    for (const entry of results.filter((e) => e.regelId === run.regelId)) {
      const list = byFinding[entry.befund] ?? [];
      list.push(entry);
      byFinding[entry.befund] = list;
    }
    return { regelId: run.regelId, titel: run.titel, schwere: run.schwere, nachBefund: byFinding };
  });
  // Most severe first, then in rule-set order.
  groups.sort((a, b) => SEVERITIES.indexOf(a.schwere) - SEVERITIES.indexOf(b.schwere));

  const bySeverity = Object.fromEntries(SEVERITIES.map((s) => [s, 0])) as Record<BimSeverity, number>;
  const byFinding: Partial<Record<BimFinding, number>> = {};
  for (const entry of results) {
    bySeverity[entry.schwere] += 1;
    byFinding[entry.befund] = (byFinding[entry.befund] ?? 0) + 1;
  }

  const invalid = model.globalIdHinweise();
  const modelHints =
    invalid.length === 0
      ? []
      : [
          `GlobalId ungültig (${[...new Set(invalid.map((i) => i.globalId.length))].join('/')} statt 22 Zeichen) bei ${invalid.length} Objekt(en) — gelesen und geprüft; Statusbuch, BCF und Modellvergleich hängen an der GlobalId.`,
        ];

  return {
    regelsatz: ruleSet.name,
    datei: model.datei,
    ...(modelHints.length > 0 ? { modellHinweise: modelHints } : {}),
    ran,
    notRun,
    ergebnisse: results,
    gruppen: groups,
    zaehler: { gesamt: results.length, nachSchwere: bySeverity, nachBefund: byFinding },
  };
}

/* ------------------------------------------------------------- status */

/**
 * The planner's decision on a finding, Solibri-style.
 *
 * `offen` — not looked at. `akzeptiert` — seen, fine as it is (a reason is
 * required: „accepted" with no reason is a dismissal nobody can review).
 * `abgelehnt` — seen, the model must change. `erledigt` — the change was made.
 */
export const STATUS = ['offen', 'akzeptiert', 'abgelehnt', 'erledigt'] as const;
export type Status = (typeof STATUS)[number];

export interface StatusEntry {
  status: Status;
  grund: string;
  /** ISO time, passed in — this module reads no clock. */
  zeit: string;
  /** The finding's text when the decision was taken, so a stale one can be recognised. */
  text: string;
}

/** Decisions by finding key. Stored next to the report, never in the model. */
export type StatusBook = Record<string, StatusEntry>;

export class StatusError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'StatusFehler';
  }
}

export function setFindingStatus(
  book: StatusBook,
  result: Pick<CheckResult, 'schluessel' | 'text'>,
  status: Status,
  time: string,
  reason = '',
): StatusBook {
  if (status === 'akzeptiert' && reason.trim() === '') {
    throw new StatusError('Akzeptieren braucht einen Grund.');
  }
  return {
    ...book,
    [result.schluessel]: { status, grund: reason.trim(), zeit: time, text: result.text },
  };
}

export interface ResultWithStatus extends CheckResult {
  status: Status;
  statusGrund: string;
}

export interface StatusComparison {
  ergebnisse: ResultWithStatus[];
  /**
   * Decisions whose finding this run did not produce any more. Reported, not
   * deleted and not turned into „erledigt": the finding may be gone because
   * the model was fixed — or because the rule was switched off.
   */
  nichtMehrGefunden: { schluessel: string; eintrag: StatusEntry }[];
  nachStatus: Record<Status, number>;
}

/** Put the stored decisions onto a fresh report. Re-running keeps them by key. */
export function withStatus(report: CheckReport, book: StatusBook): StatusComparison {
  const keys = new Set(report.ergebnisse.map((e) => e.schluessel));
  const results = report.ergebnisse.map((entry) => {
    const stored = book[entry.schluessel];
    return { ...entry, status: stored?.status ?? 'offen', statusGrund: stored?.grund ?? '' };
  });
  const byStatus = Object.fromEntries(STATUS.map((s) => [s, 0])) as Record<Status, number>;
  for (const entry of results) byStatus[entry.status] += 1;
  return {
    ergebnisse: results,
    nichtMehrGefunden: Object.entries(book)
      .filter(([key]) => !keys.has(key))
      .map(([keyText, statusEntry]) => ({ schluessel: keyText, eintrag: statusEntry })),
    nachStatus: byStatus,
  };
}
