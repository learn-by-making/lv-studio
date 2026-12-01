/**
 * Prüfmarken set by hand in the store (gbn/21): thin
 * actions over the pure ones of `@lv-studio/core` (`check-marks.ts`), and `openMarks()`, the open
 * marks of the open LV with a way to each.
 *
 * Like every LV edit (`lv-actions.ts`), each action writes one log line and one undo step, so undo
 * and redo take a mark back and forth with the rest of the planner's layer. A mark is a reminder,
 * not a value: an action here changes the positions' `marks` and nothing else — it starts no run,
 * leaves the run state („nicht aktuell“) and every quantity, price, text and lock as they were.
 */
import {
  appendLog,
  type EditResult,
  editCheckMarkNote,
  historyStep,
  isOpenMark,
  type Lv,
  checkMarkPlace,
  rememberStep,
  removeCheckMark,
  setCheckMark,
  setCheckMarkDone,
  settleDuplicateMarks,
  settledDuplicatesText,
  CHECK_MARK_KIND_WORD,
} from '@lv-studio/core';
import type { CheckMarkField, CheckMarkKind, Position, Project } from '@lv-studio/lv-model';
import type { StoreApi } from 'zustand';
import type { LvResult } from './lv-actions.js';
import type { NavTarget } from './navigation.js';
import type { StoreState } from './store.js';

export interface CheckMarksState {
  /** Set a Prüfmarke on a position (`field` absent) or on one of its values, with an optional note. */
  markSet: (positionKey: string, input?: { field?: CheckMarkField; note?: string }) => LvResult;
  /** Write, change or clear (empty) the note of a mark. */
  markNote: (positionKey: string, markId: string, note: string) => LvResult;
  /** Set a mark done („erledigt“) or open again. */
  markDone: (positionKey: string, markId: string, done: boolean) => LvResult;
  /** Remove a mark. */
  markRemove: (positionKey: string, markId: string) => LvResult;
}

type Set = StoreApi<StoreState>['setState'];
type Get = StoreApi<StoreState>['getState'];

function now(): string {
  return new Date().toISOString();
}

export function checkMarkActions(set: Set, get: Get): CheckMarksState {
  /** Apply a mark edit: the LV's positions, one log line, one undo step. Nothing else is touched. */
  function apply(edit: (lv: Lv, at: string) => EditResult, label: string): LvResult {
    const project = get().project;
    if (!project) return { ok: false, grund: 'Kein Projekt geöffnet.' };
    const at = now();
    const before: Lv = { titles: project.titles, positions: project.positions };
    const r = edit(before, at);
    if (!r.ok) return r;
    const oz = r.lv.positions.find((p) => p.key === r.keys[0])?.oz;
    set({
      project: {
        ...project,
        positions: r.lv.positions,
        log: appendLog(project.log, 'edit', r.text, at),
        history: rememberStep(project.history, historyStep(before, r.lv, oz ? `${label} ${oz}` : label, at)),
      },
      dirty: true,
      saved: false,
    });
    return { ok: true, keys: r.keys, text: r.text };
  }

  return {
    markSet: (positionKey, input = {}) =>
      apply((lv, at) => setCheckMark(lv, positionKey, input, at), 'Prüfmarke setzen'),
    markNote: (positionKey, markId, note) =>
      apply((lv) => editCheckMarkNote(lv, positionKey, markId, note), 'Prüfmarke Notiz'),
    markDone: (positionKey, markId, done) =>
      apply(
        (lv, at) => setCheckMarkDone(lv, positionKey, markId, done, at),
        done ? 'Prüfmarke erledigt' : 'Prüfmarke wieder offen',
      ),
    markRemove: (positionKey, markId) =>
      apply((lv) => removeCheckMark(lv, positionKey, markId), 'Prüfmarke entfernen'),
  };
}

/**
 * The mark „Duplikat“ goes with the first change of its position (gbn/22): every store action that
 * writes the LV with an undo step passes the project before and after through here, before the step
 * is taken. Positions whose content changed lose their open „Duplikat“ mark, and one log line says
 * which. A project in which none went comes back as it was.
 */
export function withDuplicatesSettled(before: Pick<Project, 'positions'>, after: Project, at: string): Project {
  const { positions, settled } = settleDuplicateMarks(before.positions, after.positions);
  const text = settledDuplicatesText(settled);
  if (!text) return after;
  return { ...after, positions, log: appendLog(after.log, 'edit', text, at) };
}

/* ---------- reading: the open marks of the open LV ---------- */

/** One open mark, with the way to its position. */
export interface OpenMarkItem {
  positionKey: string;
  oz: string;
  markId: string;
  /** The value it sits on; absent: the whole position. */
  field?: CheckMarkField;
  /** Set by the app (gbn/22): `duplikat`. Absent: set by hand. */
  kind?: CheckMarkKind;
  /** „Position“ or the value's name („Menge“, „EP“ …); for a mark the app set, with its word („Position · Duplikat“). */
  place: string;
  note?: string;
  /** When it was set. */
  at: string;
  /** The position is out of the LV („entfernt“ or „entfallen“); its mark is still open. */
  removed: boolean;
  target: NavTarget;
}

export interface OpenMarks {
  count: number;
  items: OpenMarkItem[];
}

/**
 * The open Prüfmarken of an LV, in the LV's order (by position, then in the order they were set).
 * A mark on a position that is out of the LV is still open and still listed, marked `removed`:
 * a reminder does not end because its row went.
 */
export function openMarksIn(positions: readonly Position[]): OpenMarks {
  const items: OpenMarkItem[] = [];
  for (const p of positions) {
    for (const m of p.marks ?? []) {
      if (!isOpenMark(m)) continue;
      items.push({
        positionKey: p.key,
        oz: p.oz,
        markId: m.id,
        ...(m.field ? { field: m.field } : {}),
        ...(m.kind ? { kind: m.kind } : {}),
        place: m.kind ? `${checkMarkPlace(m)} · ${CHECK_MARK_KIND_WORD[m.kind]}` : checkMarkPlace(m),
        ...(m.note ? { note: m.note } : {}),
        at: m.at,
        removed: p.flags.isRemoved === true,
        target: { kind: 'position', key: p.key },
      });
    }
  }
  return { count: items.length, items };
}

/** The open Prüfmarken of the open LV (the store's project); none without a project. */
export function openMarks(s: { project: Pick<Project, 'positions'> | null }): OpenMarks {
  return openMarksIn(s.project?.positions ?? []);
}
