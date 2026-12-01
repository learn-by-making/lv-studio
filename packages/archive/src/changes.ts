import {
  type OutputRecord,
  type Position,
  type PositionFingerprint,
  round2,
} from '@lv-studio/lv-model';
import { fingerprint } from './lineage.js';

/**
 * What changed since a file went out.
 *
 * For a tool that writes tenders this is one of the most valuable questions
 * there is: an LV that moved after it was sent is either a mistake or a
 * Nachtrag, and both want noticing. The comparison is the same shape as the
 * source update in `@lv-studio/core` — two states, matched by identity — only
 * here the identity is the OZ and the states are "then" and "now".
 */

export type ChangeKind = 'geaendert' | 'neu' | 'entfallen';

export interface PositionChange {
  kind: ChangeKind;
  oz: string;
  shortText: string;
  /** What the field said then, formatted for display. */
  before: string;
  after: string;
  /** Which fields moved — for a changed position. */
  fields: string[];
}

export interface ChangesSince {
  changed: PositionChange[];
  added: PositionChange[];
  removed: PositionChange[];
  /** Positions that are byte-for-byte the same. */
  unchanged: number;
  get total(): number;
}

function show(entry: PositionFingerprint): string {
  return `${entry.quantity.toFixed(2).replace('.', ',')} ${entry.unit}`;
}

/**
 * Compare the LV as it is now against the fingerprint stored with an output.
 *
 * Matching is by OZ, because that is the identity the recipient sees. A
 * renumbered position therefore reads as one removed and one added — which is
 * exactly what it is for whoever received the earlier file.
 */
export function changesSince(record: OutputRecord, positions: readonly Position[]): ChangesSince {
  const then = new Map(record.origin.positions.map((entry) => [entry.oz, entry]));
  const now = new Map(fingerprint(positions).map((entry) => [entry.oz, entry]));

  const changed: PositionChange[] = [];
  const added: PositionChange[] = [];
  const removed: PositionChange[] = [];
  let unchanged = 0;

  for (const [oz, current] of now) {
    const previous = then.get(oz);
    if (!previous) {
      added.push({
        kind: 'neu',
        oz,
        shortText: current.shortText,
        before: '—',
        after: show(current),
        fields: ['Position'],
      });
      continue;
    }
    const fields: string[] = [];
    if (round2(previous.quantity) !== round2(current.quantity)) fields.push('Menge');
    if (previous.shortText !== current.shortText) fields.push('Kurztext');
    if (previous.unit !== current.unit) fields.push('Einheit');

    if (fields.length === 0) {
      unchanged += 1;
      continue;
    }
    changed.push({
      kind: 'geaendert',
      oz,
      shortText: current.shortText,
      before: show(previous),
      after: show(current),
      fields,
    });
  }

  for (const [oz, previous] of then) {
    if (now.has(oz)) continue;
    removed.push({
      kind: 'entfallen',
      oz,
      shortText: previous.shortText,
      before: show(previous),
      after: '—',
      fields: ['Position'],
    });
  }

  const sortByOz = (a: PositionChange, b: PositionChange) => a.oz.localeCompare(b.oz, 'de-DE');
  changed.sort(sortByOz);
  added.sort(sortByOz);
  removed.sort(sortByOz);

  return {
    changed,
    added,
    removed,
    unchanged,
    get total() {
      return changed.length + added.length + removed.length;
    },
  };
}

/** One line for the UI: "3 geändert, 1 neu, 1 entfallen" — or that nothing moved. */
export function summarise(changes: ChangesSince): string {
  if (changes.total === 0) return 'unverändert';
  const parts: string[] = [];
  if (changes.changed.length > 0) parts.push(`${changes.changed.length} geändert`);
  if (changes.added.length > 0) parts.push(`${changes.added.length} neu`);
  if (changes.removed.length > 0) parts.push(`${changes.removed.length} entfallen`);
  return parts.join(', ');
}
