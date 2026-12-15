/**
 * Die umschaltbare Positionsansicht: Tabelle · Baum · Liste · Inhalt,
 * dazu Gliederung links und Vorschau rechts — in jedem Layout dieselben Ansichten, dieselbe
 * Zeilenhöhe und dieselben Gesten. Wie sie aussehen, sagt das Layout: der Teil schreibt keine
 * Klasse und keine Farbe, nur `data-pa-*`-Attribute, die jedes Layout in seinem CSS gestaltet, und
 * die Wörter kommen aus seiner `Design`.
 *
 * „Tabelle“ ist das eigene Raster des Layouts (`raster`). Baum, Liste und Inhalt zeichnen dieselben
 * Zeilen der gemeinsamen LV-Tabelle (`useLvTable`): Cursor, Editor und Tastatur sind ihre, jede
 * Eingabe geht durch `startEdit`/`commitEdit`. Ob eine Zulage passt, sagt der Motor
 * (`zulageEinheitWarnung`); hier wird es nur gezeigt.
 */
import {
  type ResolvedReference,
  type LvPositionsRow,
  type LvTitleRow,
  lvSources,
  referencesResolve,
  adoptBlockFor,
  useStack,
  useStore,
  comparisonsWithOpen,
  proposedSource,
} from '@lv-studio/app-state';
import {
  kindOf,
  fmt,
  longTextOf,
  quantityMissing,
  plainText,
  type Position,
  positionKindWord,
  quantityOf,
  shortTextOf,
  addOnBase,
  addOnUnitWarning,
  addOnTargetText,
} from '@lv-studio/lv-model';
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { useDesign } from '../controls/design.js';
import { longTextOpen, type LvTable, useLvTable } from './lv-table.js';
import { usePinned } from './pinned.js';
import { PositionWindow } from './position-window.js';
import { referenceFileAdd, removeReference, referenceTrackAdd, renameReference, chooseReference, useReferences } from './references.js';
import { PinButton, ownSource, windowInClick, PositionPinned, useOwnWindow, SlipButtons } from './slip.js';

/* ---------- Wahl ---------- */

export type PositionViewMode = 'tabelle' | 'baum' | 'liste' | 'inhalt';
export const POSITION_VIEWS: readonly PositionViewMode[] = ['tabelle', 'baum', 'liste', 'inhalt'];

/** Eine Zeile in Baum und Liste, in jedem Layout gleich hoch. */
export const PA_ROW_PX = 28;

export interface PositionViewChoice {
  sicht: PositionViewMode;
  /** Gliederung links: die Titel, ein Klick springt. */
  gliederung: boolean;
  /** Vorschau rechts: der Positionstext der Cursorzeile. */
  vorschau: boolean;
  /** Zweites Fenster daneben (nur lesen). */
  zweites: boolean;
  /** Was es zeigt: `dieses` oder eine Spur-Id; `null` = der Vorschlag zur offenen Spur. */
  zweitesQuelle: string | null;
  /**
   * Das zweite LV steht im eigenen Browserfenster statt daneben (Referenz, nur lesen). Wird nicht
   * gemerkt: ein Fenster öffnet der Browser nur im Klick, nach dem Neuladen steht es wieder daneben.
   */
  zweitesImFenster?: boolean;
}

const CHOICE_KEY = 'lvs-positionsansicht';
export const CHOICE_START: PositionViewChoice = { sicht: 'tabelle', gliederung: false, vorschau: false, zweites: false, zweitesQuelle: null };

/** Die gemerkte Wahl dieses Browsers, für alle Layouts eine; ohne Speicher die Grundeinstellung. */
export function rememberedPositionView(): PositionViewChoice {
  try {
    const raw = JSON.parse(localStorage.getItem(CHOICE_KEY) ?? 'null') as Partial<PositionViewChoice> | null;
    if (!raw) return CHOICE_START;
    const view = POSITION_VIEWS.includes(raw.sicht as PositionViewMode) ? (raw.sicht as PositionViewMode) : CHOICE_START.sicht;
    return {
      sicht: view,
      gliederung: raw.gliederung === true,
      vorschau: raw.vorschau === true,
      zweites: raw.zweites === true,
      zweitesQuelle: typeof raw.zweitesQuelle === 'string' ? raw.zweitesQuelle : null,
    };
  } catch {
    return CHOICE_START;
  }
}

let choice: PositionViewChoice = rememberedPositionView();
const listener = new Set<() => void>();

/** Die Wahl lesen (ohne Zeichnen), z. B. in Tests. */
export function positionView(): PositionViewChoice {
  return choice;
}

export function usePositionView(): PositionViewChoice {
  return useSyncExternalStore(
    (h) => {
      listener.add(h);
      return () => listener.delete(h);
    },
    () => choice,
  );
}

/** Umstellen und merken (gesperrter Speicher ist in Ordnung: nur nicht gemerkt). */
export function placePositionView(patch: Partial<PositionViewChoice>): void {
  choice = { ...choice, ...patch };
  for (const h of listener) h();
  try {
    localStorage.setItem(CHOICE_KEY, JSON.stringify(choice));
  } catch {
    /* nur nicht gemerkt */
  }
}

/* ---------- Hilfen ---------- */

const ZAHL3 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
const living = (all: readonly Position[]) => all.filter((p) => !p.flags.isRemoved);

function usePositions(): Position[] {
  return useStore((s) => s.project?.positions) ?? [];
}

function choose(table: LvTable, r: number): void {
  if (table.view().editing) return;
  table.binding.set((a) => ({ cur: { r, c: a.cur.c }, unlockAsk: null, sel: [] }));
}

/** Doppelklick: der Positionstext öffnet sich zum Schreiben, rechts in der Vorschau. */
function openText(table: LvTable, z: LvPositionsRow): void {
  choose(table, z.r);
  placePositionView({ vorschau: true });
  table.startEdit(z.p, 'longText');
}

function useCursorVisible(wrap: React.RefObject<HTMLElement | null>, r: number): void {
  // biome-ignore lint/correctness/useExhaustiveDependencies: scrolls whenever the cursor row changes
  useEffect(() => {
    wrap.current?.querySelector('[data-pa-cur]')?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
  }, [r]);
}

const row: CSSProperties = { minHeight: 'var(--pa-zeile)' };
/** Die Zeilenhöhe auch dort, wo ein Layout eine Ansicht ohne den Rahmen einsetzt. */
const height = { '--pa-zeile': `${PA_ROW_PX}px` } as CSSProperties;

/* ---------- Zeichen ---------- */

function ViewSign({ sicht: view }: { sicht: PositionViewMode }) {
  const d =
    view === 'tabelle'
      ? 'M3 4h14v12H3z M3 8h14 M3 12h14 M8 4v12 M13 4v12'
      : view === 'baum'
        ? 'M3 4h6 M6 4v12 M6 8h8 M6 12h8 M6 16h8'
        : view === 'liste'
          ? 'M3 5h2 M7 5h10 M3 10h2 M7 10h10 M3 15h2 M7 15h10'
          : 'M3 4h14 M3 7h10 M3 11h14 M3 14h10';
  return (
    <svg data-pa-zeichen="" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d={d} />
    </svg>
  );
}

function RegionSign({ page }: { page: 'links' | 'rechts' }) {
  const d = page === 'links' ? 'M3 4h14v12H3z M8 4v12' : 'M3 4h14v12H3z M12 4v12';
  return (
    <svg data-pa-zeichen="" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d={d} />
    </svg>
  );
}

/* ---------- Leiste ---------- */

/** The groups of the bar: the four views, the side regions, „alle Langtexte“, the Zettel. */
export type PositionViewGroup = 'sichten' | 'bereiche' | 'langtexte' | 'zettel';
export const POSITION_VIEW_GROUPS: readonly PositionViewGroup[] = ['sichten', 'bereiche', 'langtexte', 'zettel'];

/**
 * Symbolknöpfe mit Tooltip: die vier Ansichten, dann Gliederung und Vorschau. `groups` says which
 * groups are drawn (default: all); the frame draws only the views and
 * „alle Langtexte“.
 */
export function PositionViewButtons({ table, groups = POSITION_VIEW_GROUPS }: { table?: LvTable; groups?: readonly PositionViewGroup[] }) {
  const t = useDesign().texts.positionView;
  const w = usePositionView();
  const allLong = useSyncExternalStore(
    (h) => table?.binding.view.subscribe(h) ?? (() => {}),
    () => table?.view().allLong ?? false,
  );
  const views = (
    <div role="group" aria-label={t.bar} data-pa-gruppe="sichten">
      {POSITION_VIEWS.map((s) => (
        <button
          key={s}
          type="button"
          aria-pressed={w.sicht === s}
          aria-label={t.views[s]}
          title={t.tips[s]}
          data-pa-sicht={s}
          onClick={() => placePositionView({ sicht: s })}
        >
          <ViewSign sicht={s} />
        </button>
      ))}
    </div>
  );
  const regions = (
    <div role="group" aria-label={t.regions} data-pa-gruppe="bereiche">
      <button
        type="button"
        aria-pressed={w.gliederung}
        aria-label={t.structure}
        title={t.structureTip}
        data-pa-bereich="gliederung"
        onClick={() => placePositionView({ gliederung: !w.gliederung })}
      >
        <RegionSign page="links" />
      </button>
      <button
        type="button"
        aria-pressed={w.vorschau}
        aria-label={t.preview}
        title={t.previewTip}
        data-pa-bereich="vorschau"
        onClick={() => placePositionView({ vorschau: !w.vorschau })}
      >
        <RegionSign page="rechts" />
      </button>
      <button
        type="button"
        aria-pressed={w.zweites}
        aria-label={t.second}
        title={t.secondTip}
        data-pa-bereich="zweites"
        onClick={() => placePositionView({ zweites: !w.zweites, zweitesImFenster: false })}
      >
        <svg data-pa-zeichen="" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d="M2 4h7v12H2z M11 4h7v12h-7z" />
        </svg>
      </button>
    </div>
  );
  return (
    <div role="toolbar" aria-label={t.bar} data-pa-leiste="">
      {groups.includes('sichten') ? views : null}
      {groups.includes('bereiche') ? regions : null}
      {table && groups.includes('langtexte') ? (
        <div role="group" aria-label={t.longTexts} data-pa-gruppe="langtexte">
          <button
            type="button"
            aria-pressed={allLong}
            aria-label={allLong ? t.longTextsTo : t.longTextsOn}
            title={t.longTextsTip}
            data-pa-langtexte={allLong ? 'auf' : 'zu'}
            onClick={() => table.binding.set((a) => ({ allLong: !a.allLong, open: a.allLong ? {} : a.open }))}
          >
            <LongTextSign on={allLong} />
          </button>
        </div>
      ) : null}
      {groups.includes('zettel') ? <SlipButtons table={table} /> : null}
    </div>
  );
}

function LongTextSign({ on }: { on: boolean }) {
  const d = on ? 'M3 4h14 M3 8h14 M3 12h14 M3 16h9' : 'M3 6h14 M3 10h8 M13 13l2 2 2-2';
  return (
    <svg data-pa-zeichen="" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d={d} />
    </svg>
  );
}

/** The full long text under a row of Baum or Liste, when it is open (one by one or all at once). */
function OpenLongText({ z, a }: { z: LvPositionsRow; a: { allLong: boolean; open: Record<string, { long?: boolean } | undefined> } }) {
  const { texts, classes } = useDesign();
  if (!longTextOpen(z.p, a)) return null;
  return (
    <div data-pa-langtext={z.longText ? '' : 'leer'} className={z.longText ? undefined : classes.quiet}>
      {z.longText || texts.positionView.longTextEmpty}
    </div>
  );
}

/* ---------- Zulage ---------- */

/** „Z“ an einer Zulage, mit Text (nie die Farbe allein); ein Klick springt zur Grundposition. */
export function PaAddOnMarker({ table, p }: { table: LvTable; p: Position }) {
  const t = useDesign().texts.positionView;
  const all = usePositions();
  if (kindOf(p) !== 'zulage') return null;
  const warning = addOnUnitWarning(p, all);
  const base = addOnBase(p, all);
  const label = addOnTargetText(p, all) + (warning ? ` — ${t.addOnWarning}: ${warning}` : '');
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      data-pa-zulage={p.key}
      data-pa-warnung={warning || !base ? '' : undefined}
      onClick={(e) => {
        e.stopPropagation();
        if (base) table.jumpTo(base.key);
      }}
      onDoubleClick={(e) => e.stopPropagation()}
    >
      {t.addOnSign}
      {warning || !base ? <span aria-hidden="true">!</span> : null}
    </button>
  );
}

/* ---------- Betrag ---------- */

function Amount({ z }: { z: LvPositionsRow }) {
  const { texts, classes } = useDesign();
  const t = texts.positionView;
  if (!z.withQuantityAndPrice) return <span data-pa-betrag="" />;
  const quantity: ReactNode =
    z.quantityMissing || z.quantity === null ? <i className={classes.warning}>{t.missing}</i> : `${ZAHL3.format(z.quantity)} ${z.unit}`;
  const gp: ReactNode = z.withoutTotalPrice ? (
    <i className={classes.quiet}>{t.withoutGp}</i>
  ) : z.unitPrice === null ? (
    <i className={classes.quiet}>{t.withoutPrice}</i>
  ) : z.totalPrice === null ? (
    '—'
  ) : (
    `${fmt(z.totalPrice)} €`
  );
  return (
    <span data-pa-betrag="" className={classes.count}>
      <span data-pa-menge="">{quantity}</span>
      <span data-pa-gp="">{gp}</span>
    </span>
  );
}

/* ---------- Baum ---------- */

/** Titel als aufklappbare Knoten, darunter die Positionen mit Art, Menge und GP — eine Zeile je Position. */
export function PositionTree({ table }: { table: LvTable }) {
  const { texts, classes } = useDesign();
  const t = texts.positionView;
  const { rows, view: a } = useLvTable(table);
  const wrap = useRef<HTMLDivElement>(null);
  useCursorVisible(wrap, a.cur.r);
  return (
    <div role="tree" aria-label={t.views.baum} data-pa-baum="" ref={wrap} style={height}>
      {rows.map((z) => {
        if (z.type === 'titel') {
          const key = z.key.slice(2);
          return (
            <div key={z.key} role="treeitem" tabIndex={-1} aria-expanded={!z.to} aria-selected={false} data-pa-titel={key} style={row}>
              <button
                type="button"
                aria-label={z.to ? t.expand(z.text) : t.collapse(z.text)}
                data-pa-klapp=""
                onClick={() => table.binding.set((x) => ({ closed: { ...x.closed, [key]: !x.closed[key] } }))}
              >
                {z.to ? '▸' : '▾'}
              </button>
              <span data-pa-oz="" className={classes.count}>
                {z.oz}
              </span>
              <span data-pa-text="" className={classes.strong}>
                {z.text}
              </span>
              <span data-pa-betrag="" className={classes.count}>
                <span className={classes.quiet}>{t.positions(z.count)}</span>
                <span data-pa-gp="">{z.sum === null ? '' : `${fmt(z.sum)} €`}</span>
              </span>
            </div>
          );
        }
        if (z.type !== 'position') return null;
        const cur = z.r === a.cur.r;
        const word = positionKindWord(z.p);
        return [
          // biome-ignore lint/a11y/useKeyWithClickEvents: the arrow keys move the cursor on the document (tasteZelle)
          <div
            key={z.key}
            role="treeitem"
            tabIndex={cur ? 0 : -1}
            aria-selected={cur}
            data-pa-position={z.key}
            data-pa-cur={cur ? '' : undefined}
            style={row}
            title={t.doubleClick}
            onClick={() => choose(table, z.r)}
            onDoubleClick={() => openText(table, z)}
          >
            <span data-pa-oz="" className={classes.count}>
              {z.oz}
            </span>
            <span data-pa-text="">
              {z.shortText || '—'}
              {word ? <span className={classes.quiet}> · {word}</span> : null}
            </span>
            <PaAddOnMarker table={table} p={z.p} />
            <Amount z={z} />
          </div>,
          <OpenLongText key={`${z.key}-lang`} z={z} a={a} />,
        ];
      })}
      {rows.some((z) => z.type === 'position') ? null : <p className={classes.quiet}>{t.noPositions}</p>}
    </div>
  );
}

/* ---------- Liste ---------- */

/** OZ und Kurztext, eine Zeile je Position, Titel als Zwischenzeilen; der Text steht in der Vorschau. */
export function PositionList({ table }: { table: LvTable }) {
  const { texts, classes } = useDesign();
  const t = texts.positionView;
  const { rows, view: a } = useLvTable(table);
  const wrap = useRef<HTMLDivElement>(null);
  useCursorVisible(wrap, a.cur.r);
  return (
    <div role="listbox" aria-label={t.views.liste} data-pa-liste="" ref={wrap} style={height}>
      {rows.map((z) => {
        if (z.type === 'titel') {
          return (
            <div key={z.key} role="presentation" data-pa-titel={z.key.slice(2)} style={row}>
              <span data-pa-oz="" className={classes.count}>
                {z.oz}
              </span>
              <span data-pa-text="" className={classes.strong}>
                {z.text}
              </span>
            </div>
          );
        }
        if (z.type !== 'position') return null;
        const cur = z.r === a.cur.r;
        return [
          // biome-ignore lint/a11y/useKeyWithClickEvents: the arrow keys move the cursor on the document (tasteZelle)
          <div
            key={z.key}
            role="option"
            tabIndex={cur ? 0 : -1}
            aria-selected={cur}
            data-pa-position={z.key}
            data-pa-cur={cur ? '' : undefined}
            style={row}
            title={t.doubleClick}
            onClick={() => choose(table, z.r)}
            onDoubleClick={() => openText(table, z)}
          >
            <span data-pa-oz="" className={classes.count}>
              {z.oz}
            </span>
            <span data-pa-text="">{z.shortText || '—'}</span>
            <PaAddOnMarker table={table} p={z.p} />
          </div>,
          <OpenLongText key={`${z.key}-lang`} z={z} a={a} />,
        ];
      })}
      {rows.some((z) => z.type === 'position') ? null : <p className={classes.quiet}>{t.noPositions}</p>}
    </div>
  );
}

/* ---------- Langtext ---------- */

export function LongTextEditor({ table, oz }: { table: LvTable; oz: string }) {
  const { ui, texts } = useDesign();
  const t = texts.positionView;
  const ed = useLvTable(table).view.editing;
  if (!ed) return null;
  return (
    <div data-pa-langtext-editor="">
      <textarea
        aria-label={t.editLongText(oz)}
        rows={Math.max(4, ed.value.split('\n').length + 1)}
        value={ed.value}
        // biome-ignore lint/a11y/noAutofocus: the editor was opened on purpose by a double-click
        autoFocus
        onChange={(e) => table.binding.set({ editing: { ...ed, value: e.target.value } })}
        onKeyDown={(e) => {
          if (e.key === 'Escape') table.cancelEdit();
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
            e.preventDefault();
            void table.commitEdit();
          }
        }}
      />
      <ui.Row kind="aktionen">
        <ui.Button kind="haupt" onClick={() => void table.commitEdit()}>
          {t.adopt}
        </ui.Button>
        <ui.Button onClick={() => table.cancelEdit()}>{t.discard}</ui.Button>
      </ui.Row>
    </div>
  );
}

/* ---------- Inhalt ---------- */

/** Positionen untereinander mit Langtext; ein Doppelklick bearbeitet ihn an Ort und Stelle. */
export function PositionContent({ table }: { table: LvTable }) {
  const { texts, classes } = useDesign();
  const t = texts.positionView;
  const { rows, view: a } = useLvTable(table);
  const wrap = useRef<HTMLDivElement>(null);
  useCursorVisible(wrap, a.cur.r);
  return (
    <div data-pa-inhalt="" ref={wrap} style={height}>
      {rows.map((z) => {
        if (z.type === 'titel') {
          return (
            <div key={z.key} data-pa-titel={z.key.slice(2)} style={row}>
              <span data-pa-oz="" className={classes.count}>
                {z.oz}
              </span>
              <span data-pa-text="" className={classes.strong}>
                {z.text}
              </span>
              <span className={classes.quiet}>
                {t.positions(z.count)}
                {z.sum === null ? '' : ` · ${fmt(z.sum)} €`}
              </span>
            </div>
          );
        }
        if (z.type !== 'position') return null;
        const cur = z.r === a.cur.r;
        const inEditor = a.editing?.key === z.key && a.editing.field === 'longText';
        const word = positionKindWord(z.p);
        return (
          // biome-ignore lint/a11y/useKeyWithClickEvents: the arrow keys move the cursor on the document (tasteZelle)
          <article
            key={z.key}
            data-pa-position={z.key}
            data-pa-cur={cur ? '' : undefined}
            aria-current={cur ? 'true' : undefined}
            onClick={() => choose(table, z.r)}
          >
            <header style={row}>
              <span data-pa-oz="" className={classes.count}>
                {z.oz}
              </span>
              <span data-pa-text="" className={classes.strong}>
                {z.shortText || '—'}
                {word ? <span className={classes.quiet}> · {word}</span> : null}
              </span>
              <PaAddOnMarker table={table} p={z.p} />
              <Amount z={z} />
            </header>
            {inEditor ? (
              <LongTextEditor table={table} oz={z.oz} />
            ) : (
              <div
                data-pa-langtext={z.longText ? '' : 'leer'}
                className={z.longText ? undefined : classes.quiet}
                title={t.doubleClick}
                onDoubleClick={() => {
                  choose(table, z.r);
                  table.startEdit(z.p, 'longText');
                }}
              >
                {z.longText || t.longTextEmpty}
              </div>
            )}
          </article>
        );
      })}
    </div>
  );
}

/* ---------- Gliederung ---------- */

/** Links die Titel; ein Klick springt zur ersten Position des Titels. */
export function PositionStructure({ table }: { table: LvTable }) {
  const { texts, classes } = useDesign();
  const t = texts.positionView;
  const { rows, view: a } = useLvTable(table);
  const all = usePositions();
  const title = rows.filter((z): z is LvTitleRow => z.type === 'titel');
  const curTitle = rows.find((z): z is LvPositionsRow => z.type === 'position' && z.r === a.cur.r)?.title;
  return (
    <nav aria-label={t.structure} data-pa-gliederung="">
      <ul>
        <li>
          <button type="button" onClick={() => choose(table, 0)}>
            {t.wholeLv}
          </button>
        </li>
        {title.map((z) => {
          const key = z.key.slice(2);
          return (
            <li key={z.key}>
              <button
                type="button"
                aria-current={curTitle === key ? 'true' : undefined}
                data-pa-gliederung-titel={key}
                onClick={() => {
                  const first = living(all)
                    .filter((p) => p.title === key)
                    .sort((x, y) => x.oz.localeCompare(y.oz, 'de', { numeric: true }))[0];
                  if (first) table.jumpTo(first.key);
                }}
              >
                <span className={classes.count}>{z.oz}</span> {z.text}
                <span className={classes.quiet}> · {z.count}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {title.length === 0 ? <p className={classes.quiet}>{t.noTitle}</p> : null}
    </nav>
  );
}

/* ---------- Vorschau ---------- */

/** Rechts die Cursorposition: der Langtext zum Schreiben (nach Doppelklick), dann das Positionsfenster. */
export function PositionPreview({ table }: { table: LvTable }) {
  const { texts, classes } = useDesign();
  const t = texts.positionView;
  const { view: a } = useLvTable(table);
  usePositions();
  const p = table.rows()[a.cur.r];
  const inEditor = !!p && a.editing?.key === p.key && a.editing.field === 'longText';
  return (
    <aside aria-label={t.preview} data-pa-vorschau="">
      {p ? (
        <>
          {inEditor ? <LongTextEditor table={table} oz={p.oz} /> : null}
          <PositionWindow
            p={p}
            onClose={() => placePositionView({ vorschau: false })}
            onEdit={(f) => table.startEdit(p, f)}
            onReset={(f) => useStore.getState().resetValue(p.key, f)}
          />
        </>
      ) : (
        <p className={classes.quiet}>{t.previewEmpty}</p>
      )}
    </aside>
  );
}

/* ---------- Referenz-LVs ---------- */

/** Was als Referenz geladen werden kann: das, was die Leser der App lesen (`referenzLvLesen`). */
const REFERENCE_FILES = '.x81,.x82,.x83,.x84,.x86,.X81,.X82,.X83,.X84,.X86,.xml,.gbn,.lvstudio,.lvprojekt,.json';

/** Die Referenzen mit ihren Positionen, live: Spuren aus dem Motor, Dateien aus dem Speicher. */
export function useResolvedReferences(): { all: ResolvedReference[]; loading: readonly string[]; notRemembered: readonly string[]; active: string | null } {
  const t = useDesign().texts.positionView;
  const project = useStore((s) => s.project);
  const stack = useStack((s) => s.stack);
  const activeTrack = useStack((s) => s.activeTrack);
  const ref = useReferences();
  const sources = useMemo(() => lvSources(stack, activeTrack, project, t.this), [stack, activeTrack, project, t.this]);
  const proposal = proposedSource(stack, activeTrack, sources);
  const all = useMemo(() => referencesResolve(ref.liste, sources, proposal, ref.inhalte), [ref.liste, sources, proposal, ref.inhalte]);
  return { all, loading: ref.ladend, notRemembered: ref.nichtGemerkt, active: ref.liste.aktiv };
}

function ReferenceAdd() {
  const { ui, texts, services } = useDesign();
  const t = texts.positionView;
  const project = useStore((s) => s.project);
  const stack = useStack((s) => s.stack);
  const activeTrack = useStack((s) => s.activeTrack);
  const ref = useReferences();
  const sources = useMemo(() => lvSources(stack, activeTrack, project, t.this), [stack, activeTrack, project, t.this]);
  const already = new Set(ref.liste.eintraege.flatMap((e) => (e.art === 'spur' ? [e.spur] : [])));
  const free = sources.filter((q) => !already.has(q.id));
  return (
    <ui.Row kind="aktionen" data={{ 'data-pa-referenz-dazu': '' }}>
      <ui.Button
        tip={t.referenceFileTip}
        kind="link"
        data={{ 'data-pa-referenz-datei': '' }}
        onClick={() =>
          services.chooseFile(REFERENCE_FILES, (f) => {
            void f
              .text()
              .then((text) => referenceFileAdd(f.name, text))
              .then((r) => services.reportMessage(r.ok ? t.referenceLoaded(r.namen.join(', '), r.gemerkt) : r.grund));
          })
        }
      >
        {t.referenceFile}
      </ui.Button>
      {free.length > 0 ? (
        <ui.Choice
          label={t.referenceFromProject}
          name="pa-referenz-dazu"
          list
          value=""
          options={[{ value: '', label: t.referenceFromProjectEmpty }, ...free.map((q) => ({ value: q.id, label: q.title }))]}
          onChoice={(v) => {
            if (v) referenceTrackAdd(v);
          }}
        />
      ) : null}
    </ui.Row>
  );
}

/** Kopf der gezeigten Referenz: woher sie kommt, umbenennen, entfernen, als Vorlage laden. */
function ReferenceHeader({ r, loading, notRemembered }: { r: ResolvedReference; loading: boolean; notRemembered: boolean }) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.positionView;
  const [rename, setRename] = useState<string | null>(null);
  const e = r.eintrag;
  const adopt = useStore((s) => (e.art === 'datei' ? adoptBlockFor(s, e.datei) !== null : false));
  const content = useReferences().inhalte[e.id];
  const provenance = e.art === 'datei' ? t.referenceFromFile(e.datei, e.format) : r.istDieses ? t.this : t.referenceTrack;
  return (
    <div data-pa-referenz-kopf={e.id}>
      {rename === null ? (
        <p>
          <span className={classes.strong}>{r.vorgeschlagen ? t.proposed(r.name) : r.name}</span>{' '}
          <span className={`${classes.quiet} ${classes.small}`}>· {provenance}</span>
        </p>
      ) : (
        <ui.Input
          label={t.referenceName}
          value={rename}
          fokus
          onChange={setRename}
          onDone={() => {
            renameReference(e.id, rename);
            setRename(null);
          }}
        />
      )}
      <ui.Row kind="aktionen">
        <ui.Button kind="link" data={{ 'data-pa-referenz-umbenennen': e.id }} pressed={rename !== null} onClick={() => setRename(rename === null ? r.name : null)}>
          {t.renameReference}
        </ui.Button>
        <ui.Button
          kind="link"
          data={{ 'data-pa-referenz-entfernen': e.id }}
          label={`${r.name}: ${t.removeReference}`}
          onClick={() => {
            if (services.confirm && !services.confirm(t.referenceRemoveQuestion(r.name))) return;
            removeReference(e.id);
          }}
        >
          {t.removeReference}
        </ui.Button>
        {e.art === 'datei' && content?.gaebText && !adopt ? (
          <ui.Button
            kind="link"
            tip={t.asTemplateTip}
            data={{ 'data-pa-referenz-vorlage': e.id }}
            onClick={() => {
              const text = content.gaebText ?? '';
              void useStore
                .getState()
                .importGaebFile({ name: e.datei, text }, 'vorlage')
                .then((x) => services.reportMessage(x.ok ? (x.text ?? t.asTemplatePresent) : x.grund));
            }}
          >
            {t.asTemplate}
          </ui.Button>
        ) : null}
      </ui.Row>
      {adopt ? (
        <p className={`${classes.quiet} ${classes.small}`} title={t.asTemplatePresentTip}>
          {t.asTemplatePresent}
        </p>
      ) : null}
      {/* Read only, in a word; why and how old it is in the tooltip (NF8b). */}
      <p className={`${classes.quiet} ${classes.small}`} data-pa-referenz-nur-lesen="" title={r.istDieses || e.art === 'datei' ? t.readOnly : `${t.readOnly} ${t.stateHint}`}>
        {t.onlyReadShort}
      </p>
      {r.problem?.art === 'unlesbar' ? <p className={classes.warning}>▲ {t.unreadable(r.problem.grund)}</p> : null}
      {r.problem?.art === 'spur-fehlt' ? <p className={classes.warning}>▲ {t.referenceTrackMissing}</p> : null}
      {r.problem?.art === 'inhalt-fehlt' ? (
        <p className={loading ? classes.quiet : classes.warning} title={loading ? undefined : t.referenceContentMissingTip}>
          {loading ? t.referenceLoads : `▲ ${t.referenceContentMissing}`}
        </p>
      ) : null}
      {notRemembered ? (
        <p className={classes.warning} title={t.referenceNotRememberedTip}>
          ▲ {t.referenceNotRemembered}
        </p>
      ) : null}
      {e.art === 'datei' && e.hinweise.length > 0 ? (
        <ui.Expand title={t.referenceHints(e.hinweise.length)}>
          <ul>
            {e.hinweise.map((h) => (
              <li key={h}>{h}</li>
            ))}
          </ul>
        </ui.Expand>
      ) : null}
    </div>
  );
}

/**
 * Die Referenz-LVs neben dem eigenen, nur zum Lesen: oben (daneben) oder
 * links (im eigenen Fenster) die Liste wie Reiter im Explorer, rechts bzw. darunter der Inhalt der
 * gewählten. Positionen mit derselben OZ werden mit dem offenen LV verglichen; „abweichend“ sagt was.
 * Jede Zeile lässt sich anheften wie eine eigene Position — der Zettel trägt den Namen der Referenz.
 */
export function SecondWindow({ table, inWindow = false }: { table: LvTable; inWindow?: boolean }) {
  const { texts, classes } = useDesign();
  const t = texts.positionView;
  const project = useStore((s) => s.project);
  const activeTrack = useStack((s) => s.activeTrack);
  const { view: a } = useLvTable(table);
  const { all, loading, notRemembered, active } = useResolvedReferences();
  const r = all.find((x) => x.eintrag.id === active) ?? all[0] ?? null;
  const open = project?.positions ?? [];
  const sorted = r ? living(r.positionen).sort((x, y) => x.oz.localeCompare(y.oz, 'de', { numeric: true })) : [];
  let titleBefore: string | null = null;
  const tab = (
    <div role="tablist" aria-label={t.references} aria-orientation={inWindow ? 'vertical' : 'horizontal'} data-pa-referenz-liste={inWindow ? 'links' : 'oben'}
      style={{ display: 'flex', flexDirection: inWindow ? 'column' : 'row', flexWrap: 'wrap', gap: 4, alignItems: inWindow ? 'stretch' : 'center' }}>
      {all.map((x) => {
        const chosen = x.eintrag.id === r?.eintrag.id;
        return (
          <button
            key={x.eintrag.id}
            type="button"
            role="tab"
            aria-selected={chosen}
            data-pa-referenz-reiter={x.eintrag.id}
            data-pa-symbol="referenz"
            title={x.eintrag.art === 'datei' ? t.referenceFromFile(x.eintrag.datei, x.eintrag.format) : x.istDieses ? t.this : t.referenceTrack}
            style={{ fontWeight: chosen ? 700 : undefined, textAlign: 'left' }}
            onClick={() => chooseReference(x.eintrag.id)}
          >
            {chosen ? '▸ ' : ''}
            {x.name}
            {x.problem ? <span aria-hidden="true"> ▲</span> : null}
          </button>
        );
      })}
    </div>
  );
  return (
    <section aria-label={inWindow ? t.referenceWindowTitle : t.second} data-pa-zweites={r?.eintrag.id ?? ''} data-pa-zweites-ort={inWindow ? 'fenster' : 'daneben'}>
      {inWindow ? (
        <p role="note" data-pa-referenz-band="" className={classes.strong} style={{ margin: '0 0 8px', padding: '6px 0', borderBottom: '2px solid currentColor' }}>
          {t.referenceBand}
          {r ? ` — ${r.name}` : ''}
        </p>
      ) : null}
      <button
        type="button"
        data-pa-zweites-ort-knopf={inWindow ? 'daneben' : 'fenster'}
        data-pa-symbol={inWindow ? 'daneben' : 'fenster'}
        aria-label={inWindow ? t.secondBeside : t.secondInWindow}
        title={inWindow ? t.secondBeside : t.secondInWindowTip}
        onClick={() => {
          if (!inWindow) windowInClick(REFERENCE_WINDOW);
          placePositionView({ zweitesImFenster: !inWindow });
        }}
      >
        <svg data-pa-zeichen="" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
          <path d={inWindow ? 'M2 4h7v12H2z M11 4h7v12h-7z' : 'M2 5h8v7H2z M12 5h6v7h-6z M5 15h2 M14 15h2'} />
        </svg>
      </button>
      <div style={{ display: 'grid', gridTemplateColumns: inWindow ? 'minmax(160px, 240px) minmax(0, 1fr)' : 'minmax(0, 1fr)', gap: 12, alignItems: 'start' }}>
        <div data-pa-referenz-navigation="">
          {tab}
          <ReferenceAdd />
        </div>
        <div role="tabpanel" aria-label={r?.name ?? t.references} data-pa-referenz-inhalt={r?.eintrag.id ?? ''} style={{ minWidth: 0 }}>
          {r ? (
            <ReferenceHeader key={r.eintrag.id} r={r} loading={loading.includes(r.eintrag.id)} notRemembered={notRemembered.includes(r.eintrag.id)} />
          ) : (
            <p className={classes.quiet}>{t.referenceNo}</p>
          )}
          <div data-pa-zweites-liste="" style={{ ...height, maxHeight: inWindow ? undefined : '75vh', overflow: 'auto' }}>
            {r
              ? sorted.flatMap((p) => {
                  const parts: ReactNode[] = [];
                  if (p.title !== titleBefore) {
                    titleBefore = p.title;
                    const tt = r.titelListe.find((x) => x.key === p.title);
                    parts.push(
                      <div key={`t-${p.key}`} data-pa-titel={p.title} style={row}>
                        <span data-pa-oz="" className={classes.count}>
                          {p.oz.split('.').slice(0, -1).join('.') || tt?.key || p.title}
                        </span>
                        <span data-pa-text="" className={classes.strong}>
                          {tt?.name ?? ''}
                        </span>
                      </div>,
                    );
                  }
                  const v = r.istDieses ? null : comparisonsWithOpen(p, open);
                  // A file without a quantity says so (gaeb: `missingQuantity`), never 0.
                  const quantity = quantityMissing(p) ? null : quantityOf(p);
                  parts.push(
                    <div key={p.key} data-pa-position={p.key} data-pa-vergleich={v?.art} style={row}>
                      <span data-pa-oz="" className={classes.count}>
                        {p.oz}
                      </span>
                      <span data-pa-text="">{shortTextOf(p) || '—'}</span>
                      <PinButton p={p} quelle={r.istDieses ? ownSource(activeTrack) : r.anheftQuelle} sourceTitle={r.istDieses ? undefined : r.name} />
                      {v && v.art !== 'gleich' ? (
                        <span className={v.art === 'abweichend' ? classes.warning : classes.strong} data-pa-abweichung="">
                          {v.art === 'abweichend' ? t.deviating(v.was.join(', ')) : t.onlyThere}
                        </span>
                      ) : v ? (
                        <span className={classes.quiet}>{t.same}</span>
                      ) : null}
                      <span data-pa-betrag="" className={classes.count}>
                        <span>{quantity === null ? <i className={classes.warning}>{t.missing}</i> : `${ZAHL3.format(quantity)} ${p.unit}`}</span>
                        <span>{p.unitPrice === null ? <i className={classes.quiet}>{t.withoutPrice}</i> : `${fmt(p.unitPrice)} €`}</span>
                      </span>
                    </div>,
                  );
                  if (longTextOpen(p, { allLong: a.allLong, open: {} })) {
                    parts.push(
                      <div key={`l-${p.key}`} data-pa-langtext="">
                        {plainText(longTextOf(p), { positions: sorted }) || t.longTextEmpty}
                      </div>,
                    );
                  }
                  return parts;
                })
              : null}
          </div>
        </div>
      </div>
    </section>
  );
}

const REFERENCE_WINDOW = 'lvs-referenz';

/**
 * Das zweite LV im eigenen Browserfenster (Referenz, nur lesen): dasselbe Fenster mit Portal wie die
 * Zettel (`useOwnWindow`), mit einem Band „Referenz · nur lesen“ oben. Schließt jemand das
 * Fenster, steht das zweite LV wieder neben der Tabelle; sperrt der Browser es, ebenso, mit Meldung.
 */
export function ReferenceWindow({ table }: { table: LvTable }) {
  const { texts, services } = useDesign();
  const t = texts.positionView;
  const w = usePositionView();
  const anchor = useRef<HTMLSpanElement | null>(null);
  const target = useOwnWindow(
    w.zweites && w.zweitesImFenster === true,
    t.referenceWindowTitle,
    () => {
      placePositionView({ zweitesImFenster: false });
      services.reportMessage(t.referenceLocked);
    },
    anchor,
    REFERENCE_WINDOW,
    () => placePositionView({ zweitesImFenster: false }),
  );
  return (
    <span ref={anchor} hidden data-pa-referenz-anker="">
      {target ? createPortal(<div style={{ padding: 12 }}><SecondWindow table={table} inWindow /></div>, target) : null}
    </span>
  );
}

/* ---------- Ganze Ansicht ---------- */

/**
 * Leiste, Gliederung, die gewählte Ansicht und Vorschau. Das Layout legt das um die Stelle, an der
 * heute sein Raster steht, und gibt das Raster als `raster` mit. Die Aufteilung (Spalten) steht
 * hier, damit sie in jedem Layout gleich ist; Rahmen, Farben und Schrift setzt das Layout.
 */
export function PositionView({
  table,
  grid,
  bar = true,
  regions = true,
}: {
  table: LvTable;
  grid: ReactNode;
  bar?: boolean;
  /**
   * The side regions (Gliederung, Vorschau, the second LV and its window) are mounted when chosen.
   * The frame passes false: its bar has no buttons for them, so none may open there.
   */
  regions?: boolean;
}) {
  const chosen = usePositionView();
  const w = regions ? chosen : { ...chosen, gliederung: false, vorschau: false, zweites: false };
  const pinned = usePinned();
  const slip = pinned.art === 'rand' ? pinned.zettel.length : 0;
  const empty = useStore((s) => living(s.project?.positions ?? []).length === 0);
  // No LV yet: the layout's own empty state (import, demo) stays what is seen.
  if (empty) return <>{grid}</>;
  const columns = [
    w.gliederung ? 'minmax(160px, 220px)' : '',
    'minmax(0, 1fr)',
    w.zweites && !w.zweitesImFenster ? 'minmax(0, 1fr)' : '',
    w.vorschau ? 'minmax(280px, 38%)' : '',
    slip > 0 ? 'minmax(220px, 300px)' : '',
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div data-positionsansicht={w.sicht} style={{ '--pa-zeile': `${PA_ROW_PX}px` } as CSSProperties}>
      {bar ? <PositionViewButtons table={table} groups={regions ? POSITION_VIEW_GROUPS : ['sichten', 'langtexte', 'zettel']} /> : null}
      <div data-pa-bereiche="" style={{ display: 'grid', gridTemplateColumns: columns, alignItems: 'start', minWidth: 0 }}>
        {w.gliederung ? <PositionStructure table={table} /> : null}
        <div data-pa-haupt="" style={{ minWidth: 0 }}>
          {w.sicht === 'baum' ? (
            <PositionTree table={table} />
          ) : w.sicht === 'liste' ? (
            <PositionList table={table} />
          ) : w.sicht === 'inhalt' ? (
            <PositionContent table={table} />
          ) : (
            grid
          )}
        </div>
        {w.zweites && !w.zweitesImFenster ? <SecondWindow table={table} /> : null}
        {w.zweites ? <ReferenceWindow table={table} /> : null}
        {w.vorschau ? <PositionPreview table={table} /> : null}
        <PositionPinned table={table} />
      </div>
    </div>
  );
}
