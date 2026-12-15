/**
 * Die LV-Tabelle zum Bedienen: Cursor, Editor, Markieren, Tastatur,
 * Zwischenablage, Ziehen, Springen — einmal, für jedes Layout. Was eine Zeile ist und was eine
 * Eingabe darf, steht rein in `@lv-studio/app-state` (`lv-tabelle.ts`); hier steht, wie man sie
 * bedient. Ein Layout zeichnet nur noch das Raster:
 *
 * ```ts
 * const tabelle = lvTabelle({ ansicht: useUi, setze: (p) => useUi.getState().set(p), spalten, texte, hinweis });
 * function MeinRaster() {
 *   const { zeilen, spalten, cursor } = useLvTabelle(tabelle);
 *   // zeilen: Titel-, Positions- und Summenzeilen mit ebene, typ, oz, kurztext, menge, einheit, ep, gp …
 * }
 * window.addEventListener('keydown', (e) => tabelle.tasteStrg(e) || tabelle.tasteZelle(e));
 * ```
 *
 * Wo die Ansicht (Cursor, offene Zeilen, Filter) liegt, sagt das Layout: Stapel und Reiter in ihrem
 * eigenen `useUi`, ein neues Layout in `lvTabellenAnsicht()`. Was gezeigt wird, entscheidet das
 * Layout nicht — beide Layouts suchen (Strg+F) und filtern (Gewerk, von Hand, aktualisiert,
 * Konflikt).
 */
import {
  needsRelease,
  cursorRows,
  directEditable,
  type EditField,
  editorJustification,
  editorValue,
  type LvResult,
  type LvFilterKind,
  type LvColumn,
  type LvRow,
  checkInput,
  visibleColumns,
  type ColumnsData,
  type PartKind,
  tablesRows,
  partsUnderPosition,
  matchesSearch,
  type RowOpen,
  type RowsFilter,
  lvChangesNow,
  standBlockOf,
  useStack,
  useStore,
} from '@lv-studio/app-state';
import type { ChangesSinceStand, StandChange } from '@lv-studio/lv-vergleich';
import type { OutlineDrop, PositionKindOptions, Target } from '@lv-studio/core';
import { kindOf, fmt, longTextOf, type OverridableField, parseDe, type Position, type PositionKind } from '@lv-studio/lv-model';
import { useSyncExternalStore } from 'react';
import { LV_KEYS } from './lv-keys.js';

const st = () => useStore.getState();

/* ---------- Ansicht ---------- */

export interface LvEditor {
  key: string;
  field: EditField;
  value: string;
  /** Warum ein berechneter Wert überschrieben wird (bei einer berechneten Menge Pflicht). */
  reason: string;
  /** Unter dem Editor, wenn das Schreiben abgelehnt wurde. */
  problem?: string;
}

/** Was eine LV-Tabelle an Ansicht braucht. Nichts davon wird mit dem Projekt gespeichert. */
export interface LvTableView {
  /** Zellcursor über den Positionszeilen. */
  cur: { r: number; c: number };
  editing: LvEditor | null;
  /** Eine berechnete Menge soll überschrieben werden: die Zeile sagt erst, was sie ist. */
  unlockAsk: { key: string } | null;
  open: Record<string, RowOpen>;
  /** Markierte Positionen (Umschalt-/Strg-Klick). */
  sel: string[];
  /** Zugeklappte Titel. */
  closed: Record<string, boolean>;
  colOn: Record<string, boolean>;
  narrow: boolean;
  allLong: boolean;
  /** Die Position im Positionsfenster. */
  focus: string | null;
  /** Strg+F: `null` = keine Suchzeile. */
  search: string | null;
  /** Ein Titel (Gewerk) oder alle. */
  gewerk: string | null;
  filter: LvFilterKind;
}

export type ViewPatch = Partial<LvTableView> | ((a: LvTableView) => Partial<LvTableView>);

export interface ViewSource {
  getState(): LvTableView;
  subscribe(listener: () => void): () => void;
}

export const LV_VIEW_START: LvTableView = {
  cur: { r: 0, c: 1 },
  editing: null,
  unlockAsk: null,
  open: {},
  sel: [],
  closed: {},
  colOn: {},
  narrow: false,
  allLong: false,
  focus: null,
  search: null,
  gewerk: null,
  filter: 'alle',
};

/** Eine eigene Ansicht für ein Layout, das keinen eigenen Zustand hat (ein neues Layout). */
export function lvTableView(start: Partial<LvTableView> = {}): ViewSource & { set: (p: ViewPatch) => void } {
  let state: LvTableView = { ...LV_VIEW_START, ...start };
  const listener = new Set<() => void>();
  return {
    getState: () => state,
    subscribe: (h) => {
      listener.add(h);
      return () => listener.delete(h);
    },
    set: (p) => {
      state = { ...state, ...(typeof p === 'function' ? p(state) : p) };
      for (const h of listener) h();
    },
  };
}

/* ---------- Anbindung ---------- */

/** Die Wörter, die die Befehle sagen — in der Stimme des Layouts. */
export interface LvTableTexts {
  noCount: string;
  justificationMissing: string;
  /** Grund, wenn eine fehlende Menge eingetragen wird. */
  quantityReason: string;
  /** Grund, wenn ein EP ohne eigenen Grund gesetzt wird. */
  priceReason: string;
  /** Grund im Protokoll, wenn ein Text in der Tabelle bearbeitet wird. */
  textReason: string;
  /** Name eines Titels, den „+“ in einem LV ohne Titel anlegt. */
  newTitle: string;
  copied: (count: number, cut: boolean) => string;
}

export interface LvTableBinding {
  /** Wo die Ansicht liegt (das `useUi` des Layouts oder `lvTabellenAnsicht()`). */
  view: ViewSource;
  set: (patch: ViewPatch) => void;
  /** Alle Spalten in der Reihenfolge und Breite des Layouts. */
  columns: readonly LvColumn[];
  /** Spalten, die nie ausgeblendet werden. Ohne Angabe: nur die OZ. */
  fixed?: readonly string[];
  /** No long-text column in this layout's grid: „Langtexte auf“ shows them as a row under each position. */
  longTextRow?: boolean;
  /**
   * „Grund / Quelle“ may stay empty for every hand value, a calculated quantity too (in the
   * frame's grid). Without it the editor asks for a reason before it overwrites a
   * calculated quantity (Stapel, Reiter).
   */
  reasonOptional?: boolean;
  /**
   * The rows as the Gliederung (the frame's grid): titles with their depth, a Titel that
   * holds only Untertitel, a title without positions, a closed title hiding all below it
   * (`RowsShape.outline`). Without it the rows are one level.
   */
  outline?: boolean;
  texts: LvTableTexts;
  /** Die kurze Meldung des Layouts; mit `rueckgaengig` bietet sie „Rückgängig“ an. */
  hint: (text: string, undo?: boolean) => void;
  /** Wie das Layout ein Feld schreibt (Protokoll, Rückgängig). Ohne Angabe: der Freigabeweg des Motors. */
  writeField?: (key: string, field: OverridableField, value: string | number, reason: string) => void;
  /** Wie das Layout einen EP schreibt. Ohne Angabe: die Preisschicht des Motors. */
  writePrice?: (key: string, value: number | null, reason: string) => void | Promise<void>;
  /** Die Seite der Tabelle zeigen (Reiter, Schritt), wenn ein Sprung zu einer Position führt. */
  showTable?: (p: Position, a: LvTableView) => object | undefined;
}

function writeFieldInMotor(key: string, field: OverridableField, value: string | number, reason: string): void {
  st().requestUnlock({ positionKey: key, field: field });
  st().applyManualValue(value, reason);
}

function writePriceInMotor(hint: LvTableBinding['hint']) {
  return (key: string, value: number | null, reason: string): void => {
    const p = st().project?.positions.find((x) => x.key === key);
    if (!p) return;
    const r = value == null ? st().resetManualPrice(key) : st().setManualPrice(key, value, reason);
    if (!r.ok) hint(r.grund);
  };
}

/** Hat das offene Gewerk einen AVA-Austausch? Dann zeigt die Tabelle den Abgleichsstand. */
export function avaExchangePresent(): boolean {
  try {
    return !!useStack.getState().stack && st().avaProcesses().length > 0;
  } catch {
    return false;
  }
}

export function columnData(): ColumnsData {
  return { kg: st().moduleResults.kostengruppen.length > 0, sync: avaExchangePresent(), stand: standChangesNow() !== null };
}

let standCache: { project: unknown; workflow: unknown; changes: ChangesSinceStand | null } | null = null;

/**
 * What changed in the main LV against its last Stand (NE9, `lvChangesNow`), once per LV and graph;
 * null without a Stand. The grid's column „Seit Stand“ reads it per position (`standChangeFor`).
 */
export function standChangesNow(): ChangesSinceStand | null {
  const s = st();
  if (!standCache || standCache.project !== s.project || standCache.workflow !== s.workflow) {
    let changes: ChangesSinceStand | null = null;
    try {
      changes = s.project?.lvStands?.length ? lvChangesNow(s, standBlockOf(s.workflow)) : null;
    } catch {
      /* kein Stand, keine Wörter */
    }
    standCache = { project: s.project, workflow: s.workflow, changes };
  }
  return standCache.changes;
}

/** How a position of the main LV stands against the last Stand: new or changed; nothing when equal. */
export function standChangeFor(key: string): StandChange | undefined {
  return standChangesNow()?.byKey.get(key);
}

type ComparisonRow = NonNullable<ReturnType<ReturnType<typeof useStore.getState>['avaSynchronstatus']>>['zeilen'][number];
let comparisonCache: { project: unknown; stack: unknown; map: Map<string, ComparisonRow> } | null = null;

/** Der Abgleichsstand einer Position mit der AVA, einmal je LV und Austauschprotokoll gerechnet. */
export function comparisonFor(key: string): ComparisonRow | undefined {
  const s = st();
  const stack = useStack.getState().stack;
  if (!comparisonCache || comparisonCache.project !== s.project || comparisonCache.stack !== stack) {
    let map = new Map<string, ComparisonRow>();
    try {
      const status = avaExchangePresent() ? s.avaSynchronstatus() : null;
      if (status) map = new Map(status.zeilen.map((z) => [z.positionKey, z]));
    } catch {
      /* kein Protokoll, keine Wörter */
    }
    comparisonCache = { project: s.project, stack, map };
  }
  return comparisonCache.map.get(key);
}

/* ---------- Befehle ---------- */

export type MarkKind = 'single' | 'range' | 'toggle';

export interface LvTable {
  readonly binding: LvTableBinding;
  view(): LvTableView;
  filter(): RowsFilter;
  /** Die Positionszeilen unter dem Cursor, in Reihenfolge. */
  rows(): Position[];
  /** Die sichtbaren Spalten. */
  cols(): LvColumn[];
  startEdit(p: Position, field: EditField): void;
  cancelEdit(): void;
  commitEdit(): Promise<boolean>;
  closeFokus(): Promise<void>;
  moveCell(dr: number, dc: number): void;
  commitAndMove(dc: number): Promise<void>;
  enterCell(): void;
  toggleOpen(key: string, what: keyof RowOpen): void;
  /** Die markierten Zeilen, oder die Cursorzeile, wenn nichts markiert ist. */
  marked(): string[];
  mark(key: string, kind: MarkKind): void;
  /** Strg+A: der Titel der Cursorzeile; noch einmal: das ganze LV. */
  markAll(): void;
  targetBelow(key?: string): Target | null;
  report(r: LvResult, undo?: boolean): boolean;
  remove(): void;
  newPositionHere(): void;
  editNew(key: string | undefined): void;
  copy(cut?: boolean): Promise<void>;
  paste(text?: string, html?: string): Promise<void>;
  duplicate(): void;
  setKind(kind: PositionKind, options?: string | PositionKindOptions): void;
  /** Move (or with `copy` first duplicate) positions to a drop of the outline (`moveInOutline`). */
  move(keys: string[], drop: OutlineDrop, copy: boolean): void;
  /** Gezogene Zeilen vor einer Zeile ablegen; mit Alt kopiert. */
  putFrom(keys: string[], before: string, copy: boolean): void;
  /** Von einer Liste (Prüfen, Punkte) zur Zeile springen, aufgeklappt. */
  jumpTo(key: string): void;
  /** Several long texts at once (Zettel, „in allen ändern"): each through the layout's write path, with the reason. */
  writeLongTexts(changes: readonly { key: string; value: string }[], reason: string): number;
  openSearch(): void;
  /** Strg/Cmd mit Buchstabe auf der Tabelle; `true`, wenn die Taste genommen wurde. */
  keyCtrl(e: KeyboardEvent): boolean;
  /** Pfeile, Tab, Enter, Entf, + auf der Tabelle; `true`, wenn die Taste genommen wurde. */
  keyCell(e: KeyboardEvent): boolean;
  /** Strg+V auf der Tabelle. */
  insertFrom(e: ClipboardEvent): boolean;
  /** Die Teile, die unter dieser Zeile aufgehen. */
  parts(p: Position, ai?: number): PartKind[];
}

const MARKER = /<!--lvstudio:([A-Za-z0-9+/=]+)-->/;

function toBase64(text: string): string {
  return btoa(unescape(encodeURIComponent(text)));
}

function fromBase64(b: string): string {
  return decodeURIComponent(escape(atob(b)));
}

async function inClipboard(tsv: string, json: string): Promise<void> {
  try {
    const sys = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
    if (!sys) return;
    if (typeof ClipboardItem !== 'undefined' && sys.write) {
      await sys.write([
        new ClipboardItem({
          'text/plain': new Blob([tsv], { type: 'text/plain' }),
          // Das eigene Format reitet im HTML-Teil mit: Excel liest text/plain, unser Einfügen findet es wieder.
          'text/html': new Blob([`<!--lvstudio:${toBase64(json)}-->`], { type: 'text/html' }),
        }),
      ]);
    } else {
      await sys.writeText?.(tsv);
    }
  } catch {
    /* Zwischenablage gesperrt: der Store hält seine eigene Kopie für das Einfügen in LV-Studio */
  }
}

function inField(e: Event): boolean {
  const target = e.target as HTMLElement | null;
  const tag = (target?.tagName ?? '').toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable === true;
}

/** Die Befehle einer LV-Tabelle über der Ansicht eines Layouts. */
export function lvTable(binding: LvTableBinding): LvTable {
  const a = () => binding.view.getState();
  const set = binding.set;
  const T = binding.texts;
  const writeField = binding.writeField ?? writeFieldInMotor;
  const writePrice = binding.writePrice ?? writePriceInMotor(binding.hint);

  const t: LvTable = {
    binding,
    view: a,
    filter() {
      const x = a();
      return { trade: x.gewerk ?? null, filter: x.filter ?? 'alle', search: x.search ?? null };
    },
    rows() {
      return cursorRows(st(), a().closed, t.filter(), { outline: binding.outline === true });
    },
    cols() {
      return visibleColumns(binding.columns, a().colOn, a().narrow, columnData(), binding.fixed);
    },

    startEdit(p, field) {
      if (needsRelease(p, field) && a().unlockAsk?.key !== p.key) {
        set({ unlockAsk: { key: p.key }, editing: null });
        return;
      }
      set((x) => ({
        unlockAsk: null,
        editing: { key: p.key, field: field, value: editorValue(p, field, fmt, st().project?.positions), reason: editorJustification(p, field) },
        open: field === 'longText' ? { ...x.open, [p.key]: { ...x.open[p.key], long: true } } : x.open,
      }));
    },
    cancelEdit() {
      set({ editing: null, unlockAsk: null });
    },
    async commitEdit() {
      const ed = a().editing;
      if (!ed) return true;
      const p = st().project?.positions.find((x) => x.key === ed.key);
      if (!p) {
        t.cancelEdit();
        return true;
      }
      const e = checkInput(
        p,
        ed.field,
        ed.value,
        ed.reason,
        parseDe,
        {
          quantityReason: T.quantityReason,
          priceReason: T.priceReason,
          ...(binding.reasonOptional ? { reasonOptional: true } : {}),
        },
        st().project?.positions,
      );
      if (!e.ok) {
        set({ editing: { ...ed, problem: e.problem === 'keineZahl' ? T.noCount : T.justificationMissing } });
        if (e.problem === 'begruendungFehlt') {
          setTimeout(() => (document.querySelector('[data-reason]') as HTMLInputElement | null)?.focus(), 0);
        }
        return false;
      }
      set({ editing: null });
      if (!e.change) return true;
      if (e.field === 'unitPrice') await writePrice(p.key, e.value, e.reason);
      else if (e.field === 'quantity') writeField(p.key, 'quantity', e.value, e.reason);
      else writeField(p.key, e.field, e.value, T.textReason);
      return true;
    },
    async closeFokus() {
      // Was getippt wurde, verschwindet nicht mit dem Fenster; nur Esc wirft es weg.
      if (a().editing && !(await t.commitEdit())) return;
      set({ focus: null });
    },
    moveCell(dr, dc) {
      const n = t.rows().length;
      const c = t.cols().length;
      const cur = a().cur;
      set({
        cur: { r: Math.max(0, Math.min(n - 1, cur.r + dr)), c: Math.max(0, Math.min(c - 1, cur.c + dc)) },
        unlockAsk: null,
      });
    },
    async commitAndMove(dc) {
      if (!(await t.commitEdit())) return;
      t.moveCell(0, dc);
      const p = t.rows()[a().cur.r];
      const col = t.cols()[a().cur.c];
      if (p && col && directEditable(p, col.edit)) t.startEdit(p, col.edit);
    },
    enterCell() {
      const p = t.rows()[a().cur.r];
      const col = t.cols()[a().cur.c];
      if (!p || !col) return;
      if (col.k === 'src' && !p.manual) return t.toggleOpen(p.key, 'bd');
      if (col.k === 'status' || col.k === 'sync') return t.toggleOpen(p.key, 'st');
      if (col.k === 'oz' && a().narrow) return t.toggleOpen(p.key, 'long');
      if (col.edit) t.startEdit(p, col.edit);
    },
    toggleOpen(key, what) {
      set((x) => ({ open: { ...x.open, [key]: { ...x.open[key], [what]: !x.open[key]?.[what] } } }));
    },

    marked() {
      const rows = t.rows();
      const sel = a().sel.filter((k) => rows.some((p) => p.key === k));
      if (sel.length > 0) return sel;
      const cur = rows[a().cur.r];
      return cur ? [cur.key] : [];
    },
    mark(key, kind) {
      const rows = t.rows();
      const r = rows.findIndex((p) => p.key === key);
      if (r < 0) return;
      if (kind === 'single') return set({ sel: [key] });
      if (kind === 'toggle') {
        return set((x) => ({ sel: x.sel.includes(key) ? x.sel.filter((k) => k !== key) : [...x.sel, key] }));
      }
      const anchor = rows.findIndex((p) => p.key === (a().sel[0] ?? rows[a().cur.r]?.key));
      const [from, until] = anchor < 0 ? [r, r] : [Math.min(anchor, r), Math.max(anchor, r)];
      set({ sel: rows.slice(from, until + 1).map((p) => p.key) });
    },
    markAll() {
      const rows = t.rows();
      const cur = rows[a().cur.r];
      if (!cur) return;
      const title = rows.filter((p) => p.title === cur.title).map((p) => p.key);
      const sel = a().sel;
      const wholeTitle = title.length > 0 && sel.length === title.length && title.every((k) => sel.includes(k));
      set({ sel: wholeTitle ? rows.map((p) => p.key) : title });
    },
    targetBelow(key) {
      const p = key ? st().project?.positions.find((x) => x.key === key) : t.rows()[a().cur.r];
      if (p) return { title: p.title, after: p.key };
      const title = st().project?.titles[0]?.key;
      return title ? { title: title } : null;
    },
    report(r, undo = false) {
      if (r.ok) {
        if (r.text) binding.hint(r.text, undo);
        for (const m of r.meldungen ?? []) binding.hint(m);
        return true;
      }
      binding.hint(r.grund);
      return false;
    },
    remove() {
      const keys = t.marked();
      if (keys.length === 0) return;
      if (!t.report(st().deletePositions(keys), true)) return;
      const n = t.rows().length;
      set((x) => ({ sel: [], cur: { ...x.cur, r: Math.max(0, Math.min(x.cur.r, n - 1)) } }));
    },
    newPositionHere() {
      const p = t.rows()[a().cur.r];
      let title = p?.title ?? st().project?.titles[0]?.key;
      if (!title) {
        // Ein LV ohne Titel bekommt einen; die Position kommt hinein.
        if (!st().project || !t.report(st().insertTitle(0, T.newTitle))) return;
        title = st().project?.titles[0]?.key;
        if (!title) return;
      }
      const r = st().insertPosition(p ? { title: title, after: p.key } : { title: title });
      if (t.report(r, true) && r.ok) t.editNew(r.keys[0]);
    },
    editNew(key) {
      if (!key) return;
      const rows = t.rows();
      const r = rows.findIndex((x) => x.key === key);
      const c = Math.max(0, t.cols().findIndex((x) => x.k === 'short'));
      set({ cur: { r: Math.max(0, r), c }, sel: [] });
      const fresh = rows[r];
      if (fresh) t.startEdit(fresh, 'shortText');
    },
    async copy(cut = false) {
      const keys = t.marked();
      if (keys.length === 0) return;
      const z = cut ? st().cutPositions(keys) : st().copyPositions(keys);
      if (!z) return;
      await inClipboard(z.tsv, z.json);
      binding.hint(T.copied(z.anzahl, cut), cut);
      set({ sel: [] });
    },
    async paste(text, html) {
      const target = t.targetBelow();
      if (!target) return;
      const own = st().clipboard;
      const m = html ? MARKER.exec(html) : null;
      let plainText = text;
      if (!m && plainText === undefined && !own && typeof navigator !== 'undefined') {
        plainText = await navigator.clipboard?.readText?.().catch(() => undefined);
      }
      let r: LvResult;
      if (m) r = st().pastePositions(target, fromBase64(m[1] ?? ''));
      else if (plainText && !(own && plainText.trim() === own.tsv.trim())) r = st().pastePositions(target, plainText);
      else r = st().pastePositions(target);
      t.report(r, true);
    },
    duplicate() {
      const keys = t.marked();
      if (keys.length) t.report(st().duplicatePositions(keys), true);
    },
    setKind(kind, options) {
      t.report(st().setPositionKind(t.marked(), kind, options));
    },
    move(keys, drop, copy) {
      // Through the outline's one plan (GL.4): refused with its reason, written as one undo step.
      if (copy) {
        const d = st().duplicatePositions(keys);
        if (!t.report(d)) return;
        t.report(st().moveInOutline({ kind: 'positionen', keys: d.ok ? d.keys : [] }, drop), true);
        return;
      }
      t.report(st().moveInOutline({ kind: 'positionen', keys }, drop), true);
    },
    putFrom(keys, before, copy) {
      const target = st().project?.positions.find((p) => p.key === before);
      if (!target || keys.includes(before)) return;
      t.move(keys, { kind: 'before', position: before }, copy);
      set({ sel: [] });
    },
    jumpTo(key) {
      const p = st().project?.positions.find((x) => x.key === key);
      if (!p) return;
      set((x) => {
        const page = (binding.showTable?.(p, x) ?? {}) as Partial<LvTableView>;
        return {
          // Ein Filter, der die Zeile verbirgt, geht weg: der Sprung soll ankommen.
          filter: 'alle',
          search: x.search && !matchesSearch(p, x.search) ? null : x.search,
          gewerk: x.gewerk && x.gewerk !== p.title ? null : x.gewerk,
          ...page,
          closed: { ...x.closed, [p.title]: false },
          open: { ...x.open, [key]: { ...x.open[key], st: true, bd: true } },
        };
      });
      const r = t.rows().findIndex((x) => x.key === key);
      if (r >= 0) set((x) => ({ cur: { r, c: x.cur.c } }));
      setTimeout(() => {
        document.querySelector(`tr.pos[data-key="${key.replace(/"/g, '\\"')}"]`)?.scrollIntoView?.({ block: 'center' });
      }, 30);
    },
    writeLongTexts(changes, reason) {
      let n = 0;
      for (const { key, value } of changes) {
        const p = st().project?.positions.find((x) => x.key === key && !x.flags.isRemoved);
        if (!p || longTextOf(p) === value) continue;
        writeField(key, 'longText', value, reason);
        n++;
      }
      return n;
    },
    openSearch() {
      set((x) => ({ search: x.search ?? '' }));
      setTimeout(() => (document.querySelector('[data-search]') as HTMLInputElement | null)?.focus(), 0);
    },

    keyCtrl(e) {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || inField(e)) return false;
      // The keys are the grid's one table (`LV_KEYS`): a layout shows the same beside its commands.
      if (LV_KEYS.search.matches(e)) {
        e.preventDefault();
        t.openSearch();
        return true;
      }
      if (LV_KEYS.markAll.matches(e)) {
        e.preventDefault();
        t.markAll();
        return true;
      }
      if (LV_KEYS.copy.matches(e) || LV_KEYS.cut.matches(e)) {
        // Markierter Text auf der Seite wird wie gewohnt kopiert.
        if (typeof window !== 'undefined' && window.getSelection?.()?.toString()) return false;
        e.preventDefault();
        void t.copy(LV_KEYS.cut.matches(e));
        return true;
      }
      if (LV_KEYS.duplicate.matches(e)) {
        e.preventDefault();
        t.duplicate();
        return true;
      }
      return false;
    },
    keyCell(e) {
      if (e.ctrlKey || e.metaKey || e.altKey || inField(e)) return false;
      const zug: Record<string, [number, number]> = { ArrowDown: [1, 0], ArrowUp: [-1, 0], ArrowRight: [0, 1], ArrowLeft: [0, -1] };
      const z = zug[e.key];
      if (z) {
        e.preventDefault();
        t.moveCell(z[0], z[1]);
        return true;
      }
      if (e.key === 'Tab') {
        e.preventDefault();
        t.moveCell(0, e.shiftKey ? -1 : 1);
        return true;
      }
      if (LV_KEYS.edit.matches(e)) {
        e.preventDefault();
        t.enterCell();
        return true;
      }
      if (LV_KEYS.remove.matches(e)) {
        e.preventDefault();
        t.remove();
        return true;
      }
      if (LV_KEYS.newPosition.matches(e)) {
        e.preventDefault();
        t.newPositionHere();
        return true;
      }
      return false;
    },
    insertFrom(e) {
      if (inField(e) || !st().project) return false;
      const d = e.clipboardData;
      const json = d?.getData('web application/json') || undefined;
      const html = d?.getData('text/html') || (json ? `<!--lvstudio:${toBase64(json)}-->` : undefined);
      const text = d?.getData('text/plain') || undefined;
      e.preventDefault();
      void t.paste(text ?? '', html);
      return true;
    },
    parts(p, ai = 0) {
      const x = a();
      return partsUnderPosition(p, {
        open: x.open[p.key],
        edited: x.editing?.key === p.key ? x.editing.field : null,
        narrow: x.narrow,
        allLong: x.allLong && !isExecutionDescription(p),
        longTextRow: binding.longTextRow === true,
        fokus: x.focus === p.key,
        comparison: comparisonFor(p.key) !== undefined,
        ai: ai,
      });
    },
  };
  return t;
}

/**
 * An Ausführungsbeschreibung is a position of its own whose text many positions point to; „alle
 * Langtexte auf" opens the positions' texts, not it. Opened one by one it still opens.
 */
export function isExecutionDescription(p: Position): boolean {
  return kindOf(p) === 'ausfuehrungsbeschreibung';
}

/** Is the long text of `p` shown open: opened one by one, or all at once (but not an Ausführungsbeschreibung). */
export function longTextOpen(p: Position, a: { allLong: boolean; open: Record<string, { long?: boolean } | undefined> }): boolean {
  return a.open[p.key]?.long === true || (a.allLong && !isExecutionDescription(p));
}

/* ---------- Hook ---------- */

export interface LvTableImage {
  /** Titel-, Positions- und Summenzeilen in Reihenfolge (`typ`, `ebene`, `oz`, `kurztext`, `menge` …). */
  rows: LvRow[];
  columns: LvColumn[];
  view: LvTableView;
  commands: LvTable;
}

/**
 * Alles, was ein Raster zum Zeichnen braucht, und es zeichnet neu, wenn sich Motor oder Ansicht
 * ändern. Die Befehle (`befehle`) sind dieselben, die die Tastatur benutzt.
 */
export function useLvTable(table: LvTable): LvTableImage {
  const s = useStore();
  useStack((x) => x.stack);
  const view = useSyncExternalStore(table.binding.view.subscribe, table.binding.view.getState);
  const filter: RowsFilter = { trade: view.gewerk ?? null, filter: view.filter ?? 'alle', search: view.search ?? null };
  return {
    rows: tablesRows(s, view.closed, filter, { outline: table.binding.outline === true }),
    columns: table.cols(),
    view,
    commands: table,
  };
}
