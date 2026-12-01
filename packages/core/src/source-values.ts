import { fmt, type Position, round2 } from '@lv-studio/lv-model';

/**
 * New source values, to acknowledge („neue Quellwerte bestätigen").
 *
 * When a source is replaced the LV is recalculated and the manual layer kept
 * (`carryManual`); a value that moved under a manual one becomes a
 * `Conflict`. What nothing kept is *which values moved where nobody had typed
 * anything* — they simply are the new values. So before a source is replaced
 * the store takes a snapshot of the generated values (`sourceValueSnapshot`), and
 * afterwards `sourceValueChanges` lists what changed, what is new and what
 * dropped out. Acknowledging only says „seen": the values are already the
 * LV's, nothing is written back, and it goes in the log.
 *
 * Moved here from both apps (Stapel, Reiter; decisions 0021, 0022), which each
 * kept their own copy outside the project file.
 */

/** The fields compared. The unit price is the planner's (or a price file's), not the source's, and is left out. */
export const SOURCE_VALUE_FIELDS = ['quantity', 'unit', 'shortText', 'longText'] as const;
export type SourceValueField = (typeof SOURCE_VALUE_FIELDS)[number];

export const SOURCE_VALUE_FIELD_LABEL: Readonly<Record<SourceValueField | 'position', string>> = {
  quantity: 'Menge',
  unit: 'Einheit',
  shortText: 'Kurztext',
  longText: 'Langtext',
  position: 'Position',
};

export type SourceValues = Record<SourceValueField, string | number>;

/** The generated values of each live generated position at one moment. */
export type SourceValueSnapshot = Record<string, SourceValues & { oz: string; title: string }>;

export interface SourceValueChange {
  key: string;
  oz: string;
  title: string;
  shortText: string;
  /** `position` for a position that is new or dropped out as a whole. */
  field: SourceValueField | 'position';
  /** `null`: the position is new. */
  before: string | number | null;
  /** `null`: the position dropped out. */
  next: string | number | null;
  /** neu − vorher for a quantity, otherwise `null`. */
  difference: number | null;
  kind: 'geaendert' | 'neu' | 'entfallen';
}

/** What the store keeps per Spur: the snapshot taken before a source change, and what is still to acknowledge. */
export interface SourceValuesState {
  /** The file whose arrival produced the open changes. */
  file: string;
  /** Snapshot before the pending source change, until the next generation. */
  before: SourceValueSnapshot | null;
  open: SourceValueChange[];
}

export const EMPTY_SOURCE_VALUES: SourceValuesState = { file: '', before: null, open: [] };

function valuesFrom(p: Position): SourceValues {
  return {
    quantity: p.source.quantity,
    unit: p.unit,
    shortText: p.source.shortText,
    longText: p.source.longText,
  };
}

function counts(p: Position): boolean {
  return p.manual !== true && p.flags.isRemoved !== true;
}

export function sourceValueSnapshot(positions: readonly Position[]): SourceValueSnapshot {
  const out: SourceValueSnapshot = {};
  for (const p of positions) {
    if (!counts(p)) continue;
    out[p.key] = { ...valuesFrom(p), oz: p.oz, title: p.title };
  }
  return out;
}

const same = (a: string | number, b: string | number) =>
  typeof a === 'number' && typeof b === 'number' ? round2(a) === round2(b) : a === b;

/**
 * What changed between a snapshot and the positions now. An empty snapshot
 * (the very first import) yields nothing: a first load is not „new from a
 * new revision".
 */
export function sourceValueChanges(
  before: SourceValueSnapshot,
  positions: readonly Position[],
): SourceValueChange[] {
  if (Object.keys(before).length === 0) return [];
  const out: SourceValueChange[] = [];
  const rightNow = new Set<string>();
  for (const p of positions) {
    if (!counts(p)) continue;
    rightNow.add(p.key);
    const old = before[p.key];
    const basis = { key: p.key, oz: p.oz, title: p.title, shortText: p.source.shortText };
    if (!old) {
      out.push({
        ...basis,
        field: 'position',
        before: null,
        next: p.source.quantity,
        difference: null,
        kind: 'neu',
      });
      continue;
    }
    const fresh = valuesFrom(p);
    for (const feld of SOURCE_VALUE_FIELDS) {
      if (same(old[feld], fresh[feld])) continue;
      out.push({
        ...basis,
        field: feld,
        before: old[feld],
        next: fresh[feld],
        difference: feld === 'quantity' ? round2(Number(fresh.quantity) - Number(old.quantity)) : null,
        kind: 'geaendert',
      });
    }
  }
  for (const [key, old] of Object.entries(before)) {
    if (rightNow.has(key)) continue;
    // Deleted by the planner meanwhile is not „dropped out of the source".
    if (positions.some((p) => p.key === key && p.deleted !== undefined)) continue;
    out.push({
      key,
      oz: old.oz,
      title: old.title,
      shortText: String(old.shortText),
      field: 'position',
      before: old.quantity,
      next: null,
      difference: null,
      kind: 'entfallen',
    });
  }
  return out;
}

/**
 * Fold fresh changes into the open ones. A value that moved twice keeps its
 * oldest „vorher" — what the planner last saw — and drops out when it moved
 * back to it.
 */
export function mergeSourceValues(
  open: readonly SourceValueChange[],
  fresh: readonly SourceValueChange[],
): SourceValueChange[] {
  const id = (a: SourceValueChange) => `${a.key}#${a.field}`;
  const old = new Map(open.map((a) => [id(a), a]));
  const frisch = new Set(fresh.map(id));
  const out = open.filter((a) => !frisch.has(id(a)));
  for (const a of fresh) {
    const older = old.get(id(a));
    if (!older) {
      out.push(a);
      continue;
    }
    const before = older.before;
    if (before !== null && a.next !== null && same(before, a.next)) continue;
    out.push({
      ...a,
      before: before,
      kind: older.kind === 'neu' ? 'neu' : a.kind,
      difference:
        a.field === 'quantity' && typeof before === 'number' && typeof a.next === 'number'
          ? round2(a.next - before)
          : a.difference,
    });
  }
  return out;
}

export type SourceValueSelection =
  | { alle: true }
  | { title: string }
  | { key: string; feld?: SourceValueField | 'position' };

function matches(a: SourceValueChange, selection: SourceValueSelection): boolean {
  if ('alle' in selection) return true;
  if ('title' in selection) return a.title === selection.title;
  return a.key === selection.key && (selection.feld === undefined || a.field === selection.feld);
}

/** Acknowledge: the selected changes leave the open list. Returns the rest and a log line with the rows. */
export function confirmSourceValues(
  open: readonly SourceValueChange[],
  selection: SourceValueSelection,
): {
  offen: SourceValueChange[];
  confirmed: SourceValueChange[];
  text: string;
  rows: { kind: string; subject: string; before: string; after: string }[];
} {
  const confirmed = open.filter((a) => matches(a, selection));
  const rest = open.filter((a) => !matches(a, selection));
  const scope =
    'alle' in selection
      ? 'alle'
      : 'title' in selection
        ? `Titel ${selection.title}`
        : `Position ${confirmed[0]?.oz ?? selection.key}`;
  const value = (v: string | number | null) =>
    v === null ? '—' : typeof v === 'number' ? fmt(v) : v.length > 60 ? `${v.slice(0, 57)}…` : v;
  return {
    offen: rest,
    confirmed: confirmed,
    text: `Neue Quellwerte bestätigt (${scope}): ${confirmed.length} ${
      confirmed.length === 1 ? 'Wert' : 'Werte'
    }`,
    rows: confirmed.map((a) => ({
      kind: SOURCE_VALUE_FIELD_LABEL[a.field],
      subject: `${a.oz} ${a.shortText}`.trim(),
      before: value(a.before),
      after: value(a.next),
    })),
  };
}

/** Keys with a value still to acknowledge, for the light-green rows. */
export function sourceValueKeys(open: readonly SourceValueChange[]): Set<string> {
  return new Set(open.map((a) => a.key));
}
