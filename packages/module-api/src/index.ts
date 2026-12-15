/**
 * The module contract.
 *
 * A module turns source data into *position proposals*. It never writes into
 * the LV: @lv-studio/core merges proposals and owns locking, manual values,
 * conflicts and the log. The first-party `flaechen` module goes through this
 * same contract — there is deliberately no shortcut for core modules, because
 * the shortcut is what rots the API third parties will use.
 *
 * The data crossing this boundary is plain JSON, so a module can also be an
 * external tool that writes a proposal file the app imports.
 */

import type { Contribution, AiProvenance, PositionKind, AlternativeRole } from '@lv-studio/lv-model';

/** How mature a module is. Shown to the user before they trust it with data. */
export type Maturity = 'experimental' | 'pilot' | 'stable';

export interface ModuleManifest {
  /**
   * Reverse-domain id, e.g. `de.growbyneed.flaechen`. The two first-party ids keep the
   * old name on purpose: they are stored in project files, and a rename would orphan them.
   */
  id: string;
  /** Short key used in position keys and the project file, e.g. `flaechen`. */
  key: string;
  name: string;
  version: string;
  description: string;
  author: string;
  license: string;
  maturity: Maturity;
  /** Icon name from the app icon set. */
  icon: string;
  /** Steps of the module's work chain, shown in its header. */
  steps: readonly string[];
}

/**
 * One proposed position. `key` must be stable across runs for the same logical
 * position: core uses it to recognise "this is the same position, updated"
 * rather than "a new position", which is what keeps manual values attached.
 */
export interface PositionProposal {
  key: string;
  /** Title the position belongs to. */
  titleKey: string;
  titleName: string;
  /** Position part of the OZ the module suggests; core may re-seat it. */
  positionNumber: string;
  /**
   * Lot part of the OZ (`6` for `6.01.0010`). Absent: the run's lot, which is 1. An outside tool
   * that writes positions for one Los says which; a module working on rooms does not know.
   */
  lot?: string;
  unit: string;
  shortText: string;
  longText: string;
  /**
   * The quantity. Where the source has **none** (a template position, a GAEB
   * file without `<Qty>`), set `mengeFehlt: true`, `quantity: 0` as the
   * placeholder and say why in `skipped` — core then marks the position
   * „Menge fehlt", sums count it as „ohne Menge", and nothing reads the 0.
   */
  quantity: number;
  /** The source has no quantity. `quantity` is then a 0 placeholder. */
  mengeFehlt?: boolean;
  /** € per unit, or `null` when unknown. An estimate must be marked, never implied. */
  unitPrice: number | null;
  /** Per-room breakdown. Empty means the quantity cannot be traced — a smell. */
  contributions: Contribution[];
  /** Rooms that matched the definition but could not be calculated, with the reason. */
  skipped: string[];
  /** The calculation path in words, shown in the quantity breakdown. */
  formula: string;
  /**
   * Positionsart the generator proposes (an own block's rule). Absent:
   * Grundposition. A Positionsart the planner set wins over it and survives
   * regeneration; core's merge decides that, never the module.
   */
  positionsart?: PositionKind;
  /** Group of a Wahlposition („A"); only with `positionsart: 'wahl'`. */
  wahlGruppe?: string;
  /** Role of a Wahlposition in its group (gbn/11); only with `positionsart: 'wahl'`. */
  wahlRolle?: AlternativeRole;
  /** Bedarfsposition mit (default) or ohne GP (gbn/11); only with `positionsart: 'bedarf'`. */
  mitGp?: boolean;
  /**
   * The key of the base position of a Zulage, a proposal of the same result (KA6.2); only with
   * `positionsart: 'zulage'`. Core sets it as the position's `addOnTo`; a base the planner sets by
   * hand afterwards wins on every later run.
   */
  addOnTo?: string;
}

/**
 * A value that the planner has to confirm before it can be trusted.
 *
 * Three states, and they mean different things:
 *
 * | `value` | `confirmed` | meaning |
 * |---|---|---|
 * | set | true | the planner stands behind this number |
 * | set | false | our placeholder — „vom Planer zu bestätigen" |
 * | `null` | false | nobody has said anything yet |
 *
 * A `null` value means **the rule is not applied**, and the calculation path
 * says so. It is not zero: a deduction threshold of 0 m² would deduct every
 * opening, which is the opposite of „no rule yet". Use it where there is no
 * honest placeholder — a value we would have to invent is better left empty
 * than filled with something that looks plausible.
 */
/**
 * Where a rule value came from. Shown next to it, because „a number with a DIN
 * reference" and „a number taken from that DIN" are not the same thing, and
 * only the planner can tell them apart if the app says which it is.
 */
export type ValueSource =
  /** A plausible placeholder this app shipped. **Not** read out of a standard. */
  | 'vorbelegt'
  /** Taken from a named clause of an ATV. Requires `clause`. */
  | 'atv'
  /** From the own settings (eigene Einstellungen), e.g. a rule set the planner imported; `'buero'` before gbn/16. */
  | 'eigene'
  /** Entered here by the planner. */
  | 'planer'
  /**
   * Proposed by an AI path and taken in by a person.
   * `ki` then says which path and model, and when. A proposal never reaches a
   * rule value on its own: it waits in the review list until the planner
   * accepts it with the human-only command `vorschlag_annehmen`.
   */
  | 'ki';

export interface ConfirmableValue {
  label: string;
  value: number | null;
  /** Unit of the value, e.g. `m² je Öffnung`. */
  unit: string;
  /** The standard this orients on, e.g. `DIN 18350`. Never a claim of correctness. */
  reference?: string;
  /**
   * Where the number came from.
   *
   * `vorbelegt` is the only honest answer for anything this app ships: the
   * values orient on VOB/C but were not read out of it. Do not change one to
   * `atv` without the clause in hand — the whole point of the field is that a
   * planner can see the difference.
   */
  source: ValueSource;
  /**
   * The clause the value was taken from, e.g. `Abschnitt 5.1.2`. Only with
   * `atv`.
   *
   * A **reference**, never the wording. There is deliberately no field for the
   * text of a clause: a single threshold is a fact and facts are not
   * protected, while the sentence a standard uses to state it is a work. A
   * rule set that travels between offices carries numbers and citations, and
   * the absence of a text field is what keeps it that way.
   */
  clause?: string;
  /**
   * Which edition the value came from, e.g. `2019-09`.
   *
   * Part of the citation, not decoration: thresholds change between editions,
   * so a clause without one cannot be checked again later.
   */
  edition?: string;
  /** False until the planner has confirmed it. Always false while `value` is null. */
  confirmed: boolean;
  /** Only with `source: 'ki'`: which AI path and model proposed the number, and when. */
  ki?: AiProvenance;
}

export interface ProposalResult {
  /** Titles the proposals refer to, in LV order. */
  titles: readonly { key: string; name: string }[];
  proposals: readonly PositionProposal[];
  /** Things the planner must look at: missing heights, duplicate room numbers, … */
  warnings: readonly Warning[];
}

/**
 * One column a source table must contain for a module to do its work.
 *
 * Derived from what the module calculates, not written by hand — which is why
 * `usedBy` is part of it: a requirement a planner cannot trace back to a
 * position is a requirement they cannot judge.
 */
export interface FieldRequirement {
  field: string;
  label: string;
  /** The unit the value is expected in, where there is one. */
  unit?: string;
  /** False for a field that improves the result without being needed. */
  required: boolean;
  /** Which positions consume it, in the planner's words. */
  usedBy: string[];
  /** What happens without it, or how to write it. */
  note?: string;
  /** A plausible value, for the example row of a template. */
  example?: string;
}

/**
 * What a message asks of the planner („Hinweise“), read by a field and never from
 * the sentence: `aufgabe` — something to do (the default when absent, as every warning was before);
 * `fehlt` — a value is missing, shown among the missing values and not counted as a task;
 * `information` — a plain statement, no notice at all. Stored values stay German.
 */
export type MessageRole = 'aufgabe' | 'fehlt' | 'information';

/**
 * What is missing, for a message with role `fehlt`: a quantity, a unit price (both are counted from
 * the LV itself, so the message is not counted twice) or a position template (an entry of the source
 * that has none, so it is not tendered).
 */
export type MissingSubject = 'menge' | 'preis' | 'vorlage';

export interface Warning {
  kind: string;
  text: string;
  /** What it means for the result, in one sentence. */
  hint: string;
  /** What it asks of the planner; absent: `aufgabe`. */
  role?: MessageRole;
  /** With role `fehlt`: what is missing. */
  missing?: MissingSubject;
}

export {
  POSITIONS_FILE_EXTENSION,
  POSITIONS_FILE_FORMAT,
  type PositionsFileResult,
  type PositionsFileRead,
  readPositionsFile,
  positionsFileSchema,
} from './positions-file.js';
