import type { ProductField } from '@lv-studio/lv-model';
import type { ConfirmableValue } from '@lv-studio/module-api';

/**
 * Bauteilvorgaben — what a component must be.
 *
 * The third question, next to „wie viel" (Mengenfächer) and „welche Leistung"
 * (Leistungsfächer): a wall type is not only an area, it is a fire rating, a
 * sound rating, a surface quality, a thickness. Those requirements come from
 * the tender documents, they are the same across every project that uses that
 * wall type, and today they get retyped into every position text.
 *
 * ### A catalogue, not an extractor
 *
 * The office's catalogue is the substance: one entry per component type, held
 * between projects, exportable like a rule set. Reading requirements out of
 * documents fills it faster; it is not what the module is for, and the
 * catalogue is useful on a project where nobody loads a single document.
 *
 * ### One decision per designation, not per row
 *
 * A list of three hundred walls has four designations. Matching the catalogue
 * to a list goes through the designation and is confirmed once per designation
 * — the same move as the thickness factors in the Mengenfächer, for the same
 * reason: four decisions a person can check beat three hundred they have to
 * trust.
 *
 * ### Nothing is normative
 *
 * A requirement carries where it came from — which document, which page, or
 * which standard clause and edition. It ships `vorbelegt` and unconfirmed like
 * every other value in this app, and a requirement read out of a document is a
 * **reading**, which is why what was read is written next to it.
 */

export interface Requirement {
  key: string;
  /** What is required: `Feuerwiderstand`, `Schallschutz R'w`. */
  label: string;
  /**
   * How the value is to be read.
   *
   * `mindestens` and `hoechstens` are not decoration: „R'w ≥ 42 dB" and
   * „R'w = 42 dB" are different requirements, and a bidder offering 45 dB meets
   * one and misses the other.
   */
  comparator: 'ist' | 'mindestens' | 'hoechstens';
  /** The value and its unit, confirmable like every other value here. */
  value: ConfirmableValue;
  /** A value that is a word rather than a number: `EI30`, `SB2`, `RAL 7016`. */
  text: string;
  /** What was read, and from where. Empty when the office typed it. */
  origin: RequirementOrigin | null;
}

/**
 * Where a requirement came from.
 *
 * A document and a page, so somebody can look it up — the difference between a
 * requirement that can be checked and one that has to be believed.
 */
export interface RequirementOrigin {
  document: string;
  /** Page or section, as the reader found it. */
  at: string;
  /** The sentence it was read from, for the planner to judge the reading. */
  read: string;
}

/**
 * A product the design was built around.
 *
 * `ProductField` carries the decision — tender the name, or describe what it
 * stood for. The catalogue adds the **name itself**, because here it is a
 * property of the component type rather than a column of a list. Recorded
 * either way: the office needs to know which product they designed around,
 * whether or not it is tendered.
 */
export interface LeadProduct extends ProductField {
  name: string;
}

export interface ComponentEntry {
  /** The designation as the lists spell it: `STB-Wand 25`, `T30-1`. */
  designation: string;
  /** What this is, in the office's words. */
  note: string;
  requirements: Requirement[];
  /**
   * A product the design was built around.
   *
   * Recorded here because the office needs to know it. **Not tendered** unless
   * `tender` is ticked, and then never without `criteria` — the same rule and
   * the same type as everywhere a product can be named.
   */
  product: LeadProduct | null;
}

export type ComponentCatalogue = ComponentEntry[];

export function entryFor(
  catalogue: ComponentCatalogue,
  designation: string,
): ComponentEntry | undefined {
  return catalogue.find((entry) => entry.designation === designation.trim());
}

export function emptyRequirement(key: string, label: string): Requirement {
  return {
    key,
    label,
    comparator: 'mindestens',
    value: { label, value: null, unit: '', source: 'vorbelegt', confirmed: false },
    text: '',
    origin: null,
  };
}

const COMPARATOR_TEXT: Record<Requirement['comparator'], string> = {
  ist: '',
  mindestens: 'mindestens ',
  hoechstens: 'höchstens ',
};

/**
 * One requirement as it appears in a position text.
 *
 * `null` when there is nothing to say — a requirement with neither a number nor
 * a word is a heading, and a heading with nothing under it in a tender reads as
 * an omission.
 */
export function requirementText(requirement: Requirement): string | null {
  const word = requirement.text.trim();
  const number = requirement.value.value;
  const unit = requirement.value.unit.trim();

  if (word !== '') {
    return `${requirement.label}: ${COMPARATOR_TEXT[requirement.comparator]}${word}`;
  }
  if (number == null) return null;
  const value = `${number}`.replace('.', ',');
  return `${requirement.label}: ${COMPARATOR_TEXT[requirement.comparator]}${value}${
    unit === '' ? '' : ` ${unit}`
  }`;
}

/** Everything one entry requires, as lines for a long text. */
export function entryText(entry: ComponentEntry): string[] {
  return entry.requirements
    .map((requirement) => requirementText(requirement))
    .filter((line): line is string => line !== null);
}

export interface CatalogueGaps {
  /** Requirements with no value at all. They say nothing in a position. */
  empty: { designation: string; label: string }[];
  /** Requirements that have a value nobody has confirmed. */
  unconfirmed: { designation: string; label: string }[];
  /** Products recorded with neither criteria nor the tick to tender them. */
  mute: string[];
}

/**
 * What the catalogue still needs.
 *
 * All three are different and all three matter. An empty requirement describes
 * nothing. An unconfirmed one may be a reading nobody has checked. A recorded
 * product with no criteria and no tick means the position says nothing about
 * that property at all — safe and incomplete at once.
 */
export function catalogueGaps(catalogue: ComponentCatalogue): CatalogueGaps {
  const empty: CatalogueGaps['empty'] = [];
  const unconfirmed: CatalogueGaps['unconfirmed'] = [];
  const mute: string[] = [];

  for (const entry of catalogue) {
    for (const requirement of entry.requirements) {
      const hasValue = requirement.text.trim() !== '' || requirement.value.value != null;
      if (!hasValue) {
        empty.push({ designation: entry.designation, label: requirement.label });
      } else if (!requirement.value.confirmed) {
        unconfirmed.push({ designation: entry.designation, label: requirement.label });
      }
    }
    if (entry.product && !entry.product.tender && entry.product.criteria.trim() === '') {
      mute.push(entry.designation);
    }
  }

  return { empty, unconfirmed, mute };
}

export function catalogueSummary(catalogue: ComponentCatalogue): string {
  if (catalogue.length === 0) return 'Noch keine Bauteile im Katalog.';
  const gaps = catalogueGaps(catalogue);
  const total = catalogue.reduce((sum, entry) => sum + entry.requirements.length, 0);
  return [
    `${catalogue.length} Bauteil(e), ${total} Vorgabe(n)`,
    gaps.unconfirmed.length > 0 ? `${gaps.unconfirmed.length} zu bestätigen` : null,
    gaps.empty.length > 0 ? `${gaps.empty.length} ohne Wert` : null,
    gaps.mute.length > 0 ? `${gaps.mute.length} Fabrikat ohne Kriterien` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** Confirm every requirement that has something to say. Empty stays empty. */
export function confirmCatalogue(catalogue: ComponentCatalogue): ComponentCatalogue {
  return catalogue.map((entry) => ({
    ...entry,
    requirements: entry.requirements.map((requirement) => {
      const hasValue = requirement.text.trim() !== '' || requirement.value.value != null;
      // A confirmed blank would claim a decision nobody made — the same rule as
      // the deduction rules and the thickness factors.
      return hasValue
        ? { ...requirement, value: { ...requirement.value, confirmed: true } }
        : requirement;
    }),
  }));
}
