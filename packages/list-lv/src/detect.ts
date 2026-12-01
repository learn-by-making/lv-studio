import type { ColumnMapping, SourceTable } from '@lv-studio/lv-model';
import { fieldOf, GENERIC_KIND, LIST_KINDS, type ListKind } from './kinds.js';

/**
 * Which kind of list is this, and which column is which.
 *
 * Two questions, answered together because they are the same question: the
 * kind that explains the most column headings is the kind this is. A score,
 * not a verdict — the proposal is shown with how sure it is, and the planner
 * decides.
 *
 * The important property: **a list nobody recognises is not an error.** It
 * falls to the free kind, the columns are mapped by hand, and the result is a
 * normal LV. Recognition only saves the texts.
 */

const UNITS = new Set(['mm', 'cm', 'm', 'db', 'stk', 'st']);

function normalise(text: string): string {
  return String(text)
    .toLowerCase()
    .replace(/ä/g, 'a')
    .replace(/ö/g, 'o')
    .replace(/ü/g, 'u')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokens(text: string): string[] {
  return normalise(text)
    .split(' ')
    .filter((token) => token !== '' && !UNITS.has(token));
}

function levenshtein(a: string, b: string): number {
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i];
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        (previous[j] as number) + 1,
        (current[j - 1] as number) + 1,
        (previous[j - 1] as number) + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length] as number;
}

function containsSequence(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0) return false;
  for (let start = 0; start + needle.length <= haystack.length; start += 1) {
    if (needle.every((token, offset) => haystack[start + offset] === token)) return true;
  }
  return false;
}

/**
 * How well a heading matches a field, from 0 to 1.
 *
 * Exact first, then „contains the synonym as a phrase", then near-misses by
 * edit distance. A short synonym matching by containment scores lower: „B"
 * inside „Bemerkung" would otherwise claim the width column.
 */
export function headingScore(heading: string, synonyms: readonly string[]): number {
  const headingTokens = tokens(heading);
  if (headingTokens.length === 0) return 0;
  const joined = headingTokens.join('');
  let best = 0;

  for (let index = 0; index < synonyms.length; index += 1) {
    const synonymTokens = tokens(synonyms[index] as string);
    if (synonymTokens.length === 0) continue;
    const target = synonymTokens.join('');

    if (joined === target) {
      // An exact match on the canonical spelling beats an exact match on a
      // later alias. „Tür-Nr." and „Nr." are both exact for the door number;
      // without this the winner is whichever column came first in the file.
      return index === 0 ? 1 : 0.99 - Math.min(index, 20) * 0.001;
    }
    if (containsSequence(headingTokens, synonymTokens)) {
      best = Math.max(best, target.length <= 2 ? 0.7 : 0.86);
    } else if (target.length >= 5 && joined.includes(target)) {
      best = Math.max(best, 0.72);
    } else if (target.length >= 5 && joined.length >= 5) {
      const similarity = 1 - levenshtein(joined, target) / Math.max(joined.length, target.length);
      if (similarity >= 0.8) best = Math.max(best, similarity * 0.85);
    }
  }

  return best;
}

export interface KindGuess {
  kind: ListKind;
  /** 0…1: how much of the header this kind explains. */
  score: number;
  /** Headings this kind accounted for, for the explanation. */
  matched: string[];
}

/** Every kind, best first. The caller shows the top one and the alternatives. */
export function rankKinds(header: readonly string[]): KindGuess[] {
  return LIST_KINDS.map((kind) => {
    const matched: string[] = [];
    let total = 0;
    for (const heading of header) {
      if (heading.trim() === '') continue;
      let best = 0;
      for (const field of kind.fields) {
        best = Math.max(best, headingScore(heading, field.synonyms));
      }
      // A typical heading the kind has no field for still says what list this
      // is. Each hint is its own spelling, so it is scored on its own.
      for (const hint of kind.hints ?? []) {
        best = Math.max(best, headingScore(heading, [hint]));
      }
      if (best >= 0.7) matched.push(heading);
      total += best;
    }
    const columns = header.filter((heading) => heading.trim() !== '').length;
    return { kind, score: columns === 0 ? 0 : total / columns, matched };
  }).sort((a, b) => b.score - a.score);
}

export interface Detection {
  kind: ListKind;
  /** How sure the kind is. Below `0.45` the free kind is proposed instead. */
  confidence: number;
  mapping: ColumnMapping[];
  /** Fields the kind expects and this list does not seem to have. */
  missing: string[];
  /** Headings no field claimed. They arrive as free columns, never dropped. */
  unmapped: string[];
}

/**
 * Map the columns of one table to the fields of one kind.
 *
 * Greedy by score across the whole table rather than left to right: a header
 * with both „Nr." and „Tür-Nr." must give the id to the better match, not to
 * whichever came first.
 */
export function mapColumns(header: readonly string[], kind: ListKind): ColumnMapping[] {
  const pairs: { column: string; field: string; score: number }[] = [];
  for (const heading of header) {
    if (heading.trim() === '') continue;
    for (const field of kind.fields) {
      const score = headingScore(heading, field.synonyms);
      if (score >= 0.6) pairs.push({ column: heading, field: field.key, score });
    }
  }
  pairs.sort((a, b) => b.score - a.score);

  const takenColumns = new Set<string>();
  const takenFields = new Set<string>();
  const result = new Map<string, ColumnMapping>();

  for (const pair of pairs) {
    if (takenColumns.has(pair.column) || takenFields.has(pair.field)) continue;
    takenColumns.add(pair.column);
    takenFields.add(pair.field);
    result.set(pair.column, {
      column: pair.column,
      field: pair.field,
      confidence: pair.score >= 0.95 ? 'high' : pair.score >= 0.75 ? 'medium' : 'low',
    });
  }

  return header.map(
    (column) => result.get(column) ?? { column, field: '', confidence: 'none' as const },
  );
}

/**
 * The whole proposal: kind, mapping, and what it could not place.
 *
 * `0.45` as the threshold for „this is that kind": below it the free kind is
 * proposed instead, because a wrong kind brings wrong default texts, and texts
 * that look right but describe the wrong thing are worse than none.
 */
export function detectList(table: SourceTable): Detection {
  const ranked = rankKinds(table.header);
  const best = ranked[0];
  const kind = best && best.score >= 0.45 && best.kind.id !== 'frei' ? best.kind : GENERIC_KIND;
  const confidence = best && best.kind.id === kind.id ? best.score : 0;
  const mapping = mapColumns(table.header, kind);

  const placed = new Set(mapping.map((entry) => entry.field).filter((field) => field !== ''));
  const missing = kind.fields
    .filter((field) => field.role !== 'note' && field.role !== 'count' && !placed.has(field.key))
    .map((field) => field.key);

  return {
    kind,
    confidence,
    mapping,
    missing,
    unmapped: mapping.filter((entry) => entry.field === '').map((entry) => entry.column),
  };
}

/** A sentence about what was recognised, for the screen and the log. */
export function detectionSentence(detection: Detection): string {
  if (detection.kind.id === 'frei') {
    return 'Keine bekannte Listenart erkannt — Spalten bitte selbst zuordnen und Texte einmal schreiben.';
  }
  const percent = Math.round(detection.confidence * 100);
  const mapped = detection.mapping.filter((entry) => entry.field !== '').length;
  return `${detection.kind.label} erkannt (${percent} % der Spalten) · ${mapped} Spalten zugeordnet, ${detection.unmapped.length} als freie Spalten übernommen`;
}

/** The label of a mapped field, for the mapping table. */
export function labelOf(kind: ListKind, key: string): string {
  return fieldOf(kind, key)?.label ?? key;
}
