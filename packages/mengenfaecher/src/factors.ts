import { fmt, parseDe } from '@lv-studio/lv-model';
import type { ConfirmableValue } from '@lv-studio/module-api';

/**
 * Factors that turn one quantity into another.
 *
 * The case this exists for: a wall list carries m² but not m³, and the
 * thickness is in the designation — „STB-Wand 25", „Wand d=24 cm". The m³ is
 * then m² × 0,25, and that factor has to come from somewhere.
 *
 * **It comes from the planner, and it is proposed to them.** Reading „25" out
 * of a designation is a reading, not a fact: 25 could be centimetres, a type
 * number, or a position index, and a wrong thickness is a wrong cubic metre
 * which is money. So every factor is a `ConfirmableValue` with
 * `source: 'vorbelegt'`, and what the reader understood is written out in
 * words next to it.
 *
 * The move that makes this workable is not better extraction. It is that a
 * list of 300 walls has maybe six distinct designations: the planner confirms
 * **six** factors, sees every one of them, and the remaining 294 rows follow.
 * Six decisions a person can actually check beats 300 a person has to trust.
 */

export interface ThicknessReading {
  /** In metres. */
  value: number;
  /** What the reader understood, for the planner to judge: „25 → 25 cm". */
  reading: string;
}

const PATTERNS: { re: RegExp; unit: 'm' | 'cm' | 'mm'; why: string }[] = [
  // An explicit thickness wins over everything: d = 24 cm, d=0,25 m, d 240 mm.
  { re: /\bd\s*[=:]?\s*([\d.,]+)\s*mm\b/i, unit: 'mm', why: 'd = {v} mm' },
  { re: /\bd\s*[=:]?\s*([\d.,]+)\s*cm\b/i, unit: 'cm', why: 'd = {v} cm' },
  { re: /\bd\s*[=:]?\s*([\d.,]+)\s*m\b/i, unit: 'm', why: 'd = {v} m' },
  { re: /\bd\s*[=:]?\s*([\d.,]+)\b/i, unit: 'cm', why: 'd = {v}, als cm gelesen' },
  // A number with its unit written out.
  { re: /([\d.,]+)\s*mm\b/i, unit: 'mm', why: '{v} mm' },
  { re: /([\d.,]+)\s*cm\b/i, unit: 'cm', why: '{v} cm' },
  { re: /([\d.,]+)\s*m\b(?!m)/i, unit: 'm', why: '{v} m' },
  // „25er Wand" — the German way of saying it.
  { re: /\b([\d.,]+)\s*er\b/i, unit: 'cm', why: '„{v}er“, als {v} cm gelesen' },
];

/** A trailing bare number, as in „STB-Wand 25". The weakest reading of all. */
const TRAILING = /(?:^|[\s\-_/])([\d.,]+)\s*$/;

/**
 * The thickness a designation names, in metres — or `null`.
 *
 * `null` is a real answer and the common one for „Innenwand" or „Attika". The
 * factor stays empty, the derived quantity is **not** calculated for those
 * rows, and they are reported. Guessing a thickness because the text had a
 * number in it is exactly how a cubic metre comes out wrong.
 */
export function thicknessFrom(text: string): ThicknessReading | null {
  const subject = text.trim();
  if (subject === '') return null;

  for (const entry of PATTERNS) {
    const match = entry.re.exec(subject);
    if (!match) continue;
    const raw = parseDe(match[1] as string);
    if (raw == null || raw <= 0) continue;
    const metres = entry.unit === 'm' ? raw : entry.unit === 'cm' ? raw / 100 : raw / 1000;
    if (!plausible(metres)) continue;
    return { value: round3(metres), reading: entry.why.replace(/\{v\}/g, match[1] as string) };
  }

  const trailing = TRAILING.exec(subject);
  if (trailing) {
    const raw = parseDe(trailing[1] as string);
    // A bare trailing number is centimetres by convention — and that
    // convention is written into the reading, so the planner sees the
    // assumption rather than only its result.
    if (raw != null && plausible(raw / 100)) {
      return {
        value: round3(raw / 100),
        reading: `„${trailing[1]}“ ohne Einheit, als ${trailing[1]} cm gelesen`,
      };
    }
  }

  return null;
}

/** Component thicknesses outside 2 cm … 2 m are almost certainly a misreading. */
function plausible(metres: number): boolean {
  return metres >= 0.02 && metres <= 2;
}

function round3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * One factor per distinct value of a column.
 *
 * Keyed by the text as it stands in the list, because that is what the planner
 * recognises and what the rows are matched against. The count is part of the
 * entry: a designation that occurs twice deserves less attention than one that
 * occurs two hundred times, and knowing which is which is half of reviewing a
 * list.
 */
export interface FactorEntry {
  /** The designation as the list spells it. */
  value: string;
  /** How many rows carry it. */
  count: number;
  factor: ConfirmableValue;
  /** What the reader understood, or why it understood nothing. */
  reading: string;
}

export type FactorTable = FactorEntry[];

/**
 * Propose a factor for every distinct designation in a column.
 *
 * Sorted by frequency, so the designations that matter most are decided first.
 */
export function proposeFactors(
  values: readonly string[],
  options: { label?: string; unit?: string } = {},
): FactorTable {
  const counts = new Map<string, number>();
  for (const value of values) {
    const text = value.trim();
    if (text === '') continue;
    counts.set(text, (counts.get(text) ?? 0) + 1);
  }

  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'de'))
    .map(([value, count]) => {
      const read = thicknessFrom(value);
      return {
        value,
        count,
        factor: {
          label: options.label ?? 'Dicke',
          value: read?.value ?? null,
          unit: options.unit ?? 'm',
          source: 'vorbelegt' as const,
          confirmed: false,
        },
        reading: read
          ? read.reading
          : 'Keine Dicke erkennbar — bitte eintragen, sonst bleibt die Menge offen.',
      };
    });
}

/** Set one factor by hand. Editing un-confirms it; the planner owns it now. */
export function setFactor(table: FactorTable, value: string, factor: number | null): FactorTable {
  return table.map((entry) =>
    entry.value === value
      ? {
          ...entry,
          factor: { ...entry.factor, value: factor, source: 'planer' as const, confirmed: false },
          reading: factor == null ? 'Leer — die Menge bleibt für diese Zeilen offen.' : 'Von Hand',
        }
      : entry,
  );
}

/**
 * Confirm every factor that has a value.
 *
 * Empty stays empty. A confirmed blank would claim a decision nobody made —
 * the same rule as everywhere else a value is confirmable.
 */
export function confirmFactors(table: FactorTable): FactorTable {
  return table.map((entry) =>
    entry.factor.value == null ? entry : { ...entry, factor: { ...entry.factor, confirmed: true } },
  );
}

export function factorFor(table: FactorTable, value: string): number | null {
  return table.find((entry) => entry.value === value.trim())?.factor.value ?? null;
}

/** What still needs a decision, for the banner above the table. */
export function factorsSummary(table: FactorTable): string {
  const open = table.filter((entry) => entry.factor.value == null);
  const unconfirmed = table.filter(
    (entry) => entry.factor.value != null && !entry.factor.confirmed,
  );
  const rowsOpen = open.reduce((sum, entry) => sum + entry.count, 0);
  if (table.length === 0) return 'Keine Bezeichnungen gefunden.';
  if (open.length === 0 && unconfirmed.length === 0) {
    return `${table.length} Bezeichnung(en), alle bestätigt.`;
  }
  return [
    `${table.length} Bezeichnung(en)`,
    unconfirmed.length > 0 ? `${unconfirmed.length} zu bestätigen` : null,
    open.length > 0 ? `${open.length} ohne Wert (${rowsOpen} Zeilen bleiben offen)` : null,
  ]
    .filter(Boolean)
    .join(' · ');
}

/** The factor in words, for the calculation path of a derived quantity. */
export function factorText(label: string, factor: number, unit: string): string {
  return `${label} ${fmt(factor)} ${unit}`;
}
