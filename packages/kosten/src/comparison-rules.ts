/**
 * The comparison rule of the cost estimate as an **own setting per cost group** (handover of
 * 02.11.2026, item 5). Which LV quantity stands for the Kostenberechnung's quantity of a KG — the
 * „Leitmenge" — is today chosen per project, or falls back to the largest quantity in
 * the KB's unit. An office that always compares KG 352 on the screed area writes that down once:
 * `{ kg: '352', leitWort: 'Estrich' }`, and every project's comparison takes the position whose short
 * text names it.
 *
 * Order: the planner's choice in the project wins, then the own setting, then the largest
 * quantity (vorbelegt). The formula says which one was used. A default that matches nothing is
 * reported, never stretched to the next best position.
 *
 * The file belongs to the own settings, like a rule set: `*.vergleichsregeln.json`, format
 * `lvstudio-vergleichsregeln/1`. It carries no numbers from any standard — only the office's words.
 */

export const COMPARISON_RULES_FORMAT = 'lvstudio-vergleichsregeln/1';

export interface ComparisonRule {
  /** Cost group, e.g. `352`. */
  kg: string;
  /** A word of the lead position's short text, e.g. `Estrich` — matched case-insensitively. */
  leitWort: string;
  /** Why, in the office's words (shown, never evaluated). */
  notiz?: string;
}

export type ComparisonRulesRead = { ok: true; regeln: ComparisonRule[]; herkunft: string; bericht: string[] } | { ok: false; fehler: string };

/** Read an own-settings file. Rows without KG or word are reported and left out, never completed. */
export function readComparisonRules(text: string): ComparisonRulesRead {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, fehler: 'Die Datei ist kein gültiges JSON.' };
  }
  const o = raw as { format?: unknown; herkunft?: unknown; regeln?: unknown };
  if (o?.format !== COMPARISON_RULES_FORMAT) return { ok: false, fehler: `Keine Vergleichsregeln (format „${COMPARISON_RULES_FORMAT}“ fehlt).` };
  if (!Array.isArray(o.regeln)) return { ok: false, fehler: 'Die Datei hat keine Liste „regeln“.' };
  const rules: ComparisonRule[] = [];
  const report: string[] = [];
  o.regeln.forEach((r: unknown, i) => {
    const x = r as Partial<ComparisonRule>;
    const kg = typeof x?.kg === 'string' ? x.kg.trim() : typeof x?.kg === 'number' ? String(x.kg) : '';
    const word = typeof x?.leitWort === 'string' ? x.leitWort.trim() : '';
    if (!kg || !word) {
      report.push(`Regel ${i + 1} ohne KG oder ohne Stichwort — nicht übernommen.`);
      return;
    }
    if (rules.some((y) => y.kg === kg)) {
      report.push(`KG ${kg} steht mehrfach in der Datei — die erste gilt.`);
      return;
    }
    rules.push({ kg, leitWort: word, ...(typeof x.notiz === 'string' && x.notiz ? { notiz: x.notiz } : {}) });
  });
  return { ok: true, regeln: rules, herkunft: typeof o.herkunft === 'string' ? o.herkunft : '', bericht: report };
}

export function writeComparisonRules(rules: readonly ComparisonRule[], provenance: string): string {
  return `${JSON.stringify({ format: COMPARISON_RULES_FORMAT, herkunft: provenance, regeln: rules }, null, 2)}\n`;
}

/** The office's word for a KG, if there is one. */
export function ruleFor(rules: readonly ComparisonRule[] | undefined, kg: string): ComparisonRule | undefined {
  return rules?.find((r) => r.kg === kg);
}

/** Does a short text name the word (case-insensitive, as a whole word or a word start)? */
export function namesWord(shortText: string, word: string): boolean {
  const w = word.trim().toLocaleLowerCase('de-DE');
  if (!w) return false;
  return shortText
    .toLocaleLowerCase('de-DE')
    .split(/[^\p{L}\p{N}]+/u)
    .some((part) => part.startsWith(w));
}
