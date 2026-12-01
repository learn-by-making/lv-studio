import type { ConfirmableValue, ValueSource } from '@lv-studio/module-api';

/**
 * A rule set as a file: values, their provenance, and nothing else.
 *
 * The point of it: an office checks the deduction thresholds against the ATV
 * **once**, and that work then travels — between projects, between colleagues,
 * between offices. growbyneed cannot ship those figures (the texts are paid DIN
 * documents, and filling them in from memory is the one shortcut this project
 * refuses), but it can carry the ones you verified.
 *
 * What travels is **numbers and citations**. A single threshold is a fact, and
 * facts are not protected; the sentence a standard uses to state one is a work.
 * There is therefore no field anywhere in this format for the wording of a
 * clause — not a discouraged one, an absent one.
 *
 * What it deliberately does **not** record is who entered a value and when.
 * Confirming is already a deliberate act in the rules step, and the project is
 * saved like anything else; a second ledger for the same decision is
 * bookkeeping nobody asked to keep. The provenance that matters belongs to the
 * number — the standard, the clause, the edition — not to a person.
 */

export const RULESET_VERSION = 'gbn-regelsatz/1' as const;

/** The marker line, so a file is recognisable as one of ours before parsing. */
export const RULESET_MARKER = 'lv-studio-Regelsatz';

/** The marker written before LV-Studio was renamed. Never written; still read. */
export const LEGACY_RULESET_MARKER = 'growbyneed-Regelsatz';

export interface RuleSetMeta {
  marker: typeof RULESET_MARKER;
  version: typeof RULESET_VERSION;
  /** Free name, e.g. „Bürostandard Büro Muster 2026". */
  name: string;
  /** When the file was written. Not a claim about when anything was checked. */
  createdAt: string;
}

/** One value as it travels. A subset of `ConfirmableValue`, on purpose. */
export interface RuleSetEntry {
  key: string;
  /** `null` means „deliberately not set" and travels as such. */
  value: number | null;
  unit: string;
  source: ValueSource;
  /** The standard, e.g. `DIN 18350`. */
  reference?: string;
  /** The clause — a reference, never the wording. */
  clause?: string;
  /** The edition the value came from, e.g. `2019-09`. */
  edition?: string;
  /** Whether the sender stood behind it. Travels; the receiver may disagree. */
  confirmed: boolean;
}

export interface RuleSetFile {
  meta: RuleSetMeta;
  entries: RuleSetEntry[];
}

export class RuleSetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'RuleSetError';
  }
}

/**
 * The values of a rule map, as a file.
 *
 * Labels are left out deliberately: they belong to whichever module defines the
 * rule, and a file that carried them could rename a rule on import — the key is
 * the identity, and the receiving module supplies the words.
 */
export function toRuleSet(
  rules: Readonly<Record<string, ConfirmableValue>>,
  meta: Omit<RuleSetMeta, 'marker' | 'version'>,
): RuleSetFile {
  return {
    meta: { marker: RULESET_MARKER, version: RULESET_VERSION, ...meta },
    entries: Object.entries(rules)
      .map(([key, rule]) => ({
        key,
        value: rule.value,
        unit: rule.unit,
        source: rule.source,
        ...(rule.reference ? { reference: rule.reference } : {}),
        ...(rule.clause ? { clause: rule.clause } : {}),
        ...(rule.edition ? { edition: rule.edition } : {}),
        confirmed: rule.confirmed,
      }))
      .sort((a, b) => a.key.localeCompare(b.key)),
  };
}

export function serialiseRuleSet(file: RuleSetFile): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// 'ki' (0038) travels as 'ki': a number an AI proposed and somebody took in is
// still that, in the next office too. Read as 'eigene' it would be laundered.
const SOURCES: ValueSource[] = ['vorbelegt', 'atv', 'eigene', 'planer', 'ki'];

/**
 * Read a rule set file.
 *
 * Refuses rather than coerces: a file whose marker or version is wrong is not
 * guessed at, for the same reason a project file is not.
 */
export function parseRuleSet(text: string): RuleSetFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new RuleSetError('Die Datei ist kein lesbares JSON.');
  }
  if (!isObject(data) || !isObject(data.meta)) {
    throw new RuleSetError('Die Datei hat nicht die Form eines Regelsatzes.');
  }
  if (data.meta.marker !== RULESET_MARKER && data.meta.marker !== LEGACY_RULESET_MARKER) {
    throw new RuleSetError('Das ist kein LV-Studio-Regelsatz.');
  }
  if (data.meta.version !== RULESET_VERSION) {
    throw new RuleSetError(
      `Regelsatz-Version ${String(data.meta.version)} ist unbekannt. Diese App liest ${RULESET_VERSION}.`,
    );
  }
  if (!Array.isArray(data.entries)) {
    throw new RuleSetError('Dem Regelsatz fehlen die Werte.');
  }

  const entries: RuleSetEntry[] = [];
  for (const raw of data.entries) {
    if (!isObject(raw) || typeof raw.key !== 'string' || raw.key === '') continue;
    const value = raw.value;
    if (value !== null && typeof value !== 'number') {
      throw new RuleSetError(`Der Wert für „${raw.key}" ist keine Zahl und nicht leer.`);
    }
    const source = SOURCES.includes(raw.source as ValueSource)
      ? (raw.source as ValueSource)
      : 'eigene';
    entries.push({
      key: raw.key,
      value,
      unit: typeof raw.unit === 'string' ? raw.unit : '',
      source,
      ...(typeof raw.reference === 'string' ? { reference: raw.reference } : {}),
      ...(typeof raw.clause === 'string' ? { clause: raw.clause } : {}),
      ...(typeof raw.edition === 'string' ? { edition: raw.edition } : {}),
      confirmed: raw.confirmed === true,
    });
  }

  return {
    meta: {
      marker: RULESET_MARKER,
      version: RULESET_VERSION,
      name: typeof data.meta.name === 'string' ? data.meta.name : 'Regelsatz',
      createdAt: typeof data.meta.createdAt === 'string' ? data.meta.createdAt : '',
    },
    entries,
  };
}

export interface ApplyReport {
  /** Rules the set changed. */
  applied: { key: string; before: number | null; after: number | null }[];
  /** Rules the set names that this build does not have. */
  unknown: string[];
  /** Rules this build has that the set does not mention. */
  missing: string[];
  /** Entries whose unit differs from ours: the number may mean something else. */
  unitMismatch: { key: string; ours: string; theirs: string }[];
}

/**
 * Apply a rule set to a rule map.
 *
 * Reports rather than resolves, like every other place two documents meet
 * here. The two findings that matter:
 *
 * A **unit mismatch** is not cosmetic — „0,10 m²" and „0,10 m" are different
 * rules, and a set written against another module version could silently move
 * a threshold into the wrong dimension. Those entries are **not applied**.
 *
 * A rule the set does not mention keeps its current value. Treating silence as
 * „clear it" would let an incomplete set quietly disable deductions.
 */
export function applyRuleSet<T extends Record<string, ConfirmableValue>>(
  rules: T,
  file: RuleSetFile,
): { rules: T; report: ApplyReport } {
  const next = { ...rules } as Record<string, ConfirmableValue>;
  const report: ApplyReport = { applied: [], unknown: [], missing: [], unitMismatch: [] };
  const mentioned = new Set<string>();

  for (const entry of file.entries) {
    const current = next[entry.key];
    if (!current) {
      report.unknown.push(entry.key);
      continue;
    }
    mentioned.add(entry.key);

    if (entry.unit !== '' && entry.unit !== current.unit) {
      // „0,10 m²" and „0,10 m" are different rules. Not applied.
      report.unitMismatch.push({ key: entry.key, ours: current.unit, theirs: entry.unit });
      continue;
    }

    report.applied.push({ key: entry.key, before: current.value, after: entry.value });
    next[entry.key] = {
      ...current,
      value: entry.value,
      // The source travels: a value verified against the ATV stays an ATV
      // value, and one somebody typed stays somebody's.
      source: entry.source === 'planer' ? 'eigene' : entry.source,
      ...(entry.reference ? { reference: entry.reference } : {}),
      ...(entry.clause ? { clause: entry.clause } : {}),
      ...(entry.edition ? { edition: entry.edition } : {}),
      // Confirmation does **not** travel. The sending office stood behind the
      // number for their projects; this planner has to say so for theirs.
      confirmed: false,
    };
  }

  report.missing = Object.keys(rules).filter((key) => !mentioned.has(key));
  return { rules: next as T, report };
}

/** One line for the log and the toast. */
export function ruleSetSummary(report: ApplyReport): string {
  const parts = [`${report.applied.length} Werte übernommen`];
  if (report.unitMismatch.length > 0) {
    parts.push(`${report.unitMismatch.length} wegen anderer Einheit nicht übernommen`);
  }
  if (report.unknown.length > 0) parts.push(`${report.unknown.length} unbekannt`);
  if (report.missing.length > 0) parts.push(`${report.missing.length} nicht enthalten`);
  return parts.join(' · ');
}

/** File name for a rule set, so a shared one is identifiable on disk. */
export function ruleSetFileName(name: string, date: Date): string {
  const slug = name.trim().replace(/[^\wäöüÄÖÜß-]+/g, '_') || 'Regelsatz';
  const day = date.toISOString().slice(0, 10);
  return `${day}_Regelsatz_${slug}.json`;
}
