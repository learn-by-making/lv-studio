/**
 * What the Qualitätsprüfung produces.
 *
 * One finding shape for three sources: the structure and plausibility checks of
 * `packages/check`, the Produktcheck of `packages/produkte`, and the text and
 * reference checks of this package. The shape is `Finding` of
 * `packages/check` with an open `check` id and a `quelle`, so the check block
 * can show all of them in one list without the other packages knowing about
 * this one.
 *
 * A finding is a statement, never a change. Evidence is never empty, and the
 * severities say „auffällig" and „Hinweis" — `fehler` stays reserved for the
 * places where the LV contradicts itself (doppelte OZ, which `packages/check`
 * reports).
 */

import type { CheckId, Severity } from '@lv-studio/check';
import type { ProductCheckId } from '@lv-studio/produkte';

export const textCheckIds = [
  'kurzLangZahl',
  'kurzLangMaterial',
  'kurztextLaenge',
  'platzhalter',
  'einheitMengenart',
  'langtextPreis',
  'zulageOhneGrund',
  'zulageEinheit',
  'bedarfWahlOhneKennung',
  'wahlGruppeGrund',
  'ausfuehrungWieOhneAb',
  'bezugOhneZiel',
  'bedarfOhneGp',
  'nebenleistungFehlt',
] as const;
export type TextCheckId = (typeof textCheckIds)[number];

export const standardCheckIds = [
  'normAusgabeAelter',
  'normAusgabeNeuer',
  'normErsetzt',
  'normUnbekannt',
] as const;
export type StandardCheckId = (typeof standardCheckIds)[number];

export type QualityCheckId = TextCheckId | StandardCheckId;

/** Which package said it. */
export type TextSource = 'struktur' | 'produkt' | 'text' | 'norm';

export interface QualityFinding {
  /** Stable within one run. */
  id: string;
  check: CheckId | ProductCheckId | QualityCheckId;
  quelle: TextSource;
  severity: Severity;
  text: string;
  hint: string;
  at: { positionKey: string; oz: string };
  /** The numbers and words the verdict rests on. Never empty. */
  evidence: { label: string; value: string }[];
}

export interface NotChecked {
  check: CheckId | ProductCheckId | QualityCheckId;
  quelle: TextSource;
  grund: string;
}

export interface Checked {
  check: CheckId | ProductCheckId | QualityCheckId;
  quelle: TextSource;
}

/** The result of one group of checks: findings, and what ran and what did not. */
export interface PartResult<Id extends string = QualityCheckId> {
  befunde: QualityFinding[];
  ran: Id[];
  notRun: { check: Id; grund: string }[];
}

export const QUALITY_LABEL: Record<QualityCheckId, string> = {
  kurzLangZahl: 'Maß im Kurztext ohne Gegenstück im Langtext',
  kurzLangMaterial: 'Material nur im Kurztext',
  kurztextLaenge: 'Kurztext über Höchstlänge',
  platzhalter: 'Platzhalter im Text',
  einheitMengenart: 'Einheit passt nicht zur Mengenart',
  langtextPreis: 'Gleicher Langtext, anderer Preis',
  zulageOhneGrund: 'Zulage ohne Grundposition',
  zulageEinheit: 'Zulage in anderer Einheit als die Grundposition',
  bedarfWahlOhneKennung: 'Bedarfs-/Wahlposition ohne Gruppe oder Kennung',
  wahlGruppeGrund: 'Wahlgruppe ohne oder mit zwei Grundpositionen',
  ausfuehrungWieOhneAb: '„Ausführung wie" ohne Ausführungsbeschreibung',
  bezugOhneZiel: 'Verweis auf eine Bezugsposition, die nicht mehr im LV steht',
  bedarfOhneGp: 'Bedarfsposition ohne GP (nicht in der Summe)',
  nebenleistungFehlt: 'Thema der Nebenleistungsliste nicht erwähnt',
  normAusgabeAelter: 'Normverweis mit älterer Ausgabe',
  normAusgabeNeuer: 'Normverweis neuer als die eigene Normenliste',
  normErsetzt: 'Norm laut eigener Normenliste ersetzt',
  normUnbekannt: 'Norm nicht in der eigenen Normenliste',
};

/** Most serious first, then by OZ. */
export function sortFindings(findings: readonly QualityFinding[]): QualityFinding[] {
  const rank: Record<Severity, number> = { fehler: 0, auffaellig: 1, hinweis: 2 };
  return [...findings].sort(
    (a, b) =>
      rank[a.severity] - rank[b.severity] ||
      a.at.oz.localeCompare(b.at.oz, 'de', { numeric: true }) ||
      String(a.check).localeCompare(String(b.check), 'de'),
  );
}
