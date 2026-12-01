/**
 * The typing mode of the LV table: value, Enter, next row — down
 * one column, Menge or EP, with one „Grund / Quelle“ for the whole mode, which may stay empty. Two uses: the
 * Mengenermittlung was made in another program and is typed in; or an LV whose values are missing
 * is finished, and those cells are unlocked together.
 *
 * Nothing here is a second way to write a manual value. Each value goes through the path a single
 * value in the table takes: `requestUnlock` + `applyManualValue` for the quantity (core
 * `setOverride`), `setManualPrice` for the EP (core `setPrice`) — so it keeps its original, the
 * mode's reason and its own moment, writes its usual log line and is its own undo step. What the
 * mode adds is one log line at its start (column, scope, reason), for „nur fehlende Mengen“ the
 * unlock line, and one line at its end with the count and the values as details.
 *
 * The mode itself (`typing`) is session state: it is not in the project file and the format does
 * not change. It belongs to the project it was started in (its start line in the log) and is
 * dropped when that project is gone.
 */
import {
  appendLog,
  readTyped,
  type TypedValue,
  type TypingColumn,
  type TypingScope,
  TYPING_COLUMN_WORD,
  typingEndDetails,
  typingEndText,
  typingStartText,
  typingUnlockText,
  typingValueText,
  unlockField,
} from '@lv-studio/core';
import {
  hasQuantityAndPrice,
  isLumpSumOverRooms,
  isUnlocked,
  kindOf,
  type LogEntry,
  POSITION_KIND_WORD,
  type Position,
  quantityOf,
} from '@lv-studio/lv-model';
import type { StoreApi } from 'zustand';
import type { LvResult } from './lv-actions.js';
import { checkInput, quantityMissingInRow, type TablesState, tablesGroups } from './lv-table.js';
import type { StoreState } from './store.js';

export type { TypingColumn, TypingScope, TypedValue } from '@lv-studio/core';

/** The running mode. `null` while none runs. */
export interface TypingMode {
  column: TypingColumn;
  reason: string;
  scope: TypingScope;
  /** The moment the mode began (the start line's time). */
  startedAt: string;
  /**
   * The rows of the mode, fixed at its start, for scope `fehlt`: the positions whose value was
   * missing then. A value typed in the mode does not take its row out, so a value just typed can
   * be corrected in the same mode. `null` for scope `alle`: every row that takes a value.
   */
  keys: string[] | null;
  /** Values written in the mode. */
  written: number;
  /** Rows left by an empty Enter or with the value they already had. */
  skipped: number;
  /** The values written, in the order typed (for the end line). */
  values: TypedValue[];
  /** The id and text of the start line: the mode belongs to the project whose log has it. */
  startLogId: number;
  startText: string;
}

export type TypingWriteResult =
  /** Written through the single manual-value path. `next`: the row Enter goes to, or `null` at the end. */
  | { ok: true; written: true; value: TypedValue; next: string | null }
  /** Nothing written: empty input, or the value the cell already had. Counted as skipped. */
  | { ok: true; written: false; unchanged: boolean; next: string | null }
  /** Refused with a German reason; the cell stays as it was and the cursor stays. */
  | { ok: false; grund: string };

export interface TypingModeState {
  typing: TypingMode | null;
  /**
   * Start the mode: one column, one „Grund / Quelle“ (may be empty), all rows or only those
   * whose value is missing. Logs one line; for Menge with `fehlt` the missing quantities are
   * unlocked together (core `unlockField`) and that is logged too. `keys`: the rows of the mode.
   */
  typingStart: (column: TypingColumn, reason: string, scope: TypingScope) => LvResult;
  /**
   * What Enter does: write `input` (as typed, de-DE) into the mode's column of this position.
   * Empty skips and leaves the cell; not a number is refused; a number goes through the single
   * manual-value path with the mode's reason.
   */
  typingWrite: (positionKey: string, input: string) => TypingWriteResult;
  /** End the mode (its button or Escape): one log line with the count and the values. */
  typingEnd: () => LvResult;
  /** The next row of the running mode after `fromKey` (`null`: the first), or `null` at the end. */
  typingNext: (fromKey: string | null) => string | null;
}

/* ---------- pure: which rows the mode visits ---------- */

/**
 * Does this position take a value in this column? Not a deleted one, not a kind without quantity
 * and price (Hinweistext, Ausführungsbeschreibung, Dokument: `hasQuantityAndPrice`), and in the
 * Menge column not a lump sum over rooms (`isLumpSumOverRooms`: its 1 is the rule and the rooms are
 * its basis). Every other lump sum takes a quantity, as in the single editor.
 */
export function typingTakes(p: Position, column: TypingColumn): boolean {
  if (p.flags.isRemoved) return false;
  if (!hasQuantityAndPrice(p)) return false;
  if (column === 'menge' && isLumpSumOverRooms(p)) return false;
  return true;
}

/** Is the value of this column missing („fehlt“)? The quantity as the table says it; a price that is `null`. */
export function typingMissing(p: Position, column: TypingColumn): boolean {
  if (!hasQuantityAndPrice(p)) return false;
  return column === 'menge' ? quantityMissingInRow(p) : p.unitPrice === null;
}

/** An open conflict on this column: it is decided first, never typed over in passing. */
function openConflict(p: Position, column: TypingColumn): boolean {
  return column === 'menge' ? p.conflicts.quantity !== undefined : p.priceConflict !== undefined;
}

/** The positions in the table's order: titles in their order, live positions under each. */
export function typingOrder(s: TablesState): Position[] {
  return tablesGroups(s).flatMap((g) => g.positions);
}

/** The rows a mode with this column and scope would visit now, in the table's order. */
export function typingRowsFor(s: TablesState, column: TypingColumn, scope: TypingScope): Position[] {
  return typingOrder(s).filter(
    (p) => typingTakes(p, column) && !openConflict(p, column) && (scope === 'alle' || typingMissing(p, column)),
  );
}

/**
 * The row Enter goes to: the first row after `fromKey` in `order` that takes a value in the column,
 * has no open conflict there and, when `keys` is given (scope `fehlt`), is one of the mode's rows.
 * `fromKey` `null` (or not in `order`) starts at the top. `null` at the end: no wrap-around.
 */
export function nextTypingRow(
  order: readonly Position[],
  fromKey: string | null,
  column: TypingColumn,
  keys: readonly string[] | null,
): string | null {
  const among = keys ? new Set(keys) : null;
  const from = fromKey === null ? -1 : order.findIndex((p) => p.key === fromKey);
  for (let i = from + 1; i < order.length; i += 1) {
    const p = order[i] as Position;
    if (!typingTakes(p, column) || openConflict(p, column)) continue;
    if (among && !among.has(p.key)) continue;
    return p.key;
  }
  return null;
}

/** The rows of the running mode, in the table's order (for a count „noch n“ on screen). */
export function typingRows(s: TablesState & Pick<StoreState, 'typing'>): Position[] {
  const t = s.typing;
  if (!t) return [];
  const among = t.keys ? new Set(t.keys) : null;
  return typingOrder(s).filter(
    (p) => typingTakes(p, t.column) && !openConflict(p, t.column) && (!among || among.has(p.key)),
  );
}

/** Why this row takes no value in the running mode, or `null`. */
function typingRefusal(p: Position, t: TypingMode): string | null {
  const word = TYPING_COLUMN_WORD[t.column];
  if (!hasQuantityAndPrice(p)) {
    return `${p.oz}: ${POSITION_KIND_WORD[kindOf(p)]} hat ${t.column === 'menge' ? 'keine Menge' : 'keinen Preis'}.`;
  }
  if (t.column === 'menge' && isLumpSumOverRooms(p)) {
    return `${p.oz}: Pauschale über Räume — die Menge ist 1, die Räume sind ihre Grundlage.`;
  }
  if (openConflict(p, t.column)) return `${p.oz}: offener Konflikt bei ${word} — zuerst entscheiden.`;
  if (t.keys && !t.keys.includes(p.key)) {
    return `${p.oz}: gehört nicht zum Eingabemodus — beim Start fehlte ${t.column === 'menge' ? 'ihre Menge' : 'ihr EP'} nicht.`;
  }
  return null;
}

function belongs(log: readonly LogEntry[], t: TypingMode): boolean {
  return log.some((e) => e.id === t.startLogId && e.ts === t.startedAt && e.text === t.startText);
}

function columnValue(p: Position, column: TypingColumn): number | null {
  if (column === 'ep') return p.unitPrice;
  return quantityMissingInRow(p) ? null : quantityOf(p);
}

/* ---------- the store slice ---------- */

type Set = StoreApi<StoreState>['setState'];
type Get = StoreApi<StoreState>['getState'];

function now(): string {
  return new Date().toISOString();
}

const NONE = 'Kein Eingabemodus aktiv.';

export function typingActions(set: Set, get: Get): TypingModeState {
  /** The running mode of the open project; a mode of a project that is gone is dropped. */
  function running(): TypingMode | null {
    const t = get().typing;
    if (!t) return null;
    const project = get().project;
    if (project && belongs(project.log, t)) return t;
    set({ typing: null });
    return null;
  }

  function next(t: TypingMode, fromKey: string | null): string | null {
    return nextTypingRow(typingOrder(get()), fromKey, t.column, t.keys);
  }

  function skip(t: TypingMode, positionKey: string, unchanged: boolean): TypingWriteResult {
    set({ typing: { ...t, skipped: t.skipped + 1 } });
    return { ok: true, written: false, unchanged, next: next(t, positionKey) };
  }

  return {
    typing: null,

    typingStart: (column, reason, scope) => {
      const project = get().project;
      if (!project) return { ok: false, grund: 'Kein Projekt geöffnet.' };
      if (running()) {
        return { ok: false, grund: 'Der Eingabemodus läuft schon. Zuerst beenden (Knopf oder Escape), dann neu beginnen.' };
      }
      const rows = typingRowsFor(get(), column, scope);
      if (rows.length === 0) {
        const what = column === 'menge' ? 'eine Menge' : 'einen EP';
        return {
          ok: false,
          grund:
            scope === 'fehlt'
              ? `Keine Position, deren ${TYPING_COLUMN_WORD[column]} fehlt.`
              : `Keine Position im LV nimmt ${what}.`,
        };
      }
      const at = now();
      const text = typingStartText(column, scope, reason, rows.length);
      let log = appendLog(project.log, 'edit', text, at);
      const startLogId = (log[0] as LogEntry).id;
      let positions = project.positions;
      if (column === 'menge' && scope === 'fehlt') {
        // The missing quantities are unlocked together, through core's unlock. A missing quantity
        // carries no lock today (`isUnlocked`), so this usually opens nothing — it is still said.
        const keys = new Set(rows.map((p) => p.key));
        let opened = 0;
        let open = 0;
        positions = positions.map((p) => {
          if (!keys.has(p.key)) return p;
          if (isUnlocked(p, 'quantity')) {
            open += 1;
            return p;
          }
          opened += 1;
          return unlockField(p, 'quantity');
        });
        log = appendLog(log, 'unlock', typingUnlockText(opened, open), at);
      }
      set({
        project: { ...project, positions, log },
        typing: {
          column,
          reason: reason.trim(),
          scope,
          startedAt: at,
          keys: scope === 'fehlt' ? rows.map((p) => p.key) : null,
          written: 0,
          skipped: 0,
          values: [],
          startLogId,
          startText: text,
        },
        dirty: true,
        saved: false,
      });
      return { ok: true, keys: rows.map((p) => p.key), text };
    },

    typingWrite: (positionKey, input) => {
      const t = running();
      if (!t) return { ok: false, grund: NONE };
      const p = get().project?.positions.find((x) => x.key === positionKey);
      if (!p || p.flags.isRemoved) return { ok: false, grund: `Position „${positionKey}“ ist nicht im LV.` };
      const refusal = typingRefusal(p, t);
      if (refusal) return { ok: false, grund: refusal };
      const typed = readTyped(input, t.column);
      if (typed.kind === 'empty') return skip(t, positionKey, false);
      if (typed.kind === 'refused') return { ok: false, grund: `${p.oz}: ${typed.reason}` };
      // The single editor's rule decides what a value is (`checkInput`): the same value with the
      // same reason is no change. The mode's reason stands for every value.
      const field = t.column === 'menge' ? 'quantity' : 'unitPrice';
      // „Grund / Quelle“ may be empty: then no reason is made up — the value keeps none, the log
      // line says „ohne Angabe“.
      const checked = checkInput(p, field, input, t.reason, () => typed.value, {
        quantityReason: t.reason,
        priceReason: t.reason,
        reasonOptional: true,
      });
      if (!checked.ok) return { ok: false, grund: `${p.oz}: ${typed.value} lässt sich nicht eintragen.` };
      if (!checked.change) return skip(t, positionKey, true);
      if (checked.field === 'quantity') {
        get().requestUnlock({ positionKey, field: 'quantity' });
        get().applyManualValue(checked.value, checked.reason);
      } else if (checked.field === 'unitPrice' && checked.value !== null) {
        const r = get().setManualPrice(positionKey, checked.value, checked.reason);
        if (!r.ok) return { ok: false, grund: r.grund };
      } else {
        return { ok: false, grund: `${p.oz}: ${typed.value} lässt sich nicht eintragen.` };
      }
      const after = get().project?.positions.find((x) => x.key === positionKey);
      if (!after) return { ok: false, grund: `Position „${positionKey}“ ist nicht im LV.` };
      const at = (t.column === 'menge' ? after.overrides.quantity?.date : after.manualPrice?.date) ?? now();
      const value: TypedValue = {
        positionKey,
        oz: after.oz,
        before: typingValueText(t.column, columnValue(p, t.column), p.unit),
        after: typingValueText(t.column, columnValue(after, t.column), after.unit),
        at,
      };
      const mode = get().typing ?? t;
      set({ typing: { ...mode, written: mode.written + 1, values: [...mode.values, value] } });
      return { ok: true, written: true, value, next: next(t, positionKey) };
    },

    typingEnd: () => {
      const t = running();
      if (!t) return { ok: false, grund: NONE };
      const project = get().project;
      if (!project) {
        set({ typing: null });
        return { ok: false, grund: NONE };
      }
      const text = typingEndText(t.column, t.reason, t.written, t.skipped);
      set({
        project: {
          ...project,
          log: appendLog(project.log, 'edit', text, now(), typingEndDetails(t.column, t.reason, t.values)),
        },
        typing: null,
        dirty: true,
        saved: false,
      });
      return { ok: true, keys: t.values.map((v) => v.positionKey), text };
    },

    typingNext: (fromKey) => {
      const t = running();
      return t ? next(t, fromKey) : null;
    },
  };
}
