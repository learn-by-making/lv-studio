import type { TextBlock } from './blocks.js';

/**
 * The blocks growbyneed writes itself, from what it knows about this project.
 *
 * This is the part of the preliminary notes nobody else can produce. An office
 * can write about site access without the software; it cannot write that the
 * areas came from `Raumbuch_Lindenhof.xlsx` of 06.10.2026, revision 2, that
 * openings were deducted from 2,50 m² upwards on a value the planner confirmed,
 * and that four rooms were left out because their height was missing — unless
 * the software says so.
 *
 * A bidder is entitled to all of it: it is the difference between a quantity
 * they can check and one they have to price a risk premium onto.
 *
 * **Nothing here is generated unless it is true.** A block with nothing to say
 * is not produced at all, rather than produced empty — a heading „Grundlagen"
 * with nothing under it reads as an omission, and on a tender an omission is
 * read as an answer.
 */

export interface ProjectFacts {
  /**
   * Files the project consumed: name, kind, checksum, when. The checksum (the Datei-ID) is not
   * written into the text: it goes to bidders and names a file by name and date only;
   * the Datei-ID stays in the records (Ablage index, AVA protocol, Grundlagenregister).
   */
  inputs: readonly {
    fileName: string;
    kind: string;
    checksum: string;
    importedAt: string;
  }[];
  /** Which revision of the source list the quantities stand on. */
  sourceRevision: number;
  /** The rule values in force: label, value, unit, whether confirmed. */
  rules: readonly {
    label: string;
    value: number | null;
    unit: string;
    confirmed: boolean;
    reference?: string;
  }[];
  /** The calculation paths actually used, de-duplicated. */
  formulas: readonly string[];
  /** What was skipped, with the reason, as the positions recorded it. */
  skipped: readonly string[];
  /** Findings a check left open, if one ran. */
  findings: readonly string[];
}


function dateOf(iso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return match ? `${match[3]}.${match[2]}.${match[1]}` : iso;
}

function block(
  id: string,
  topic: string,
  title: string,
  lines: readonly string[],
): TextBlock | null {
  const text = lines.filter((line) => line.trim() !== '').join('\n');
  if (text === '') return null;
  return { id, topic, title, text, origin: 'erzeugt', active: true, scope: '' };
}

/**
 * „Grundlagen": which documents this LV stands on.
 *
 * Each file by its name, its kind and the day it was read — no Datei-ID: this text goes to bidders,
 * and the Datei-ID that makes a file identifiable stays in the records (Ablage
 * index, AVA protocol, Grundlagenregister).
 */
export function foundationsBlock(facts: ProjectFacts): TextBlock | null {
  if (facts.inputs.length === 0) return null;
  return block('erzeugt:grundlagen', 'grundlagen', 'Grundlagen', [
    'Dem Leistungsverzeichnis liegen die folgenden Unterlagen zugrunde:',
    ...facts.inputs.map(
      (input) =>
        `— ${input.fileName} (${input.kind}, eingelesen am ${dateOf(input.importedAt)})`,
    ),
    facts.sourceRevision > 1
      ? `Die Mengen stehen auf Fassung ${facts.sourceRevision} der Quellliste.`
      : '',
  ]);
}

/**
 * „Mengenermittlung": how the numbers were arrived at.
 *
 * The calculation paths in words, which the positions carry anyway — collected
 * here so a bidder reads them once instead of position by position.
 */
export function quantitiesBlock(facts: ProjectFacts): TextBlock | null {
  if (facts.formulas.length === 0) return null;
  return block('erzeugt:mengen', 'mengenermittlung', 'Mengenermittlung', [
    'Die Mengen wurden rechnerisch aus den oben genannten Unterlagen ermittelt. Es wurden die folgenden Rechenwege angewandt:',
    ...facts.formulas.map((formula) => `— ${formula}`),
    'Jede Position führt ihre beitragenden Räume und ihren Rechenweg mit; die Aufgliederung kann angefordert werden.',
  ]);
}

/**
 * „Abzüge und Übermessung": which thresholds were applied — and which were not.
 *
 * The second half is the one that matters. A rule with no value is **not
 * applied**, and a bidder who does not know that prices a deduction that never
 * happened. An unconfirmed value is said to be unconfirmed for the same reason.
 */
export function deductionBlock(facts: ProjectFacts): TextBlock | null {
  const applied = facts.rules.filter((rule) => rule.value != null);
  const open = facts.rules.filter((rule) => rule.value == null);
  if (applied.length === 0 && open.length === 0) return null;

  return block('erzeugt:abzuege', 'abzugsregeln', 'Abzüge und Übermessung', [
    applied.length > 0 ? 'Bei der Mengenermittlung wurden die folgenden Werte angewandt:' : '',
    ...applied.map((rule) => {
      const value = `${rule.label}: ${rule.value} ${rule.unit}`.trim();
      const source = rule.reference ? ` (${rule.reference})` : '';
      return `— ${value}${source}${rule.confirmed ? '' : ' — noch nicht bestätigt'}`;
    }),
    open.length > 0 ? '' : '',
    open.length > 0
      ? 'Für die folgenden Punkte wurde kein Wert festgelegt; ein Abzug fand insoweit nicht statt:'
      : '',
    ...open.map((rule) => `— ${rule.label}`),
  ]);
}

/**
 * „Offene Punkte": what could not be settled while drawing this up.
 *
 * Rooms left out for a missing input, and findings a check raised. Writing it
 * into the document is the difference between a gap the bidder can price and
 * one they discover on site.
 */
export function openItemsBlock(facts: ProjectFacts): TextBlock | null {
  if (facts.skipped.length === 0 && facts.findings.length === 0) return null;
  return block('erzeugt:offen', 'offenePunkte', 'Offene Punkte', [
    facts.skipped.length > 0
      ? 'Für die folgenden Bauteile konnte keine Menge ermittelt werden; sie sind in den Positionen nicht enthalten:'
      : '',
    ...facts.skipped.map((entry) => `— ${entry}`),
    facts.findings.length > 0 ? 'Bei der Prüfung der Mengen blieben offen:' : '',
    ...facts.findings.map((entry) => `— ${entry}`),
  ]);
}

/** Every block growbyneed can write for this project, in reading order. */
export function generatedBlocks(facts: ProjectFacts): TextBlock[] {
  return [
    foundationsBlock(facts),
    quantitiesBlock(facts),
    deductionBlock(facts),
    openItemsBlock(facts),
  ].filter((entry): entry is TextBlock => entry !== null);
}
