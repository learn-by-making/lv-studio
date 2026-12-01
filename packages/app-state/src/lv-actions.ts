/**
 * The LV editing actions an AVA-style table needs (brief 15 §7), as thin
 * store actions over the pure functions of `@lv-studio/core` (`lvedit.ts`,
 * `source-values.ts`, `merge.ts`).
 *
 * Every action that changes the LV writes one log line and one undo step;
 * the undo stack lives in the project (`Project.verlauf`), so it belongs to
 * the open Spur and survives a Spur switch and a save. Undo restores the
 * manual layer; the log is not rolled back — the undo is an entry of its own.
 *
 * Kept apart from `store.ts` only for size; `useStore` spreads them in.
 */
import {
  appendLog,
  confirmSourceValues,
  duplicatePositions,
  type EditResult,
  insertExecutionDescription,
  insertDocument,
  insert,
  insertHintText,
  insertPosition,
  insertTitle,
  type OutlineInsert,
  type OutlinePlan,
  planOutlineInsert,
  renameTitle,
  deleteTitle,
  keepManualValue,
  type Lv,
  readClipboard,
  deletePositions,
  gonePositionCount,
  markHistoryReplaced,
  removeGonePositions,
  rememberStep,
  type NewPosition,
  renumber,
  type PositionKindOptions,
  type SourceValueChange,
  type SourceValueSelection,
  sourceValueChanges,
  sourceValueSnapshot,
  mergeSourceValues,
  undo,
  setExecutionLike,
  setOzFixed,
  setPositionKind,
  setAddOnTarget,
  restorePositions,
  takeSourceValue,
  historyStep,
  movePositions,
  moveTitle,
  redo,
  type Target,
  clipboardFrom,
} from '@lv-studio/core';
import {
  DEFAULT_OZ_MASK,
  type HistoryEntry,
  normalizeOzMask,
  type OzMask,
  type ManualChange,
  type OverridableField,
  type PositionKind,
  type Project,
  type SumBreakdown,
  type SumRule,
  sumBreakdown,
  sumRuleFrom,
} from '@lv-studio/lv-model';
import type { StoreApi } from 'zustand';
import { withDuplicatesSettled } from './check-marks.js';
import type { LvOptions } from './work-state.js';
import type { StoreState } from './store.js';

export type LvResult =
  | { ok: true; keys: string[]; text: string; meldungen?: string[] }
  | { ok: false; grund: string };

export interface Clipboard {
  art: 'kopieren' | 'ausschneiden';
  /** Tab-separated, with a header row: what Excel and other programs get. */
  tsv: string;
  /** The internal format with every field (`lvstudio-positionen/1`). */
  json: string;
  anzahl: number;
}

export const STANDARD_LV_OPTIONS: LvOptions = { mask: DEFAULT_OZ_MASK, autoNumber: false };

export interface LvActionsState {
  /** OZ mask and auto-renumbering for this project (folded into the project). */
  lvOptions: LvOptions;
  /** The last copy or cut, across Spuren. The app also puts `tsv`/`json` on the system clipboard. */
  clipboard: Clipboard | null;

  setLvOptions: (patch: Partial<LvOptions>) => void;
  /** Delete: the positions stay „entfernt", out of every total, and do not come back on regeneration. */
  deletePositions: (keys: readonly string[], reason?: string) => LvResult;
  restorePositions: (keys: readonly string[]) => LvResult;
  /**
   * „Alle entfallenen Positionen entfernen“: every „entfallen“ position goes, with its values by hand
   * and marks; one undo step, one log line per position. None: refused with the reason, nothing done.
   */
  removeGonePositions: () => LvResult;
  /** How many „entfallen“ positions `removeGonePositions` would remove now (the screen asks once). */
  gonePositionCount: () => number;
  undoLv: () => LvResult;
  redoLv: () => LvResult;
  canUndoLv: () => boolean;
  canRedoLv: () => boolean;
  movePositions: (keys: readonly string[], target: Target) => LvResult;
  /** `parent`: move an Untertitel under another Titel; absent keeps its Titel. */
  moveTitle: (titleKey: string, index: number, parent?: string | null) => LvResult;
  renameTitle: (titleKey: string, name: string) => LvResult;
  /** Delete an empty title with its Untertitel. */
  deleteTitle: (titleKey: string) => LvResult;
  insertPosition: (target: Target, fields?: Partial<NewPosition>) => LvResult;
  /** `index` counts among the siblings; `parent` makes it an Untertitel of that Titel. */
  insertTitle: (index: number, name: string, parent?: string | null) => LvResult;
  /**
   * „Titel davor“, „Titel danach“, „Untertitel“ planned on a copy: the LV after it, the
   * OZ that would change and the mask it needs. Writes nothing; the screen shows a plan that changes
   * an OZ as a preview first (`planChangesOz`).
   */
  planOutline: (request: OutlineInsert) => OutlinePlan;
  /**
   * Write the insert planned again on the LV as it is now: one log line, one undo step. A plan that
   * needs the Untertitel level widens the project's mask; undoing the step narrows it again (as long
   * as the session lasts; the mask is not part of the undo step in the file).
   */
  insertOutline: (request: OutlineInsert) => LvResult;
  insertHinweistext: (target: Target, text: string) => LvResult;
  /** An Ausführungsbeschreibung (0047): OZ, short and long text, no quantity, no price. */
  insertAusfuehrungsbeschreibung: (
    target: Target,
    texts: { shortText: string; longText?: string },
  ) => LvResult;
  /** A Dokument (Vortext, 0047): a text element in the LV order; first line = heading. */
  insertDoc: (target: Target, text: string) => LvResult;
  duplicatePositions: (keys: readonly string[]) => LvResult;
  copyPositions: (keys: readonly string[]) => Clipboard | null;
  /** Copy, then delete. Pasting them into the same LV moves the same positions back to life. */
  cutPositions: (keys: readonly string[]) => Clipboard | null;
  /** Paste the internal format or a table with a header row; without `text` the store's clipboard. */
  pastePositions: (target: Target, text?: string) => LvResult;
  /** Renumber the whole LV; `step` 1 or 10 for this run (fixed OZ stay), `title` renumbers the titles too. */
  renumberLv: (options?: { titles?: string[]; title?: boolean; step?: number }) => LvResult;
  /**
   * Set the Positionsart. The third argument is the Wahlgruppe (as before) or
   * the options of the kind: `wahlGruppe`, `wahlRolle`, `mitGp`, `zulageZu` (0047).
   */
  setPositionKind: (
    keys: readonly string[],
    kind: PositionKind,
    options?: string | PositionKindOptions,
  ) => LvResult;
  /** „Ausführung wie AB …": point positions to an Ausführungsbeschreibung by key; `null` removes it. */
  setAusfuehrungWie: (keys: readonly string[], executionDescriptionKey: string | null) => LvResult;
  /** The base position of a Zulage, by key; `null` removes it. */
  setAddOnTo: (keys: readonly string[], baseKey: string | null) => LvResult;
  /** The project's sum rule (0047): which kinds enter the net total. Logged. */
  setSumsRule: (patch: Partial<SumRule>) => void;
  setOzFixed: (keys: readonly string[], fixed: boolean) => LvResult;
  /** A conflict decided in its row: keep the planner's value or take the source's. Logged, undoable. */
  resolveConflict: (key: string, field: OverridableField, choice: 'source' | 'manual') => LvResult;
  /** Snapshot the generated values before a source is replaced. Called by the store's import actions. */
  sourceValuesRemember: (file: string) => void;
  /** Acknowledge new source values: all, per title, or per row. Logged with the rows. */
  confirmSourceValues: (selection: SourceValueSelection) => LvResult;
}

type Set = StoreApi<StoreState>['setState'];
type Get = StoreApi<StoreState>['getState'];

/**
 * The masks an undo step changed (an insert that added the Untertitel level): before and after, by
 * the step itself. Kept for the session only: the stored undo step has no field for the mask.
 */
const maskSteps = new WeakMap<HistoryEntry, { before: OzMask; after: OzMask }>();

function now(): string {
  return new Date().toISOString();
}

const withoutProject: LvResult = { ok: false, grund: 'Kein Projekt geöffnet.' };

/** History lines whose manual value is gone after an undo say so; nothing is deleted. */
function historyAfterUndo(history: readonly ManualChange[], project: Project): ManualChange[] {
  const map = new Map(project.positions.map((p) => [p.key, p]));
  return history.map((h) => {
    if (h.status !== 'active') return h;
    const p = map.get(h.positionKey);
    return p && p.overrides[h.field] !== undefined ? h : { ...h, status: 'rückgängig gemacht' };
  });
}

/** After a generation: fold what moved since the snapshot into the open source values. */
export function sourceValuesAfterGenerierung(s: StoreState): StoreState['sourceValues'] {
  const q = s.sourceValues;
  if (!q.before || !s.project) return q;
  const created = sourceValueChanges(q.before, s.project.positions);
  return { file: q.file, before: null, open: mergeSourceValues(q.open, created) };
}

/**
 * An undo label that names its positions, for the visible history
 * („Löschen 1.02.0010, 1.02.0020"): at most three OZ, then how many more.
 */
export function withOz(label: string, keys: readonly string[], before: Lv, after: Lv): string {
  if (keys.length === 0) return label;
  const oz = new Map([...before.positions, ...after.positions].map((p) => [p.key, p.oz]));
  const list = [...new Set(keys.map((k) => oz.get(k)).filter((x): x is string => !!x))];
  if (list.length === 0) return label;
  const rest = list.length - 3;
  return `${label} ${list.slice(0, 3).join(', ')}${rest > 0 ? ` und ${rest} weitere` : ''}`;
}

export function lvActions(set: Set, get: Get): LvActionsState {
  /** Apply an edit: LV, log line, undo step. */
  function apply(label: string, r: EditResult, extra: Partial<Project> = {}): LvResult {
    if (!r.ok) return r;
    const project = get().project;
    if (!project) return withoutProject;
    const at = now();
    const before: Lv = { titles: project.titles, positions: project.positions };
    let log = appendLog(project.log, 'edit', r.text, at);
    for (const line of r.lines ?? []) log = appendLog(log, 'edit', line, at);
    // A „Duplikat“ mark goes with the first change of its position (gbn/22).
    const next = withDuplicatesSettled(before, { ...project, ...extra, titles: r.lv.titles, positions: r.lv.positions, log }, at);
    const after: Lv = { titles: next.titles, positions: next.positions };
    set({
      project: {
        ...next,
        history: rememberStep(project.history, historyStep(before, after, withOz(label, r.keys, before, after), at)),
      },
      dirty: true,
      saved: false,
    });
    return { ok: true, keys: r.keys, text: r.text };
  }

  function lv(): Lv | null {
    const project = get().project;
    return project ? { titles: project.titles, positions: project.positions } : null;
  }

  /** The edit options of the project: the mask, and the auto-renumber setting under the name core reads. */
  function opt() {
    const { mask, autoNumber } = get().lvOptions;
    return { mask, autoNumbering: autoNumber };
  }

  function filing(keys: readonly string[], kind: Clipboard['art']): Clipboard | null {
    const current = lv();
    const project = get().project;
    if (!current || !project) return null;
    const c = clipboardFrom(current, keys, kind, project.name);
    if (c.anzahl === 0) return null;
    const z: Clipboard = { art: kind, ...c };
    set({ clipboard: z });
    return z;
  }

  function verlaufen(direction: 'zurueck' | 'vor'): LvResult {
    const project = get().project;
    if (!project) return withoutProject;
    const current: Lv = { titles: project.titles, positions: project.positions };
    const step = direction === 'zurueck' ? project.history.undo.at(-1) : project.history.redo.at(-1);
    const masks = step ? maskSteps.get(step) : undefined;
    const r =
      direction === 'zurueck'
        ? undo(current, project.history)
        : redo(current, project.history);
    if (!r) {
      return {
        ok: false,
        grund: direction === 'zurueck' ? 'Nichts rückgängig zu machen.' : 'Nichts zu wiederholen.',
      };
    }
    const text = `${direction === 'zurueck' ? 'Rückgängig' : 'Wiederholt'}: ${r.label}`;
    const next: Project = {
      ...project,
      titles: r.lv.titles,
      positions: r.lv.positions,
      history: r.verlauf,
      log: appendLog(project.log, 'edit', text, now()),
    };
    set((s) => ({
      project: { ...next, manualHistory: historyAfterUndo(project.manualHistory, next) },
      dirty: true,
      saved: false,
      ...(masks ? { lvOptions: { ...s.lvOptions, mask: direction === 'zurueck' ? masks.before : masks.after } } : {}),
    }));
    return { ok: true, keys: [], text };
  }

  return {
    lvOptions: STANDARD_LV_OPTIONS,
    clipboard: null,

    setLvOptions: (patch) =>
      set((s) => ({
        lvOptions: {
          ...s.lvOptions,
          ...patch,
          ...(patch.mask ? { mask: normalizeOzMask(patch.mask) } : {}),
        },
        ...(s.project ? { dirty: true, saved: false } : {}),
      })),

    deletePositions: (keys, reason) => {
      const a = lv();
      if (!a) return withoutProject;
      return apply('Löschen', deletePositions(a, keys, now(), reason));
    },

    restorePositions: (keys) => {
      const a = lv();
      if (!a) return withoutProject;
      return apply('Wiederherstellen', restorePositions(a, keys));
    },

    removeGonePositions: () => {
      const a = lv();
      if (!a) return withoutProject;
      return apply('Entfallene entfernen', removeGonePositions(a));
    },

    gonePositionCount: () => {
      const a = lv();
      return a ? gonePositionCount(a) : 0;
    },

    undoLv: () => verlaufen('zurueck'),
    redoLv: () => verlaufen('vor'),
    canUndoLv: () => (get().project?.history.undo.length ?? 0) > 0,
    canRedoLv: () => (get().project?.history.redo.length ?? 0) > 0,

    movePositions: (keys, target) => {
      const a = lv();
      if (!a) return withoutProject;
      return apply('Verschieben', movePositions(a, keys, target, opt()));
    },

    moveTitle: (titleKey, index, parent) => {
      const a = lv();
      if (!a) return withoutProject;
      return apply('Titel verschieben', moveTitle(a, titleKey, index, opt(), parent));
    },

    renameTitle: (titleKey, name) => {
      const a = lv();
      if (!a) return withoutProject;
      return apply('Titel umbenennen', renameTitle(a, titleKey, name));
    },

    deleteTitle: (titleKey) => {
      const a = lv();
      if (!a) return withoutProject;
      return apply('Titel löschen', deleteTitle(a, titleKey));
    },

    insertPosition: (target, fields = {}) => {
      const a = lv();
      if (!a) return withoutProject;
      return apply(
        'Position einfügen',
        insertPosition(a, target, { shortText: '', unit: 'psch', ...fields }, opt()),
      );
    },

    insertTitle: (index, name, parent = null) => {
      const a = lv();
      if (!a) return withoutProject;
      const r = insertTitle(a, index, name, opt(), parent);
      const out = apply('Titel einfügen', r);
      return out.ok && 'titleKey' in r && r.titleKey ? { ...out, keys: [r.titleKey] } : out;
    },

    planOutline: (request) => {
      const a = lv();
      if (!a) return { ok: false, grund: 'Kein Projekt geöffnet.' };
      return planOutlineInsert(a, request, opt());
    },

    insertOutline: (request) => {
      const a = lv();
      if (!a) return withoutProject;
      const plan = planOutlineInsert(a, request, opt());
      if (!plan.ok) return plan;
      const before = get().lvOptions.mask;
      const out = apply('Titel einfügen', { ok: true, lv: plan.lv, text: plan.text, keys: plan.moved });
      if (!out.ok) return out;
      if (plan.mask) {
        set((s) => ({ lvOptions: { ...s.lvOptions, mask: normalizeOzMask(plan.mask) } }));
        const step = get().project?.history.undo.at(-1);
        if (step) maskSteps.set(step, { before, after: get().lvOptions.mask });
      }
      return { ...out, keys: [plan.titleKey] };
    },

    insertHinweistext: (target, text) => {
      const a = lv();
      if (!a) return withoutProject;
      return apply('Hinweistext einfügen', insertHintText(a, target, text, opt()));
    },

    insertAusfuehrungsbeschreibung: (target, texts) => {
      const a = lv();
      if (!a) return withoutProject;
      return apply(
        'Ausführungsbeschreibung einfügen',
        insertExecutionDescription(a, target, texts, opt()),
      );
    },

    insertDoc: (target, text) => {
      const a = lv();
      if (!a) return withoutProject;
      return apply('Dokument einfügen', insertDocument(a, target, text, opt()));
    },

    duplicatePositions: (keys) => {
      const a = lv();
      if (!a) return withoutProject;
      return apply('Duplizieren', duplicatePositions(a, keys, opt(), now()));
    },

    copyPositions: (keys) => {
      const z = filing(keys, 'kopieren');
      const project = get().project;
      if (z && project) {
        set({
          project: {
            ...project,
            log: appendLog(project.log, 'copy', `${z.anzahl} Position(en) kopiert`, now()),
          },
        });
      }
      return z;
    },

    cutPositions: (keys) => {
      const z = filing(keys, 'ausschneiden');
      if (!z) return null;
      const a = lv();
      if (!a) return null;
      const r = apply('Ausschneiden', deletePositions(a, keys, now(), 'ausgeschnitten'));
      return r.ok ? z : null;
    },

    pastePositions: (target, text) => {
      const a = lv();
      const project = get().project;
      if (!a || !project) return withoutProject;
      const source = text ?? get().clipboard?.json;
      if (!source) return { ok: false, grund: 'Die Zwischenablage ist leer.' };
      const read = readClipboard(source);
      if (!read.ok) return read;
      const r = apply(
        'Einfügen',
        insert(a, read, target, { ...opt(), quelle: project.name, at: now() }),
      );
      return r.ok && read.meldungen.length > 0 ? { ...r, meldungen: read.meldungen } : r;
    },

    renumberLv: (options = {}) => {
      const a = lv();
      if (!a) return withoutProject;
      const { step, ...rest } = options;
      const base = opt();
      return apply(
        'Neu nummerieren',
        renumber(a, { ...base, ...rest, ...(step ? { mask: { ...base.mask, step } } : {}) }),
      );
    },

    setPositionKind: (keys, kind, options) => {
      const a = lv();
      if (!a) return withoutProject;
      return apply('Positionsart', setPositionKind(a, keys, kind, options));
    },

    setAusfuehrungWie: (keys, executionDescriptionKey) => {
      const a = lv();
      if (!a) return withoutProject;
      return apply('Ausführung wie', setExecutionLike(a, keys, executionDescriptionKey));
    },

    setAddOnTo: (keys, baseKey) => {
      const a = lv();
      if (!a) return withoutProject;
      return apply('Zulage zu', setAddOnTarget(a, keys, baseKey));
    },

    setSumsRule: (patch) => {
      const rule = sumRuleFrom({ ...get().lvOptions.sumRule, ...patch });
      const project = get().project;
      const yes = (b: boolean) => (b ? 'in der Summe' : 'nicht in der Summe');
      set((s) => ({
        lvOptions: { ...s.lvOptions, sumRule: rule },
        ...(project
          ? {
              project: {
                ...project,
                log: appendLog(
                  project.log,
                  'edit',
                  `Summenregel: Bedarf mit GP ${yes(rule.bedarfMitGp)}, Zulagen ${yes(rule.zulage)}`,
                  now(),
                ),
              },
              dirty: true,
              saved: false,
            }
          : {}),
      }));
    },

    setOzFixed: (keys, fixed) => {
      const a = lv();
      if (!a) return withoutProject;
      return apply(fixed ? 'OZ festlegen' : 'OZ freigeben', setOzFixed(a, keys, fixed));
    },

    resolveConflict: (key, field, choice) => {
      const project = get().project;
      if (!project) return withoutProject;
      const position = project.positions.find((p) => p.key === key);
      if (!position?.conflicts[field]) {
        return { ok: false, grund: 'An dieser Stelle gibt es keinen Konflikt.' };
      }
      const label = field === 'quantity' ? 'Menge' : field === 'longText' ? 'Langtext' : 'Kurztext';
      const positions = project.positions.map((p) =>
        p.key === key
          ? choice === 'source'
            ? takeSourceValue(p, field)
            : keepManualValue(p, field)
          : p,
      );
      return apply(
        `Konflikt ${position.oz}`,
        {
          ok: true,
          lv: { titles: project.titles, positions },
          text:
            choice === 'source'
              ? `${position.oz} ${label}: Konflikt entschieden, Quellwert übernommen`
              : `${position.oz} ${label}: Konflikt entschieden, manueller Wert bleibt`,
          keys: [key],
        },
        choice === 'source'
          ? {
              manualHistory: markHistoryReplaced(
                project.manualHistory,
                key,
                field,
                'durch Quellwert ersetzt',
              ),
            }
          : {},
      );
    },

    sourceValuesRemember: (file) => {
      const project = get().project;
      if (!project) return;
      const q = get().sourceValues;
      // A second source change before the next generation keeps the first snapshot: that is what the planner last saw.
      set({ sourceValues: { ...q, file: file, before: q.before ?? sourceValueSnapshot(project.positions) } });
    },

    confirmSourceValues: (selection) => {
      const project = get().project;
      if (!project) return withoutProject;
      const q = get().sourceValues;
      const r = confirmSourceValues(q.open, selection);
      if (r.confirmed.length === 0) return { ok: false, grund: 'Nichts zu bestätigen.' };
      set({
        sourceValues: { ...q, open: r.offen },
        project: {
          ...project,
          log: appendLog(project.log, 'edit', r.text, now(), {
            sections: [{ title: `Neue Quellwerte aus ${q.file || 'der Quelle'}`, rows: r.rows }],
          }),
        },
        dirty: true,
        saved: false,
      });
      return { ok: true, keys: [...new Set(r.confirmed.map((a) => a.key))], text: r.text };
    },
  };
}

/** The project's sum rule (0047), defaults filled in. */
export function sumsRuleNow(s: Pick<StoreState, 'lvOptions'>): SumRule {
  return sumRuleFrom(s.lvOptions.sumRule);
}

/**
 * The footer of the open LV (0047): net total under the project's rule, and
 * each kind's share — „davon …" and „nicht in der Summe: …". With `title`,
 * the title's subtotal.
 */
export function lvSums(
  s: Pick<StoreState, 'lvOptions' | 'project'>,
  title?: string,
): SumBreakdown {
  const positions = s.project?.positions ?? [];
  return sumBreakdown(
    title === undefined ? positions : positions.filter((p) => p.title === title),
    sumsRuleNow(s),
  );
}

/** Rows with a value still to acknowledge, per key: for the light-green rows and the comparison. */
export function openSourceValues(s: Pick<StoreState, 'sourceValues'>): SourceValueChange[] {
  return s.sourceValues.open;
}
