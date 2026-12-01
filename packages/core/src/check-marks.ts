import {
  type CheckMark,
  type CheckMarkField,
  type CheckMarkKind,
  checkMarkFields,
  type Position,
} from '@lv-studio/lv-model';
import type { EditResult, Lv } from './lvedit.js';

/**
 * Prüfmarken set by hand (gbn/21): „!“ on a position or on one of its
 * values, with an optional note — a reminder to check it later.
 *
 * Five pure actions: set, edit the note, done, undone, remove. Each returns the new LV with one
 * sentence for the log (what, where, when — who is not recorded, as everywhere in the log), or a
 * refusal in German; the store writes the line and the undo step, once per action, like every LV
 * edit (`lvedit.ts`).
 *
 * A mark is a reminder, never a value. These functions touch `marks` and nothing else: no quantity,
 * price, text, unit, lock, conflict or flag changes, and nothing is recalculated.
 */

/** The value fields a mark can sit on, as the log and the screen name them. */
export const CHECK_MARK_FIELD_WORD: Readonly<Record<CheckMarkField, string>> = {
  quantity: 'Menge',
  unitPrice: 'EP',
  shortText: 'Kurztext',
  longText: 'Langtext',
  unit: 'Einheit',
};

/** Where a mark sits, in words: „Position“ or the value's name. */
export function checkMarkPlace(mark: Pick<CheckMark, 'field'>): string {
  return mark.field ? CHECK_MARK_FIELD_WORD[mark.field] : 'Position';
}

/** The word of a mark the app set itself (gbn/22), as the log and the screen name it. */
export const CHECK_MARK_KIND_WORD: Readonly<Record<CheckMarkKind, string>> = {
  duplikat: 'Duplikat',
};

/** Where a mark sits and, for one the app set, its word: „Position · Duplikat“. */
function markLabel(mark: Pick<CheckMark, 'field' | 'kind'>): string {
  return `${checkMarkPlace(mark)}${mark.kind ? ` · ${CHECK_MARK_KIND_WORD[mark.kind]}` : ''}`;
}

/** Is it the mark „Duplikat“ (gbn/22)? */
export function isDuplicateMark(mark: CheckMark): boolean {
  return mark.kind === 'duplikat';
}

/**
 * A position made by copying or duplicating, with its one mark „Duplikat“ on the whole position. It
 * carries none of the marks of its original: whatever stood there was about the original.
 */
export function withDuplicateMark(position: Position, at: string): Position {
  return { ...position, marks: [{ id: 'm1', at, kind: 'duplikat' }] };
}

/** A position without what is not its content: its marks and where it stands (OZ, title, OZ by hand). */
function contentOf(position: Position): string {
  const { marks: _m, oz: _o, title: _t, ozSet: _s, ozFixed: _f, ...content } = position;
  return JSON.stringify(content);
}

/**
 * The mark „Duplikat“ goes by itself with the first change of its position (gbn/22): every edit
 * that writes the LV hands its positions before and after here. A position whose content changed
 * (quantity, price, text, unit, kind, a deletion … — anything but its marks and where it stands:
 * a renumbering or a move is not a change of the position) loses its open „Duplikat“ mark. A
 * position that is new in `after` keeps it: that is the copy being made.
 *
 * Returns the positions (the same array when nothing went) and the positions whose mark went, for
 * the log line. The undo step of the edit holds the position with its mark, so undo brings it back.
 */
export function settleDuplicateMarks(
  before: readonly Position[],
  after: Position[],
): { positions: Position[]; settled: Position[] } {
  const old = new Map(before.map((p) => [p.key, p]));
  const settled: Position[] = [];
  const positions = after.map((p) => {
    if (!(p.marks ?? []).some((m) => isDuplicateMark(m) && isOpenMark(m))) return p;
    const was = old.get(p.key);
    if (!was || was === p || contentOf(was) === contentOf(p)) return p;
    const marks = (p.marks ?? []).filter((m) => !(isDuplicateMark(m) && isOpenMark(m)));
    const { marks: _m, ...rest } = p;
    const next: Position = marks.length > 0 ? { ...rest, marks } : rest;
    settled.push(next);
    return next;
  });
  return { positions: settled.length > 0 ? positions : after, settled };
}

/** The log line for the „Duplikat“ marks that went with a change, or `null` when none went. */
export function settledDuplicatesText(settled: readonly Position[]): string | null {
  if (settled.length === 0) return null;
  return `Prüfmarke „Duplikat“ entfällt mit der ersten Änderung: ${settled.map((p) => p.oz).join(', ')}`;
}

/** Is the mark open (not done)? */
export function isOpenMark(mark: CheckMark): boolean {
  return mark.done === undefined;
}

/** The open marks of a position, in the order they were set. */
export function openMarksOf(position: Position): CheckMark[] {
  return (position.marks ?? []).filter(isOpenMark);
}

/** The next free id within a position: `m1`, `m2` … (an id is never reused while its mark is there). */
function nextMarkId(marks: readonly CheckMark[]): string {
  const taken = new Set(marks.map((m) => m.id));
  let n = marks.length + 1;
  while (taken.has(`m${n}`)) n += 1;
  return `m${n}`;
}

const no = (why: string): EditResult => ({ ok: false, grund: why });

/** A note as stored: trimmed, absent when empty. */
function cleanNote(note: string | undefined): string | undefined {
  const t = note?.trim() ?? '';
  return t === '' ? undefined : t;
}

/** The note as the log quotes it. */
function quoted(note: string | undefined): string {
  return note ? ` · „${note}“` : '';
}

/** The position and one of its marks, or why not. */
function find(
  lv: Lv,
  positionKey: string,
  markId?: string,
): { position: Position; mark: CheckMark | null } | { grund: string } {
  const position = lv.positions.find((p) => p.key === positionKey);
  if (!position) return { grund: `Position „${positionKey}“ ist nicht im LV.` };
  if (markId === undefined) return { position, mark: null };
  const mark = (position.marks ?? []).find((m) => m.id === markId);
  if (!mark) return { grund: `${position.oz}: keine Prüfmarke „${markId}“.` };
  return { position, mark };
}

/** The LV with this position's marks replaced; every other field of every position stays as it was. */
function withMarks(lv: Lv, position: Position, marks: CheckMark[]): Lv {
  const { marks: _old, ...rest } = position;
  const next: Position = marks.length > 0 ? { ...rest, marks } : rest;
  return { titles: lv.titles, positions: lv.positions.map((p) => (p.key === position.key ? next : p)) };
}

function done(lv: Lv, position: Position, marks: CheckMark[], text: string): EditResult {
  return { ok: true, lv: withMarks(lv, position, marks), text, keys: [position.key] };
}

/**
 * Set a mark on a position (`field` absent) or on one of its values, with an optional note. Several
 * marks may stand on the same place: each is its own reminder.
 */
export function setCheckMark(
  lv: Lv,
  positionKey: string,
  input: { field?: CheckMarkField; note?: string },
  at: string,
): EditResult {
  const found = find(lv, positionKey);
  if ('grund' in found) return no(found.grund);
  const { position } = found;
  if (input.field !== undefined && !(checkMarkFields as readonly string[]).includes(input.field)) {
    return no(`${position.oz}: „${String(input.field)}“ ist kein Wert, an dem eine Prüfmarke stehen kann.`);
  }
  const marks = position.marks ?? [];
  const note = cleanNote(input.note);
  const mark: CheckMark = {
    id: nextMarkId(marks),
    ...(input.field ? { field: input.field } : {}),
    ...(note ? { note } : {}),
    at,
  };
  return done(lv, position, [...marks, mark], `Prüfmarke gesetzt: ${position.oz} ${checkMarkPlace(mark)}${quoted(note)}`);
}

/** Write, change or clear (empty text) the note of a mark. The same note again is no change. */
export function editCheckMarkNote(lv: Lv, positionKey: string, markId: string, note: string): EditResult {
  const found = find(lv, positionKey, markId);
  if ('grund' in found) return no(found.grund);
  const { position, mark } = found as { position: Position; mark: CheckMark };
  const next = cleanNote(note);
  if (next === mark.note) return no(`${position.oz}: die Notiz der Prüfmarke ist schon so.`);
  const { note: _n, ...without } = mark;
  const changed: CheckMark = next ? { ...without, note: next } : without;
  const marks = (position.marks ?? []).map((m) => (m.id === markId ? changed : m));
  const what = next ? `Notiz ${mark.note ? 'geändert' : 'geschrieben'}${quoted(next)}` : 'Notiz gelöscht';
  return done(lv, position, marks, `Prüfmarke ${position.oz} ${markLabel(mark)}: ${what}`);
}

/**
 * Set a mark done („erledigt“, with its moment) or open again (`isDone` false). A done mark stays
 * readable with its note; it is no longer counted as open.
 */
export function setCheckMarkDone(
  lv: Lv,
  positionKey: string,
  markId: string,
  isDone: boolean,
  at: string,
): EditResult {
  const found = find(lv, positionKey, markId);
  if ('grund' in found) return no(found.grund);
  const { position, mark } = found as { position: Position; mark: CheckMark };
  if (isDone && mark.done) return no(`${position.oz}: die Prüfmarke ist schon erledigt.`);
  if (!isDone && !mark.done) return no(`${position.oz}: die Prüfmarke ist offen.`);
  const { done: _d, ...open } = mark;
  const changed: CheckMark = isDone ? { ...open, done: { at } } : open;
  const marks = (position.marks ?? []).map((m) => (m.id === markId ? changed : m));
  return done(
    lv,
    position,
    marks,
    `Prüfmarke ${isDone ? 'erledigt' : 'wieder offen'}: ${position.oz} ${markLabel(mark)}${quoted(mark.note)}`,
  );
}

/** Remove a mark, open or done. The log line keeps what it said. */
export function removeCheckMark(lv: Lv, positionKey: string, markId: string): EditResult {
  const found = find(lv, positionKey, markId);
  if ('grund' in found) return no(found.grund);
  const { position, mark } = found as { position: Position; mark: CheckMark };
  const marks = (position.marks ?? []).filter((m) => m.id !== markId);
  return done(
    lv,
    position,
    marks,
    `Prüfmarke entfernt: ${position.oz} ${markLabel(mark)}${mark.done ? ' (erledigt)' : ''}${quoted(mark.note)}`,
  );
}
