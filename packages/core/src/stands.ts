import { type SourceRef, type SourceStand, sameSource } from '@lv-studio/lv-model';
import { type FirstStand, firstStandOf } from './project.js';
import { diffRows, type RowDiff } from './stand-diff.js';

/**
 * The Stände of an imported input (step 2c of the core rework, gbn/19): appending a loaded file,
 * going back to an older Stand, removing one, the date of its content, and comparing two.
 *
 * Pure: a list of Stände in, a list of Stände and an answer out. Nothing throws; a refusal is a
 * reason code, and the words belong to whoever shows it.
 *
 * The rules:
 *  - one source has at most one active Stand, and the active one's data is what the project holds;
 *  - a file whose checksum equals the active Stand's is **no new Stand** (`same`); one whose checksum
 *    equals an older Stand's makes that Stand active again (`reactivated`), never a duplicate;
 *  - a Stand without a checksum equals nothing: what was not measured is not „the same“;
 *  - the active Stand cannot be removed: the project's data is its.
 */

/** What a loaded file says about itself; everything optional, because not every path knows it. */
export type StandFacts = Omit<FirstStand, 'source'>;

export type AppendOutcome = 'new' | 'same' | 'reactivated';

export interface AppendResult {
  stands: SourceStand[];
  outcome: AppendOutcome;
  /** The Stand that is active for the source now (the new one, the same one, the one reactivated). */
  stand: SourceStand;
}

const numberOf = (id: string): number => {
  const m = /^stand-(\d+)$/.exec(id);
  return m ? Number(m[1]) : 0;
};

/** The number of a Stand (`stand-3` → 3), for showing; 0 for an id of another shape. */
export function standNumber(stand: Pick<SourceStand, 'id'>): number {
  return numberOf(stand.id);
}

/** The next free id over every source of the project: `stand-N`, one above the highest. */
export function nextStandId(stands: readonly SourceStand[]): string {
  return `stand-${stands.reduce((n, s) => Math.max(n, numberOf(s.id)), 0) + 1}`;
}

const withFacts = (stand: SourceStand, facts: StandFacts): SourceStand => {
  // The content is the same (same checksum); how it was read now is what the Stand says from now on.
  const next: SourceStand = { ...stand, active: true };
  if (facts.table !== undefined) next.table = facts.table;
  if (facts.mapping !== undefined) next.mapping = facts.mapping;
  if (facts.listKind !== undefined) next.listKind = facts.listKind;
  if (next.fileName === undefined && facts.fileName !== undefined) next.fileName = facts.fileName;
  // A Stand without a link gets the one of its content's copy (gbn/20); a link it has stays.
  if (next.file === undefined && facts.file !== undefined) next.file = facts.file;
  return next;
};

/**
 * A file loaded for `source`. The new Stand becomes active and the source's former active one
 * inactive; a checksum equal to the active Stand's gives `same` and changes nothing; one equal to an
 * older Stand's makes that one active again (`reactivated`; its table, mapping and list kind are
 * taken from `facts`, its load time and content date stay its own).
 */
export function appendStand(stands: readonly SourceStand[], source: SourceRef, facts: StandFacts): AppendResult {
  const mine = stands.filter((s) => sameSource(s.source, source));
  const active = mine.find((s) => s.active);
  const checksum = facts.checksum;
  if (checksum !== undefined && checksum !== '') {
    if (active && active.checksum === checksum) return { stands: [...stands], outcome: 'same', stand: active };
    // The newest older Stand with that checksum, should two ever carry it.
    const older = [...mine].reverse().find((s) => !s.active && s.checksum === checksum);
    if (older) {
      const back = withFacts(older, facts);
      return {
        stands: stands.map((s) => (s === older ? back : s === active ? { ...s, active: false } : s)),
        outcome: 'reactivated',
        stand: back,
      };
    }
  }
  const stand: SourceStand = { id: nextStandId(stands), source, active: true, ...withoutUndefined(facts) };
  return {
    stands: [...stands.map((s) => (s === active ? { ...s, active: false } : s)), stand],
    outcome: 'new',
    stand,
  };
}

function withoutUndefined<T extends object>(o: T): T {
  return Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
}

/**
 * `stands` with Stand 1 of `source` added when the project has data for it but no Stand yet, exactly
 * as the migration to gbn/19 makes it (`firstStandOf`); unchanged otherwise. `data` is the project
 * with its working state folded in. Call before `appendStand`, so the data the import replaces keeps
 * its Stand.
 */
export function withFirstStand(stands: readonly SourceStand[], data: Record<string, unknown>, source: SourceRef): SourceStand[] {
  if (stands.some((s) => sameSource(s.source, source))) return [...stands];
  const first = firstStandOf(data, source);
  if (!first) return [...stands];
  return [...stands, { id: nextStandId(stands), active: true, ...first }];
}

/** Why a Stand cannot be removed: it is the active one, or there is none with that id. */
export type RemoveRefusal = 'active' | 'unknown';

export type RemoveResult = { ok: true; stands: SourceStand[]; removed: SourceStand } | { ok: false; reason: RemoveRefusal };

/** Remove a Stand that is not active. */
export function removeStand(stands: readonly SourceStand[], id: string): RemoveResult {
  const found = stands.find((s) => s.id === id);
  if (!found) return { ok: false, reason: 'unknown' };
  if (found.active) return { ok: false, reason: 'active' };
  return { ok: true, stands: stands.filter((s) => s !== found), removed: found };
}

/** Why a Stand cannot be made active (pure part): unknown id. The app adds its own reasons. */
export type ActivateResult = { ok: true; stands: SourceStand[]; stand: SourceStand; before: SourceStand | undefined } | { ok: false; reason: 'unknown' };

/** Make a Stand the active one of its source; the source's former active one becomes inactive. */
export function activateStandIn(stands: readonly SourceStand[], id: string): ActivateResult {
  const found = stands.find((s) => s.id === id);
  if (!found) return { ok: false, reason: 'unknown' };
  const before = stands.find((s) => s.active && sameSource(s.source, found.source));
  const stand = { ...found, active: true };
  return {
    ok: true,
    stands: stands.map((s) => (s === found ? stand : s === before ? { ...s, active: false } : s)),
    stand,
    before,
  };
}

/** A calendar date as `YYYY-MM-DD` that exists (no 31 April, no 29 February outside a leap year). */
export function isIsoDate(text: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  return m ? validDate(Number(m[1]), Number(m[2]), Number(m[3])) !== undefined : false;
}

export type ContentDateResult = { ok: true; stands: SourceStand[] } | { ok: false; reason: 'unknown' | 'invalid-date' };

/** Set (or with `undefined` clear) the date of a Stand's content, as the planner states it. */
export function setContentDate(stands: readonly SourceStand[], id: string, date: string | undefined): ContentDateResult {
  if (!stands.some((s) => s.id === id)) return { ok: false, reason: 'unknown' };
  if (date !== undefined && !isIsoDate(date)) return { ok: false, reason: 'invalid-date' };
  return {
    ok: true,
    stands: stands.map((s) => {
      if (s.id !== id) return s;
      const { contentDate: _, ...rest } = s;
      return date === undefined ? rest : { ...rest, contentDate: date };
    }),
  };
}

function validDate(year: number, month: number, day: number): string | undefined {
  if (month < 1 || month > 12 || day < 1) return undefined;
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day > last) return undefined;
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * The date of the content proposed from a file name: only when the name holds **exactly one** date
 * (the same date twice is one). Read are 2026-11-18, 20261118 (a year 19xx or 20xx), 18.11.2026 and
 * 18-11-2026; numbers glued to other digits are not dates. Two different dates, none, or a date that
 * does not exist (2026-02-30) give undefined: a proposal the name does not support is a guess.
 */
export function contentDateFromName(fileName: string): string | undefined {
  const name = fileName.replace(/\.[^.]+$/, '');
  const found: (string | undefined)[] = [];
  const patterns: [RegExp, (m: RegExpExecArray) => string | undefined][] = [
    [/(?<!\d)(\d{4})-(\d{2})-(\d{2})(?!\d)/g, (m) => validDate(Number(m[1]), Number(m[2]), Number(m[3]))],
    [/(?<!\d)((?:19|20)\d{2})(\d{2})(\d{2})(?!\d)/g, (m) => validDate(Number(m[1]), Number(m[2]), Number(m[3]))],
    [/(?<![\d.])(\d{1,2})\.(\d{1,2})\.(\d{4})(?![\d.])/g, (m) => validDate(Number(m[3]), Number(m[2]), Number(m[1]))],
    [/(?<!\d)(\d{1,2})-(\d{1,2})-(\d{4})(?!\d)/g, (m) => validDate(Number(m[3]), Number(m[2]), Number(m[1]))],
  ];
  for (const [pattern, read] of patterns) {
    for (const m of name.matchAll(pattern)) found.push(read(m as RegExpExecArray));
  }
  if (found.some((d) => d === undefined)) return undefined;
  const distinct = new Set(found);
  return distinct.size === 1 ? [...distinct][0] : undefined;
}

/**
 * The field that numbers a row, per source kind: room number, door number, fixture number, the free
 * list's „Nummer“ (`ROOM_FIELDS`, `DOOR_FIELDS`, `FIXTURE_FIELDS` in `modules/flaechen`, the list
 * kinds in `packages/list-lv`). The Mengenfächer names its id column in its mapping (`id`).
 */
const NUMBER_FIELD: Partial<Record<SourceRef['kind'], string>> = {
  raumliste: 'number',
  tuerliste: 'id',
  einbauten: 'id',
  liste: 'nummer',
};

/**
 * The key columns a comparison starts with: the column the Stand's mapping gives the number field
 * of its kind, if the mapping says so; else none (then a comparison says only „neu“ and
 * „entfallen“). Never a fallback id: those count rows by position.
 */
export function defaultKeyColumns(stand: Pick<SourceStand, 'source' | 'mapping'>): string[] {
  const mapping = stand.mapping;
  if (!mapping) return [];
  if (Array.isArray(mapping)) {
    const field = NUMBER_FIELD[stand.source.kind];
    if (!field) return [];
    const column = mapping.find((m) => m.field === field)?.column;
    return column && column.trim() !== '' ? [column] : [];
  }
  if (stand.source.kind !== 'mengenfaecher') return [];
  const id = (mapping as { id?: unknown }).id;
  return typeof id === 'string' && id.trim() !== '' ? [id] : [];
}

/** Which of the two compared Stände has no stored table. */
export type StandSide = 'a' | 'b';

export type StandComparison = { ok: true; diff: RowDiff } | { ok: false; reason: 'no-content'; without: StandSide[] };

/**
 * Compare two Stände (`a` before, `b` after) over their read tables (`diffRows`). A Stand without a
 * stored table (a migrated Stand 1, an IFC model, a block's file) cannot be compared: the answer
 * names which one — never an empty table standing in for it.
 */
export function compareStands(
  a: Pick<SourceStand, 'table'>,
  b: Pick<SourceStand, 'table'>,
  keyColumns: readonly string[],
): StandComparison {
  const without: StandSide[] = [];
  if (!a.table) without.push('a');
  if (!b.table) without.push('b');
  if (!a.table || !b.table) return { ok: false, reason: 'no-content', without };
  return { ok: true, diff: diffRows(a.table, b.table, keyColumns) };
}

/** The Stände of one source, newest first (by number; the active one carries `active: true`). */
export function standsOfSource(stands: readonly SourceStand[], source: SourceRef): SourceStand[] {
  return stands.filter((s) => sameSource(s.source, source)).sort((x, y) => numberOf(y.id) - numberOf(x.id));
}
