import { hasQuantityAndPrice, type Position, type Title } from '@lv-studio/lv-model';
import type { PositionProposal } from '@lv-studio/module-api';

/**
 * Mengen zuordnen (MZU): the quantities a Mengen workflow calculated are laid
 * onto the Positionsliste the Positionen workflow made.
 *
 * Matching is never guessed. A list position takes the calculated position the planner assigned to
 * it (`assignments`: list key → calculated key), else the one with the same key; never one with a
 * similar text or OZ. What stays without a partner is said:
 *
 * - a list position without a quantity keeps „Menge fehlt“ and is reported,
 * - a calculated quantity without a list position becomes a finding with its numbers,
 * - a quantity in another unit is not taken (14,50 m² are not 14,50 m) and is reported.
 *
 * An assignment may name several calculated keys: the position takes their sum, with
 * the rooms and calculation paths of every part — primer, levelling and covering lie on the same
 * floor, and each is its own work. A sum is the planner's composed quantity, so it is not reported
 * as „doppelt“. A list position the planner marks as open (`open`: list key → reason) keeps
 * „Menge fehlt“, and the reason goes into its calculation path and the finding.
 *
 * The quantity arrives with its rooms and its calculation path; both are copied, so it stays
 * traceable. A manual quantity on a list position is the planner's and is left as it is.
 */

export interface AssignmentEvidence {
  label: string;
  value: string;
}

export type AssignmentFindingKind = 'menge-ohne-position' | 'menge-fehlt' | 'einheit-passt-nicht' | 'doppelt-zugeordnet';

export interface AssignmentFinding {
  kind: AssignmentFindingKind;
  /**
   * What it asks of the planner: absent — a task („Mengenzuordnung prüfen“); `fehlt` with
   * `missing: 'menge'` — a quantity left open on purpose, counted once among the missing values.
   */
  role?: 'fehlt';
  missing?: 'menge';
  /** One sentence. */
  text: string;
  /** What to do about it. */
  hint: string;
  /** The list position it is about; for a quantity without position its own key, no OZ. */
  at: { positionKey: string; oz: string };
  /** The numbers behind it. Never empty. */
  evidence: AssignmentEvidence[];
}

export interface AssignedQuantities {
  titles: Title[];
  positions: Position[];
  findings: AssignmentFinding[];
  /** How many list positions got a quantity. */
  assigned: number;
}

/** A number as German text without rounding. */
function numberText(n: number): string {
  return String(n).replace('.', ',');
}

/** An assignment: one calculated key, or several whose sum the position takes. */
export type QuantityAssignment = string | readonly string[];

function evidenceOf(p: PositionProposal): AssignmentEvidence[] {
  return [
    { label: 'Schlüssel', value: p.key },
    { label: 'Menge', value: p.mengeFehlt ? 'fehlt' : numberText(p.quantity) },
    { label: 'Einheit', value: p.unit || '–' },
    { label: 'Rechenweg', value: p.formula || '–' },
  ];
}

const sameUnit = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** `position` with its quantity missing: the placeholder 0, marked, no rows. */
function withoutQuantity(position: Position): Position {
  if (position.quantityMissing === true) return position;
  if (position.source.quantity !== 0 || position.contributions.length > 0) return position;
  return { ...position, quantityMissing: true };
}

/**
 * The sum of several calculated positions as one: their quantities added, their rows and skipped
 * rooms in order, the calculation path of each part named. Null when a part did not arrive, has no
 * quantity, or the parts disagree in unit — then nothing is added (`problem` says why).
 */
function sumOf(keys: readonly string[], byKey: ReadonlyMap<string, PositionProposal>): { proposal: PositionProposal | null; problem: string } {
  const parts = keys.map((k) => byKey.get(k));
  const missing = keys.filter((_, i) => !parts[i]);
  if (missing.length > 0) return { proposal: null, problem: `${missing.join(', ')} nicht angekommen` };
  const found = parts as PositionProposal[];
  const empty = found.filter((p) => p.mengeFehlt);
  if (empty.length > 0) return { proposal: null, problem: `${empty.map((p) => p.key).join(', ')} ohne Menge` };
  const unit = found[0]?.unit ?? '';
  const other = found.filter((p) => !sameUnit(p.unit, unit));
  if (other.length > 0) return { proposal: null, problem: `${other.map((p) => `${p.key} in ${p.unit || '–'}`).join(', ')}, nicht in ${unit || '–'}` };
  const first = found[0] as PositionProposal;
  const quantity = Math.round(found.reduce((n, p) => n + p.quantity, 0) * 1000) / 1000;
  return {
    proposal: {
      ...first,
      key: keys.join(' + '),
      shortText: found.map((p) => p.shortText).join(' + '),
      quantity,
      contributions: found.flatMap((p) => p.contributions),
      skipped: found.flatMap((p) => p.skipped),
      formula: `Summe aus ${found.length} gerechneten Mengen: ${found.map((p) => `${p.shortText} ${numberText(p.quantity)} ${p.unit} (${p.formula || '–'})`).join(' + ')} = ${numberText(quantity)} ${unit}`,
    },
    problem: '',
  };
}

export function assignQuantities(
  list: { titles: readonly Title[]; positions: readonly Position[] },
  proposals: readonly PositionProposal[],
  assignments: Readonly<Record<string, QuantityAssignment>> = {},
  open: Readonly<Record<string, string>> = {},
): AssignedQuantities {
  const byKey = new Map<string, PositionProposal>();
  for (const p of proposals) if (!byKey.has(p.key)) byKey.set(p.key, p);
  const used = new Map<string, string>();
  /** Calculated keys taken into a sum: they have their position. */
  const inSum = new Set<string>();
  const findings: AssignmentFinding[] = [];
  let assigned = 0;

  const positions = list.positions.map((position): Position => {
    if (position.flags.isRemoved || !hasQuantityAndPrice(position)) return position;
    const at = { positionKey: position.key, oz: position.oz };
    const missing = (text: string, evidence: AssignmentEvidence[]): Position => {
      findings.push({ kind: 'menge-fehlt', text, hint: 'Im Baustein eine gerechnete Position zuordnen oder die Menge von Hand eintragen.', at, evidence });
      return withoutQuantity(position);
    };
    const assignment = assignments[position.key];
    const reason = open[position.key];
    if (reason !== undefined && assignment === undefined) {
      findings.push({
        kind: 'menge-fehlt',
        role: 'fehlt',
        missing: 'menge',
        text: `${position.oz} ${position.source.shortText}: Menge offen — ${reason}`,
        hint: 'Die Menge von Hand eintragen, sobald sie feststeht.',
        at,
        evidence: [
          { label: 'Schlüssel', value: position.key },
          { label: 'Grund', value: reason },
        ],
      });
      const without = withoutQuantity(position);
      return without.quantityMissing === true ? { ...without, formula: `Menge offen: ${reason}` } : without;
    }
    const several = Array.isArray(assignment) && assignment.length > 1 ? (assignment as readonly string[]) : null;
    if (several) {
      for (const k of several) inSum.add(k);
      const sum = sumOf(several, byKey);
      if (!sum.proposal) {
        return missing(`${position.oz} ${position.source.shortText}: die Summe der zugeordneten Mengen geht nicht — ${sum.problem}.`, [
          { label: 'Schlüssel', value: position.key },
          { label: 'zugeordnet', value: several.join(' + ') },
        ]);
      }
    }
    const single = typeof assignment === 'string' ? assignment : Array.isArray(assignment) && assignment.length === 1 ? (assignment[0] as string) : undefined;
    const wanted = single ?? position.key;
    const proposal = several ? sumOf(several, byKey).proposal : byKey.get(wanted);
    if (!proposal) {
      return missing(`${position.oz} ${position.source.shortText}: keine gerechnete Menge zugeordnet.`, [
        { label: 'Schlüssel', value: position.key },
        ...(wanted !== position.key ? [{ label: 'zugeordnet', value: `${wanted} (nicht angekommen)` }] : []),
      ]);
    }
    if (proposal.mengeFehlt) {
      used.set(proposal.key, position.key);
      return missing(`${position.oz} ${position.source.shortText}: die zugeordnete Position hat selbst keine Menge.`, evidenceOf(proposal));
    }
    if (!sameUnit(proposal.unit, position.unit)) {
      if (!several) used.set(proposal.key, position.key);
      findings.push({
        kind: 'einheit-passt-nicht',
        text: `${position.oz} ${position.source.shortText}: Menge in ${proposal.unit || '–'}, Position in ${position.unit || '–'} — nicht übernommen.`,
        hint: 'Eine andere Einheit ist eine andere Rechenregel; Einheit oder Zuordnung ändern.',
        at,
        evidence: [{ label: 'Einheit der Position', value: position.unit || '–' }, ...evidenceOf(proposal)],
      });
      return withoutQuantity(position);
    }
    const before = several ? undefined : used.get(proposal.key);
    if (before !== undefined) {
      findings.push({
        kind: 'doppelt-zugeordnet',
        text: `${position.oz} ${position.source.shortText}: dieselbe Menge ist auch „${before}“ zugeordnet.`,
        hint: 'Eine Menge zählt sonst zweimal; eine der Zuordnungen lösen.',
        at,
        evidence: evidenceOf(proposal),
      });
    }
    if (!several) used.set(proposal.key, position.key);
    assigned += 1;
    const { quantityMissing: _missing, ...rest } = position;
    return {
      ...rest,
      source: { ...position.source, quantity: proposal.quantity },
      contributions: proposal.contributions,
      skipped: proposal.skipped,
      formula: proposal.formula,
    };
  });

  for (const p of byKey.values()) {
    if (used.has(p.key) || inSum.has(p.key)) continue;
    findings.push({
      kind: 'menge-ohne-position',
      text: `${p.shortText || p.key}: gerechnete Menge ohne Position in der Positionsliste.`,
      hint: 'Nicht angehängt. Die Position in der Positionsliste anlegen oder im Baustein zuordnen.',
      at: { positionKey: p.key, oz: '' },
      evidence: evidenceOf(p),
    });
  }

  return { titles: [...list.titles], positions, findings, assigned };
}
