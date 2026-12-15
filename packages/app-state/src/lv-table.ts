/**
 * Die LV-Tabelle als Modell: Zeilen, Titel mit Summen, Spalten,
 * Suche und Filter, Status, Bearbeitungsregeln und die Teile unter einer Position — einmal, für
 * jedes Layout. Ein Layout zeichnet nur das Raster; was eine Zeile ist, was gezeigt wird und
 * was eine Eingabe darf, steht hier.
 *
 * Ein Modell für alle Layouts, damit sie nicht auseinanderlaufen: jedes sucht (Strg+F) und filtert
 * (nach Gewerk, „von Hand“, „aktualisiert“, „Konflikt“).
 *
 * Rein: kein React, kein DOM. Wörter kommen nicht von hier — ein Status ist eine Art, kein Wort.
 */
import {
  hasOverride,
  hasQuantityAndPrice,
  hasAnyOpenConflict,
  isUnlocked,
  isContingencyWithoutTotalPrice,
  longTextOf,
  plainText,
  type TextFields,
  textForEditing,
  textFromEditing,
  quantityMissing,
  netTotalOrMissing,
  type Position,
  type PositionKind,
  quantityOf,
  shortTextOf,
  type SumBreakdown,
  type SumRule,
  sumWithGaps,
  sumBreakdown,
  sumRuleFrom,
  type Title,
  totalOf,
  referenceLines,
  countsInSum,
  kindOf,
  type OutlineText,
  outlineEntries,
  parentTitleKey,
  titleKeyDepth,
} from '@lv-studio/lv-model';
import { textFieldsOf } from '@lv-studio/projekt';
import type { StoreState } from './store.js';

/** Was die Tabelle vom Motor liest. */
export type TablesState = Pick<StoreState, 'project' | 'lvOptions' | 'sourceValues'>;

/* ---------- Spalten ---------- */

/** Die Spalten, die eine LV-Tabelle kennt. Reihenfolge und Breite sind Sache des Layouts. */
export type LvColumnsKey = 'oz' | 'art' | 'short' | 'long' | 'qty' | 'unit' | 'ep' | 'gp' | 'kg' | 'sync' | 'src' | 'status' | 'stand';

export type EditField = 'shortText' | 'longText' | 'quantity' | 'unitPrice';

export interface LvColumn {
  k: string;
  /** Breite in px, wie das Layout sie anfangs zeichnet. */
  w: number;
  /** Zahl: rechtsbündig. */
  n?: boolean;
  /** Das Feld, das ein Enter in dieser Spalte bearbeitet. */
  edit?: EditField;
}

/** Die schmale Spaltenauswahl (halber Bildschirm, Tablet); EP und GP gehören dazu. */
export const LV_NARROW: readonly string[] = ['oz', 'short', 'qty', 'unit', 'ep', 'gp', 'status'];

/** Spalten, die nur Sinn haben, wenn es ihre Daten gibt: Kostengruppen gelaufen, AVA-Austausch da. */
export interface ColumnsData {
  kg: boolean;
  sync: boolean;
  /** The LV has a Stand (NE9): the column „Seit Stand“ says what changed against the last one. */
  stand?: boolean;
}

/**
 * Die sichtbaren Spalten. `feste` stehen immer; `kg` und `sync` erscheinen von selbst, sobald es
 * ihre Daten gibt, und nur dann (ausgeschaltet bleibt aus); jede andere, solange sie nicht
 * ausgeschaltet ist. Schmal zeigt nur `LV_SCHMAL`.
 */
export function visibleColumns<S extends LvColumn>(
  columns: readonly S[],
  on: Readonly<Record<string, boolean>>,
  narrow: boolean,
  data: ColumnsData,
  fixed: readonly string[] = ['oz'],
): S[] {
  return columns.filter((c) => {
    if (narrow) return LV_NARROW.includes(c.k);
    if (fixed.includes(c.k)) return true;
    if (c.k === 'kg' || c.k === 'sync') return data[c.k] && on[c.k] !== false;
    if (c.k === 'stand') return data.stand === true && on[c.k] !== false;
    return on[c.k] !== false;
  });
}

/**
 * The columns that make room, in this order, when the table is narrower than its columns (at
 * 150 % scaling with the outline or the preview open the table needed a horizontal
 * scroll bar to reach the quantity and the prices). Menge, Einheit, EP, GP, OZ and the short text
 * never go.
 */
export const LV_GIVE_WAY: readonly string[] = ['src', 'sync', 'kg', 'art', 'stand', 'status'];

/** The least width of the short text when it gives way (px). */
export const LV_TEXT_MIN = 200;

/**
 * The least width of the long text while its column is shown (px). It takes what is left, but never less:
 * with nothing left the column was drawn 0 px wide and the button „Langtext“ seemed to do nothing (NE16.3).
 */
export const LV_LONG_MIN = 160;

/**
 * The least width a column needs: the short text `LV_TEXT_MIN` (it gives way first), the long text
 * `LV_LONG_MIN` (it takes what is left beyond that, unless its edge was dragged), every other column its
 * width (`widths`, set by hand, else its own).
 */
function leastWidth(c: LvColumn, widths: Readonly<Record<string, number | undefined>>): number {
  const set = widths[c.k];
  if (c.k === 'long') return set ?? LV_LONG_MIN;
  if (c.k === 'short') return set ?? LV_TEXT_MIN;
  return set ?? c.w;
}

/** The least width the columns need (the table's `min-width`): below it the table scrolls. */
export function columnsMinWidth(columns: readonly LvColumn[], widths: Readonly<Record<string, number | undefined>> = {}): number {
  return columns.reduce((sum, c) => sum + leastWidth(c, widths), 0);
}

/**
 * The columns that fit a table `width` px wide: while their least widths (`columnsMinWidth`) do not
 * fit, the columns of `LV_GIVE_WAY` go, one after the other; what still does not fit scrolls.
 * Without a width (not measured yet) nothing goes.
 */
export function fitColumns<S extends LvColumn>(columns: readonly S[], width: number | null, widths: Readonly<Record<string, number | undefined>> = {}): S[] {
  if (width === null || width <= 0) return [...columns];
  let cols = [...columns];
  for (const k of LV_GIVE_WAY) {
    if (columnsMinWidth(cols, widths) <= width) break;
    cols = cols.filter((c) => c.k !== k);
  }
  return cols;
}

/**
 * The width of the short text in a table `width` px wide: its own (or the one set by hand) while
 * there is room, else what is left beside the other columns, never below `LV_TEXT_MIN`. The long
 * text then takes what is left after it.
 */
export function shortTextWidth(columns: readonly LvColumn[], width: number | null, widths: Readonly<Record<string, number | undefined>> = {}): number | null {
  const short = columns.find((c) => c.k === 'short');
  if (!short) return null;
  const own = widths.short ?? short.w;
  if (widths.short != null || width === null || width <= 0) return own;
  const others = columns.reduce((sum, c) => (c.k === 'short' ? sum : sum + leastWidth(c, widths)), 0);
  return Math.max(LV_TEXT_MIN, Math.min(own, width - others));
}

/* ---------- Suche und Filter ---------- */

export type LvFilterKind = 'alle' | 'manuell' | 'aktualisiert' | 'konflikt';

export interface RowsFilter {
  /** Ein Titel (Gewerk) oder alle. */
  trade: string | null;
  filter: LvFilterKind;
  /** Strg+F: Text über OZ, Kurz- und Langtext; leer oder null = alles. */
  search: string | null;
}

export const NO_FILTER: RowsFilter = { trade: null, filter: 'alle', search: null };

/** Eine Position von Hand: angelegt oder mit einem Wert von Hand. */
export function isFromManual(p: Position): boolean {
  return p.manual === true || Object.keys(p.overrides).length > 0;
}

/** Positionen mit unbestätigten Quellwerten (gelb im Vergleich), nach Schlüssel. */
export function updatedKey(s: Pick<TablesState, 'sourceValues'>): Set<string> {
  return new Set(s.sourceValues.open.map((c) => c.key));
}

/** Trifft die Suche diese Position? Groß/klein egal, in OZ, Kurz- und Langtext. */
export function matchesSearch(p: Position, search: string | null | undefined): boolean {
  const q = (search ?? '').trim().toLowerCase();
  if (!q) return true;
  return [p.oz, shortTextOf(p), longTextOf(p)].some((x) => String(x ?? '').toLowerCase().includes(q));
}

function keep(p: Position, f: RowsFilter, updated: Set<string>): boolean {
  if (f.trade && p.title !== f.trade) return false;
  if (!matchesSearch(p, f.search)) return false;
  switch (f.filter) {
    case 'manuell':
      return isFromManual(p);
    case 'aktualisiert':
      return updated.has(p.key);
    case 'konflikt':
      return hasAnyOpenConflict(p);
    default:
      return true;
  }
}

/* ---------- Gruppen und Summen ---------- */

export interface TitleGroup {
  title: Title;
  /** Die gezeigten Positionen des Titels (nach Filter und Suche). */
  positions: Position[];
  /** Netto des ganzen Titels; `null`, solange keine seiner Positionen einen Preis hat. */
  subtotal: number | null;
  /** Anteile des Titels: „davon …“ und „nicht in der Summe: …“. */
  sums: SumBreakdown;
  /** Wie viele Positionen ohne Preis oder Menge die Summe nicht enthält. */
  luecken: ReturnType<typeof sumWithGaps>;
}

/** Die lebenden Positionen (nicht entfernt). */
export function livePositions(s: Pick<TablesState, 'project'>): Position[] {
  return (s.project?.positions ?? []).filter((p) => !p.flags.isRemoved);
}

export function sumsRuleTheTable(s: Pick<TablesState, 'lvOptions'>): SumRule {
  return sumRuleFrom(s.lvOptions.sumRule);
}

/**
 * Titel als Kopfzeilen mit ihren Positionen; eine Position ohne bekannten Titel bekommt einen.
 * Die Summe eines Titels zählt alle seine Positionen, auch die vom Filter verborgenen — ein Filter
 * ändert, was man sieht, nicht, was das LV kostet. Titel ohne gezeigte Position fallen weg.
 */
export function tablesGroups(s: TablesState, f: RowsFilter = NO_FILTER): TitleGroup[] {
  const project = s.project;
  if (!project) return [];
  const live = livePositions(s);
  const updated = updatedKey(s);
  const rule = sumsRuleTheTable(s);
  const titles: Title[] = [...project.titles];
  for (const p of live) {
    if (!titles.some((t) => t.key === p.title)) titles.push({ key: p.title, name: '—' });
  }
  return titles
    .map((title) => {
      const all = live.filter((p) => p.title === title.key);
      return {
        title,
        positions: all.filter((p) => keep(p, f, updated)),
        subtotal: netTotalOrMissing(all, rule),
        sums: sumBreakdown(all, rule),
        luecken: sumWithGaps(all, rule),
      };
    })
    .filter((g) => g.positions.length > 0);
}

/**
 * How a grid lays out its titles (the frame): `outline` draws the Gliederung — every
 * title with its depth, a Titel that holds only Untertitel and a title without positions too (while
 * nothing is filtered), the sum of a title over all its Untertitel; a closed title hides everything
 * below it. Without it the rows are as they always were (one level, titles without shown positions
 * left out): the frozen layouts read them so.
 */
export interface RowsShape {
  outline?: boolean;
}

/** A title of the Gliederung: its own shown positions, its sum over the whole subtree, its depth. */
export interface OutlineGroup extends TitleGroup {
  /** 1 for a Titel, 2 for an Untertitel. */
  depth: number;
  /** It has Untertitel. */
  nested: boolean;
  /** Shown positions in the title and below it. */
  count: number;
}

const within = (title: string, key: string): boolean => key === title || key.startsWith(`${title}.`);

/** Is the title hidden by a closed title above it? */
function underClosed(key: string, to: Readonly<Record<string, boolean>>): boolean {
  for (let k = parentTitleKey(key); k !== null; k = parentTitleKey(k)) if (to[k]) return true;
  return false;
}

/**
 * The titles in LV order as the Gliederung (`RowsShape.outline`). While a filter or a search is on,
 * only titles with a shown position in or below them stay.
 */
export function outlineGroups(s: TablesState, f: RowsFilter = NO_FILTER): OutlineGroup[] {
  const project = s.project;
  if (!project) return [];
  const live = livePositions(s);
  const updated = updatedKey(s);
  const rule = sumsRuleTheTable(s);
  const titles: Title[] = [...project.titles];
  for (const p of live) {
    if (!titles.some((t) => t.key === p.title)) titles.push({ key: p.title, name: '—' });
  }
  const filtered = f.filter !== 'alle' || !!f.trade || (f.search ?? '').trim() !== '';
  return titles
    .map((title) => {
      const all = live.filter((p) => within(title.key, p.title));
      const shown = all.filter((p) => keep(p, f, updated));
      return {
        title,
        positions: shown.filter((p) => p.title === title.key),
        subtotal: netTotalOrMissing(all, rule),
        sums: sumBreakdown(all, rule),
        luecken: sumWithGaps(all, rule),
        depth: titleKeyDepth(title.key),
        nested: titles.some((t) => parentTitleKey(t.key) === title.key),
        count: shown.length,
      };
    })
    .filter((g) => !filtered || g.count > 0);
}

/** Die Zeilen, über die der Cursor läuft: Positionen offener Titel, in Reihenfolge. */
export function cursorRows(
  s: TablesState,
  to: Readonly<Record<string, boolean>>,
  f: RowsFilter = NO_FILTER,
  shape: RowsShape = {},
): Position[] {
  if (shape.outline) {
    return outlineGroups(s, f).flatMap((g) => (to[g.title.key] || underClosed(g.title.key, to) ? [] : g.positions));
  }
  return tablesGroups(s, f).flatMap((g) => (to[g.title.key] ? [] : g.positions));
}

export interface LvTotal {
  /** `null`, solange keine Position einen Preis hat. */
  net: number | null;
  sums: SumBreakdown;
  luecken: ReturnType<typeof sumWithGaps>;
}

/** Die Gesamtsumme der Tabelle: alle lebenden Positionen, im gewählten Gewerk nur dessen. */
export function lvTotal(s: TablesState, trade: string | null = null): LvTotal {
  const live = livePositions(s).filter((p) => !trade || p.title === trade);
  const rule = sumsRuleTheTable(s);
  return { net: netTotalOrMissing(live, rule), sums: sumBreakdown(live, rule), luecken: sumWithGaps(live, rule) };
}

/** Die OZ eines Gliederungspunkts: sein Schlüssel, der seit gbn/23 der ganze Pfad ist (`1.01`). */
export function titleOz(key: string): string {
  return key;
}

/* ---------- Status und fehlende Werte ---------- */

/** Der Status einer Zeile als Art; das Wort sagt das Layout. Nie nur Farbe. */
export type StatusKind = 'konflikt' | 'manuell' | 'geaendert' | 'neu';

export function statusKindFrom(p: Position): StatusKind | null {
  // Feld-, Preis- (gbn/8) und Positionsart-Konflikte (gbn/10) sind ein Wort.
  if (hasAnyOpenConflict(p)) return 'konflikt';
  if (p.manualPrice) return 'manuell';
  if (Object.keys(p.overrides).length > 0) return 'manuell';
  if (p.flags.isChanged) return 'geaendert';
  if (p.flags.isNew) return 'neu';
  return null;
}

/** Ein Status verlangt Aufmerksamkeit (fett, nicht nur Farbe). */
export function statusRequiredAttention(kind: StatusKind | null): boolean {
  return kind === 'konflikt';
}

/**
 * Fehlt, nicht null: das Kennzeichen des Motors (`mengeFehlt`, gbn/8) oder eine von Hand angelegte
 * Position, deren Menge noch niemand eingetragen hat. Eine Ausführungsbeschreibung oder ein
 * Textelement hat gar keine Menge — keine fehlende.
 */
export function quantityMissingInRow(p: Position): boolean {
  if (!hasQuantityAndPrice(p)) return false;
  return quantityMissing(p) || (p.manual === true && p.source.quantity === 0 && p.overrides.quantity === undefined);
}

/* ---------- Bearbeitungsregeln ---------- */

/**
 * Eine berechnete Menge wird nie aus Versehen überschrieben: das erste Enter sagt nur, was sie ist
 * („berechnet aus 37 Zeilen“), erst das zweite öffnet den Editor. Keine Rückfrage für eine Position
 * von Hand, eine fehlende Menge (es gibt nichts zu schützen), eine freigegebene oder schon von Hand
 * gesetzte Menge.
 */
export function needsRelease(p: Position, field: EditField): boolean {
  return (
    field === 'quantity' &&
    !p.manual &&
    !quantityMissingInRow(p) &&
    !isUnlocked(p, 'quantity') &&
    !hasOverride(p, 'quantity')
  );
}

/**
 * Wo der Editor eine Begründung zeigt. Pflicht ist sie nur für eine berechnete Menge
 * (`begruendungPflicht`); bei einer Menge, die in der Quelle fehlt, und beim EP ist sie angeboten und
 * fällt sonst auf den Satz des Layouts zurück. Eine Begründung lässt sich immer ändern, wenn der Wert
 * geändert wird: auch beim ersten Eintragen einer fehlenden Menge.
 */
export function showsJustification(p: Position, field: EditField): boolean {
  if (p.manual) return false;
  return field === 'quantity' || field === 'unitPrice';
}

/** „Berechnete Menge nur mit Begründung“: ohne Grund schreibt der Editor sie nicht. */
export function justificationMandatory(p: Position, field: EditField): boolean {
  return field === 'quantity' && !p.manual && !quantityMissingInRow(p);
}

/**
 * Was im Editor steht, wenn er aufgeht. Ein Verweis im Langtext steht als Marke mit der OZ von jetzt
 * (`⟦1.01.0010⟧`), wenn die Positionen des LV mitkommen; `checkInput` macht daraus wieder den Verweis.
 */
export function editorValue(p: Position, field: EditField, count: (n: number) => string, all?: readonly Position[]): string {
  switch (field) {
    case 'shortText':
      return shortTextOf(p);
    case 'longText':
      return all ? textForEditing(longTextOf(p), all) : longTextOf(p);
    case 'quantity':
      return quantityMissingInRow(p) ? '' : count(quantityOf(p));
    default:
      return p.unitPrice == null ? '' : count(p.unitPrice);
  }
}

/** Die Begründung, die der Editor schon kennt (die letzte für dieses Feld). */
export function editorJustification(p: Position, field: EditField): string {
  if (field === 'quantity') return p.overrides.quantity?.reason ?? '';
  if (field === 'unitPrice') return p.manualPrice?.reason ?? '';
  return '';
}

/** Was ein Editor schreiben will, geprüft. */
export type Input =
  | { ok: false; problem: 'keineZahl' | 'begruendungFehlt' }
  | { ok: true; change: false }
  | { ok: true; change: true; field: 'shortText' | 'longText'; value: string }
  | { ok: true; change: true; field: 'quantity'; value: number; reason: string }
  | { ok: true; change: true; field: 'unitPrice'; value: number | null; reason: string };

export interface InputTexts {
  /** Grund, wenn eine fehlende Menge eingetragen wird (es gab keinen berechneten Wert). */
  quantityReason: string;
  /** Grund, wenn ein EP ohne eigenen Grund gesetzt wird. */
  priceReason: string;
  /**
   * „Grund / Quelle“ darf leer bleiben, auch für eine berechnete Menge (der
   * Eingabemodus). Der Wert hält dann keinen Grund, das Protokoll sagt „ohne Angabe“.
   */
  reasonOptional?: boolean;
}

/**
 * Die Bearbeitungsregel in einem Satz je Feld: Text schreibt, was sich geändert hat; eine Menge
 * braucht eine Zahl und — wenn sie berechnet ist — einen Grund; ein EP darf leer sein („kein
 * Preis“, nie 0).
 */
export function checkInput(
  p: Position,
  field: EditField,
  value: string,
  reasonInput: string,
  read: (s: string) => number | null,
  texts: InputTexts,
  all?: readonly Position[],
): Input {
  if (field === 'shortText' || field === 'longText') {
    const now = field === 'shortText' ? shortTextOf(p) : longTextOf(p);
    // The marks of `editorValue` become the stored references again (NE11.1).
    const typed = field === 'longText' && all ? textFromEditing(value, now, all) : value;
    return typed === now ? { ok: true, change: false } : { ok: true, change: true, field, value: typed };
  }
  const reason = reasonInput.trim();
  if (field === 'quantity') {
    const n = read(value);
    if (n == null) return { ok: false, problem: 'keineZahl' };
    if (!texts.reasonOptional && justificationMandatory(p, field) && reason === '') return { ok: false, problem: 'begruendungFehlt' };
    const g = reason || (p.manual ? '' : texts.quantityReason);
    const equal = n === quantityOf(p) && !quantityMissingInRow(p);
    if (equal && (p.manual || g === (p.overrides.quantity?.reason ?? ''))) return { ok: true, change: false };
    return { ok: true, change: true, field, value: n, reason: g };
  }
  const empty = value.trim() === '';
  const n = empty ? null : read(value);
  if (!empty && n == null) return { ok: false, problem: 'keineZahl' };
  if (n === p.unitPrice) return { ok: true, change: false };
  return { ok: true, change: true, field, value: n, reason: reason || texts.priceReason };
}

/** Tab im Editor: die nächste Zelle wird nur bearbeitet, wenn sie dafür keine Rückfrage braucht. */
export function directEditable(p: Position, field: EditField | undefined): field is EditField {
  return field !== undefined && !needsRelease(p, field);
}

/* ---------- Teile unter einer Position ---------- */

/** Was unter einer Zeile aufgeht, in dieser Reihenfolge. Das Layout zeichnet jedes Teil. */
export type PartKind =
  | 'begruendung'
  | 'langtext'
  | 'aufschluesselung'
  | 'quelle'
  | 'handwerte'
  | 'konflikte'
  | 'preiskonflikt'
  | 'artkonflikt'
  | 'abgleich'
  | 'ki'
  | 'preismanuell'
  | 'fokus';

export interface RowOpen {
  long?: boolean;
  bd?: boolean;
  st?: boolean;
}

export interface PartsLayout {
  open: RowOpen | undefined;
  /** Der Editor steht in dieser Zeile, auf diesem Feld. */
  edited: EditField | null;
  narrow: boolean;
  allLong: boolean;
  /** The layout has no long-text column: an open long text is a row under the position. */
  longTextRow?: boolean;
  /** Die Position ist im Positionsfenster (Fokus). */
  fokus: boolean;
  /** Es gibt eine Abgleichszeile der AVA zu dieser Position. */
  comparison: boolean;
  /** Offene KI-Vorschläge zu dieser OZ. */
  ai: number;
}

/**
 * Die Teile unter einer Position (für alle Layouts): Aufschlüsselung,
 * Quelle, Werte von Hand, Konflikte, Preis von Hand, Abgleichsstand der AVA, KI-Vorschläge.
 * Ein Konflikt — Feld, Preis oder Positionsart — steht immer offen: er will entschieden werden.
 * Im Fokus ersetzt das Positionsfenster alles außer der Begründung.
 */
export function partsUnderPosition(p: Position, layout: PartsLayout): PartKind[] {
  const open = layout.open ?? {};
  const on = open.st === true || open.bd === true;
  const parts: PartKind[] = [];
  if (layout.edited && showsJustification(p, layout.edited)) parts.push('begruendung');
  if (layout.fokus) return [...parts, 'fokus'];
  if ((layout.narrow || layout.longTextRow) && (open.long || layout.allLong)) parts.push('langtext');
  if (open.bd && !p.manual) parts.push('aufschluesselung');
  if (open.bd) parts.push('quelle');
  if (on && Object.keys(p.overrides).length > 0) parts.push('handwerte');
  if (Object.keys(p.conflicts).length > 0) parts.push('konflikte');
  if (p.priceConflict) parts.push('preiskonflikt');
  if (p.kindConflict) parts.push('artkonflikt');
  if (on && layout.comparison) parts.push('abgleich');
  if (on && layout.ai > 0) parts.push('ki');
  if (on && p.manualPrice) parts.push('preismanuell');
  return parts;
}

/* ---------- eine Zeile zum Zeichnen ---------- */

export interface LvTitleRow {
  type: 'titel';
  key: string;
  level: 0;
  /** Depth in the Gliederung: 1 Titel, 2 Untertitel. */
  depth: number;
  /** It holds Untertitel (only in the Gliederung, `RowsShape.outline`). */
  nested?: boolean;
  oz: string;
  text: string;
  /** Gezeigte Positionen. */
  count: number;
  to: boolean;
  sum: number | null;
  sums: SumBreakdown;
  luecken: ReturnType<typeof sumWithGaps>;
}

export interface LvPositionsRow {
  type: 'position';
  key: string;
  level: 1;
  /** Depth in the Gliederung: one below its title (2 under a Titel, 3 under an Untertitel). */
  depth: number;
  /** Index unter den Cursor-Zeilen. */
  r: number;
  p: Position;
  title: string;
  oz: string;
  kind: PositionKind;
  shortText: string;
  longText: string;
  /** Verweise einer Zulage oder „Ausführung wie“, je eine Zeile. */
  verweise: string[];
  /** `null`: fehlt (nie 0) oder die Art hat keine Menge (`mitMengeUndPreis`). */
  quantity: number | null;
  quantityMissing: boolean;
  unit: string;
  unitPrice: number | null;
  totalPrice: number | null;
  /** Ausführungsbeschreibung, Text: weder Menge noch Preis. */
  withQuantityAndPrice: boolean;
  /** Bedarfsposition ohne GP. */
  withoutTotalPrice: boolean;
  inSum: boolean;
  status: StatusKind | null;
  fromManual: boolean;
}

export interface LvSumsRow {
  type: 'summe';
  key: '__summe';
  level: 0;
  net: number | null;
  sums: SumBreakdown;
  luecken: ReturnType<typeof sumWithGaps>;
}

/**
 * A text beside Gliederungspunkte or at the start of the LV (GL.5): no OZ, no cursor row. Shown only in
 * the Gliederung (`RowsShape.outline`) and not while a filter or a search is on.
 */
export interface LvTextRow {
  type: 'text';
  /** `x-` and the text's id. */
  key: string;
  level: 0;
  /** The level it stands on (1: beside the top-level Gliederungspunkte). */
  depth: number;
  id: string;
  /** The Gliederungspunkt it stands in; null: the top level. */
  parent: string | null;
  /** Its first line; empty: the text is empty. */
  first: string;
  text: string;
}

/**
 * The sum row after a Gliederungspunkt (NE1.5): after everything below it, on every level, in the
 * Gliederung (`RowsShape.outline`) only. A closed Gliederungspunkt has none: its own row says its sum.
 */
export interface LvTitleSumRow {
  type: 'titelsumme';
  /** `s-` and the Gliederungspunkt's key. */
  key: string;
  level: 0;
  /** The depth of its Gliederungspunkt. */
  depth: number;
  title: string;
  oz: string;
  text: string;
  /** `null` while none of its positions has a price, as on its own row. */
  sum: number | null;
  /** Shown positions in and below it: none, no sum (an empty cell, never 0). */
  count: number;
  sums: SumBreakdown;
  luecken: ReturnType<typeof sumWithGaps>;
}

export type LvRow = LvTitleRow | LvPositionsRow | LvSumsRow | LvTextRow | LvTitleSumRow;

const isFiltered = (f: RowsFilter) => f.filter !== 'alle' || !!f.trade || (f.search ?? '').trim() !== '';

/** The first line of a text that has words; empty when it has none. */
function firstLineOf(text: string, fields?: TextFields): string {
  // In plain words (NE12): a formatted text shows without its marks, a field with its value now.
  return (plainText(text, fields ? { fields } : {}).split('\n').find((line) => line.trim() !== '') ?? '').trim();
}

/**
 * The rows of the texts beside Gliederungspunkte in reading order (`outlineEntries`): those before each
 * Gliederungspunkt by its key, the rest at the end. A text inside a closed Gliederungspunkt is not shown.
 */
function textsBeforeTitles(
  project: { titles: readonly Title[]; outlineTexts?: readonly OutlineText[]; info?: Record<string, string>; name?: string } | null,
  to: Readonly<Record<string, boolean>>,
): { before: Map<string, LvTextRow[]>; last: LvTextRow[] } | null {
  if (!project?.outlineTexts || project.outlineTexts.length === 0) return null;
  const fields = project.info ? textFieldsOf(project.info, project.name ?? '') : undefined;
  const before = new Map<string, LvTextRow[]>();
  let pending: LvTextRow[] = [];
  for (const e of outlineEntries({ titles: project.titles, outlineTexts: project.outlineTexts })) {
    if (e.kind === 'gliederungspunkt') {
      if (pending.length > 0) before.set(e.title.key, pending);
      pending = [];
      continue;
    }
    const parent = e.text.parent ?? null;
    if (parent !== null && (to[parent] || underClosed(parent, to))) continue;
    pending.push({ type: 'text', key: `x-${e.text.id}`, level: 0, depth: e.depth, id: e.text.id, parent, first: firstLineOf(e.text.text, fields), text: e.text.text });
  }
  return { before, last: pending };
}

/** Eine Position als Zeile — was jedes Raster zeichnet. */
export function positionsRow(p: Position, r: number, all: readonly Position[], rule: SumRule): LvPositionsRow {
  const merged = hasQuantityAndPrice(p);
  const missing = quantityMissingInRow(p);
  return {
    type: 'position',
    key: p.key,
    level: 1,
    depth: titleKeyDepth(p.title) + 1,
    r,
    p,
    title: p.title,
    oz: p.oz,
    kind: kindOf(p),
    shortText: shortTextOf(p),
    // A reference in the text („wie Pos. …“, NE11.1) with the OZ its target has now.
    longText: plainText(longTextOf(p), { positions: all }),
    verweise: referenceLines(p, all),
    quantity: !merged || missing ? null : quantityOf(p),
    quantityMissing: missing,
    unit: p.unit,
    unitPrice: merged ? p.unitPrice : null,
    totalPrice: merged ? totalOf(p) : null,
    withQuantityAndPrice: merged,
    withoutTotalPrice: isContingencyWithoutTotalPrice(p),
    inSum: merged && countsInSum(p, rule),
    status: statusKindFrom(p),
    fromManual: isFromManual(p),
  };
}

/**
 * Die ganze Tabelle als flache Liste: Titelzeile, ihre Positionen (nicht bei zugeklapptem Titel),
 * am Ende die Summenzeile. `r` zählt die Positionszeilen wie der Cursor.
 */
export function tablesRows(
  s: TablesState,
  to: Readonly<Record<string, boolean>>,
  f: RowsFilter = NO_FILTER,
  shape: RowsShape = {},
): LvRow[] {
  const rule = sumsRuleTheTable(s);
  const all = s.project?.positions ?? [];
  const out: LvRow[] = [];
  let r = 0;
  const groups: (TitleGroup & { nested?: boolean; count?: number })[] = shape.outline
    ? outlineGroups(s, f).filter((g) => !underClosed(g.title.key, to))
    : tablesGroups(s, f);
  const texts = shape.outline && !isFiltered(f) ? textsBeforeTitles(s.project ?? null, to) : null;
  // The Gliederungspunkte open above the next row: each gets its sum row once everything below it is out.
  const open: (TitleGroup & { count?: number })[] = [];
  const closeUntil = (key: string | null) => {
    while (open.length > 0) {
      const top = open[open.length - 1] as TitleGroup & { count?: number };
      if (key !== null && within(top.title.key, key)) return;
      open.pop();
      out.push({
        type: 'titelsumme',
        key: `s-${top.title.key}`,
        level: 0,
        depth: titleKeyDepth(top.title.key),
        title: top.title.key,
        oz: titleOz(top.title.key),
        text: top.title.name,
        sum: top.subtotal,
        count: top.count ?? top.positions.length,
        sums: top.sums,
        luecken: top.luecken,
      });
    }
  };
  for (const g of groups) {
    if (shape.outline) closeUntil(g.title.key);
    for (const t of texts?.before.get(g.title.key) ?? []) out.push(t);
    const isTo = to[g.title.key] === true;
    if (shape.outline && !isTo) open.push(g);
    out.push({
      type: 'titel',
      key: `t-${g.title.key}`,
      level: 0,
      depth: titleKeyDepth(g.title.key),
      ...(shape.outline ? { nested: g.nested === true } : {}),
      oz: titleOz(g.title.key),
      text: g.title.name,
      count: g.count ?? g.positions.length,
      to: isTo,
      sum: g.subtotal,
      sums: g.sums,
      luecken: g.luecken,
    });
    if (isTo) continue;
    for (const p of g.positions) {
      out.push(positionsRow(p, r, all, rule));
      r += 1;
    }
  }
  closeUntil(null);
  for (const t of texts?.last ?? []) out.push(t);
  if (out.length > 0) {
    const total = lvTotal(s, f.trade);
    out.push({ type: 'summe', key: '__summe', level: 0, ...total });
  }
  return out;
}
