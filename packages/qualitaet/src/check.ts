/**
 * The Qualitätsprüfung: one report from four groups of checks.
 *
 *  - `packages/check`: structure (doppelte OZ, OZ-Lücken, leere Titel, Kurztext,
 *    Einheit) and the quantity plausibility checks — called, not copied;
 *  - `packages/produkte`: the Produktcheck — called, not copied;
 *  - this package: the text checks and the Nebenleistungs-Checkliste;
 *  - this package: the Normverweise.
 *
 * It reports and never changes. `ran` and `notRun` of every group are kept and
 * labelled with their source, so „nichts gefunden" and „nicht geprüft" stay
 * apart across all of them.
 */

import { type CheckRules, runChecks } from '@lv-studio/check';
import type { Position, Title } from '@lv-studio/lv-model';
import { type ReferenceProduct, productCheck } from '@lv-studio/produkte';
import { type QualityFinding, sortFindings, type Checked, type NotChecked } from './finding.js';
import { type AncillaryServiceInput, checkAncillaryServices } from './ancillary-services.js';
import { type StandardEntry, standardSources, checkStandardReferences } from './standard-references.js';
import type { QualityRules } from './rules.js';
import { textCheck } from './text-check.js';

export interface QualityInput {
  positions: readonly Position[];
  titles?: readonly Title[];
  /** Rules of `packages/check`. */
  checkRegeln?: Partial<CheckRules>;
  /** Rules of the text checks. */
  regeln?: Partial<QualityRules>;
  produkte?: { leitfabrikate?: readonly ReferenceProduct[]; gleichwertig?: string };
  nebenleistungen?: AncillaryServiceInput;
  normen?: {
    liste?: readonly StandardEntry[];
    weitereTexte?: readonly { name: string; text: string }[];
  };
  materialwoerter?: readonly string[];
}

export interface QualityReport {
  befunde: QualityFinding[];
  ran: Checked[];
  notRun: NotChecked[];
  /** One line per severity, „Keine Auffälligkeiten" when there are none — plus how many were not checked. */
  zusammenfassung: string;
}

export function qualityCheck(input: QualityInput): QualityReport {
  const findings: QualityFinding[] = [];
  const ran: Checked[] = [];
  const notRun: NotChecked[] = [];

  const structure = runChecks({
    positions: input.positions,
    rules: input.checkRegeln as CheckRules | undefined,
    titles: input.titles,
  });
  findings.push(...structure.findings.map((f) => ({ ...f, quelle: 'struktur' as const })));
  ran.push(...structure.ran.map((check) => ({ check, quelle: 'struktur' as const })));
  notRun.push(
    ...structure.notRun.map((n) => ({
      check: n.check,
      quelle: 'struktur' as const,
      grund: n.reason,
    })),
  );

  const product = productCheck(input.positions, input.produkte ?? {});
  findings.push(...product.befunde.map((b) => ({ ...b, quelle: 'produkt' as const })));
  ran.push(...product.ran.map((check) => ({ check, quelle: 'produkt' as const })));
  notRun.push(
    ...product.notRun.map((n) => ({ check: n.check, quelle: 'produkt' as const, grund: n.grund })),
  );

  const text = textCheck(input.positions, {
    regeln: input.regeln,
    materialwoerter: input.materialwoerter,
  });
  findings.push(...text.befunde);
  ran.push(...text.ran.map((check) => ({ check, quelle: 'text' as const })));
  notRun.push(...text.notRun.map((n) => ({ ...n, quelle: 'text' as const })));

  const ancillary = checkAncillaryServices(input.positions, input.nebenleistungen);
  findings.push(...ancillary.befunde);
  if (ancillary.nichtGeprueft == null) ran.push({ check: 'nebenleistungFehlt', quelle: 'text' });
  else notRun.push({ check: 'nebenleistungFehlt', quelle: 'text', grund: ancillary.nichtGeprueft });

  const standards = checkStandardReferences(standardSources(input.positions, input.normen?.weitereTexte), {
    liste: input.normen?.liste,
  });
  findings.push(...standards.befunde);
  ran.push(...standards.ran.map((check) => ({ check, quelle: 'norm' as const })));
  notRun.push(...standards.notRun.map((n) => ({ ...n, quelle: 'norm' as const })));

  const sorted = sortFindings(findings);
  return {
    befunde: sorted,
    ran,
    notRun,
    zusammenfassung: summarise(sorted, notRun.length),
  };
}

function summarise(findings: readonly QualityFinding[], notChecked: number): string {
  const n = (s: string) => findings.filter((b) => b.severity === s).length;
  const parts = [
    [n('fehler'), 'Widerspruch'],
    [n('auffaellig'), 'auffällig'],
    [n('hinweis'), 'Hinweis'],
  ]
    .filter(([z]) => (z as number) > 0)
    .map(([z, w]) => `${z} × ${w}`);
  const header = parts.length > 0 ? parts.join(' · ') : 'Keine Auffälligkeiten gefunden';
  return notChecked > 0 ? `${header} — ${notChecked} Prüfungen nicht ausgeführt` : header;
}
