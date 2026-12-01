/**
 * What a check produces.
 *
 * A finding is a **statement about a number, not a change to it**. Nothing in
 * this package writes a quantity, a price or a text: the whole value of a check
 * is that running it cannot be the reason a figure moved. That is the same
 * division the app keeps between selection and evaluation, and between modules
 * and the LV — one place where a number can change, and it is never here.
 *
 * So every finding carries its own evidence. „Auffällig" with no numbers beside
 * it is a verdict the planner has to take on trust, and a check nobody trusts
 * gets switched off.
 */

/**
 * How much a finding is claiming.
 *
 * Deliberately three, and deliberately not „error". The hardest thing a
 * quantity check can honestly say is „this looks wrong, look at it" — whether
 * it *is* wrong is a question about the building. `fehler` is reserved for the
 * cases where the LV contradicts itself, which is a fact and not a judgement.
 */
export const severities = ['hinweis', 'auffaellig', 'fehler'] as const;
export type Severity = (typeof severities)[number];

/** One number behind a verdict, as it should be shown. */
export interface Evidence {
  label: string;
  value: string;
}

export interface Finding {
  /** Stable within one run, so a row can be addressed and dismissed. */
  id: string;
  /** Which check said this. */
  check: CheckId;
  severity: Severity;
  /** The headline. One sentence, no jargon. */
  text: string;
  /** What it means and what to look at. One sentence. */
  hint: string;
  /**
   * Where to go: the position, and the row inside it when there is one. A
   * finding about a title has no position; its `positionKey` is `titel:<key>`
   * and `oz` the title number.
   */
  at: { positionKey: string; oz: string; roomId?: string };
  /** The numbers the verdict rests on. Never empty. */
  evidence: Evidence[];
  /**
   * What it asks of the planner, where it is not a task („Hinweise“): `fehlt` with
   * `missing: 'menge'` — a missing quantity, counted once among the missing values of the LV.
   */
  role?: 'fehlt';
  missing?: 'menge';
}

export const checkIds = [
  'ohneQuelle',
  'nullmenge',
  'abzugsanteil',
  'verhaeltnis',
  'ausreisser',
  'relation',
  'ozDoppelt',
  'ozLuecke',
  'titelLeer',
  'ohneKurztext',
  'ohneEinheit',
] as const;
export type CheckId = (typeof checkIds)[number];

export const CHECK_LABEL: Record<CheckId, string> = {
  ohneQuelle: 'Menge ohne Quelle',
  nullmenge: 'Nullmenge',
  abzugsanteil: 'Abzüge über Grenzwert',
  verhaeltnis: 'Mengenverhältnis',
  ausreisser: 'Ausreißer im Vergleich',
  relation: 'Relation verletzt',
  ozDoppelt: 'Doppelte OZ',
  ozLuecke: 'OZ-Lücke',
  titelLeer: 'Titel ohne Positionen',
  ohneKurztext: 'Position ohne Kurztext',
  ohneEinheit: 'Position ohne Einheit',
};

export const SEVERITY_LABEL: Record<Severity, string> = {
  hinweis: 'Hinweis',
  auffaellig: 'auffällig',
  fehler: 'Widerspruch',
};

/** Most serious first, then by OZ, so the list reads top-down. */
export function sortFindings(findings: readonly Finding[]): Finding[] {
  const rank: Record<Severity, number> = { fehler: 0, auffaellig: 1, hinweis: 2 };
  return [...findings].sort(
    (a, b) =>
      rank[a.severity] - rank[b.severity] ||
      a.at.oz.localeCompare(b.at.oz, 'de', { numeric: true }) ||
      a.check.localeCompare(b.check, 'de'),
  );
}

/** One line per severity, for the banner above the list. */
export function findingsSummary(findings: readonly Finding[]): string {
  if (findings.length === 0) return 'Keine Auffälligkeiten gefunden.';
  const counts = new Map<Severity, number>();
  for (const finding of findings) {
    counts.set(finding.severity, (counts.get(finding.severity) ?? 0) + 1);
  }
  // Most serious first, the same order `sortFindings` puts the list in. The
  // banner and the list disagreeing about what matters most is a small thing
  // that makes both look unreliable.
  return [...severities]
    .reverse()
    .filter((severity) => counts.has(severity))
    .map((severity) => `${counts.get(severity)} × ${SEVERITY_LABEL[severity]}`)
    .join(' · ');
}
