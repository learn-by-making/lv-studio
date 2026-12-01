/**
 * Angeheftete Positionstexte als Zettel, ein gemeinsamer Teil (0055): am Rand,
 * frei über dem Bildschirm (am Kopf ziehen, an der Ecke größer ziehen, „anordnen" legt sie ins
 * Raster) oder im eigenen Fenster, das auf einen zweiten Bildschirm gezogen werden kann.
 *
 * Das eigene Fenster ist kein zweites Programm: `window.open` gibt ein leeres Fenster, und React
 * zeichnet per Portal hinein. Motor, Gestaltung und Texte bleiben dieselben, eine Änderung im LV
 * steht sofort auch dort; die Stile des Layouts werden beim Öffnen mitgenommen. Im Fenster stehen
 * die Texte als Karten, Tabelle oder Liste, als **Original** (eine Änderung ist eine Änderung im
 * LV, über den Schreibweg der Tabelle, mit Begründung) oder als **Kopie** (eingefroren, frei zu
 * bearbeiten, das LV bleibt). „In allen ändern" setzt dieselbe Änderung in alle Texte, mit
 * Vorschau (`textAendern`); „Tabelle kopieren" gibt Excel Zellen, ein Langtext bleibt eine Zelle.
 *
 * Die Knöpfe sind Symbole mit Tooltip wie die Ansichtsknöpfe (`data-pa-symbol`); das Layout
 * gestaltet sie in seinem CSS.
 */
import { lvSources, type TextChange, textChange, adoptBlockFor, useStack, useStore } from '@lv-studio/app-state';
import { longTextOf, type Position, shortTextOf } from '@lv-studio/lv-model';
import { type CSSProperties, type ReactNode, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  detachAll,
  asTablesText,
  pinAll,
  WINDOW_VIEWS,
  isPinned,
  discardCopy,
  putSlip,
  detach,
  writeCopy,
  placeWindowView,
  placeSlipKind,
  placeSlipMode,
  usePinned,
  SLIP_KINDS,
  type Slip,
  type SlipMode,
  slipArrange,
  slipId,
} from './pinned.js';
import { useDesign } from './design.js';
import { type LvTable, useLvTable } from './lv-table.js';
import { LongTextEditor } from './position-view.js';
import { useReferences } from './references.js';

/* ---------- Zeichen ---------- */

const PATHS = {
  anheften: 'M7.5 3h5l-1 5 3 3h-9l3-3z M10 11v6',
  rand: 'M3 4h14v12H3z M13 4v12',
  schwebend: 'M3 7h9v9H3z M8 3h9v9h-5',
  fenster: 'M2 5h8v7H2z M12 5h6v7h-6z M5 15h2 M14 15h2',
  anordnen: 'M3 3h6v6H3z M11 3h6v6h-6z M3 11h6v6H3z M11 11h6v6h-6z',
  alleLoesen: 'M7.5 3h5l-1 5 3 3h-9l3-3z M10 11v6 M3 3l14 14',
  kopieren: 'M7 7h9v10H7z M4 4h9v3 M4 4v10h3',
  zurPosition: 'M4 10h11 M11 6l4 4-4 4',
  loesen: 'M5 5l10 10 M15 5L5 15',
  karten: 'M3 3h6v6H3z M11 3h6v6h-6z M3 11h6v6H3z M11 11h6v6h-6z',
  tabelle: 'M3 4h14v12H3z M3 8h14 M3 12h14 M7 4v12 M11 4v12',
  liste: 'M3 5h2 M7 5h10 M3 10h2 M7 10h10 M3 15h2 M7 15h10',
  original: 'M4 3h8l4 4v10H4z M12 3v4h4',
  kopie: 'M7 6h9v11H7z M4 3h9v3 M4 3v11h3',
  spalte: 'M3 4h14v12H3z M8 4v12 M12 4v12 M8.6 4h2.8v12H8.6z',
  aendern: 'M4 16l1-4 8-8 3 3-8 8z M11 6l3 3',
  verwerfen: 'M4 6h12 M8 6V4h4v2 M6 6l1 10h6l1-10',
  uebernehmen: 'M10 3v10 M6 9l4 4 4-4 M4 17h12',
} as const;

type SignName = keyof typeof PATHS;

export function SlipSign({ what }: { what: SignName }) {
  return (
    <svg data-pa-zeichen="" viewBox="0 0 20 20" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5">
      <path d={PATHS[what]} />
    </svg>
  );
}

/** Ein Symbolknopf: der Name für Screenreader, der Tooltip sagt beim Darüberfahren, was passiert. */
function SymbolButton({
  what,
  name,
  tip,
  pressed,
  aus: from,
  data,
  onClick,
}: {
  what: SignName;
  name: string;
  tip?: string;
  pressed?: boolean;
  aus?: boolean;
  data?: Record<string, string>;
  onClick: () => void;
}) {
  return (
    <button type="button" data-pa-symbol={what} aria-label={name} title={tip ?? name} aria-pressed={pressed} disabled={from} onClick={onClick} {...data}>
      <SlipSign what={what} />
    </button>
  );
}

const WINDOW_NAME = 'lvs-zettel';
const WINDOW_DIMENSIONS = 'popup,width=1100,height=780';

/**
 * Open the window right in the click: a browser lets a page open a window only while a click is
 * fresh. The effect that fills it later finds it again by its name.
 */
export function windowInClick(name: string = WINDOW_NAME): void {
  try {
    window.open('', name, WINDOW_DIMENSIONS);
  } catch {
    /* blocked: the effect reports it and the pins stay at the side */
  }
}

/** Die Quelle eines Zettels aus dem offenen LV: die Spur, damit er nach einem Spurwechsel bei seinem LV bleibt. */
export const ownSource = (activeTrack: string | null): string => activeTrack ?? 'dieses';

/** Der Anheft-Knopf an einer Position (Positionsfenster, zweites Fenster). */
export function PinButton({ p, quelle: source, sourceTitle }: { p: Position; quelle?: string; sourceTitle?: string }) {
  const t = useDesign().texts.positionView;
  const activeTrack = useStack((s) => s.activeTrack);
  const a = usePinned();
  const q = source ?? ownSource(activeTrack);
  return (
    <SymbolButton
      what="anheften"
      name={sourceTitle ? t.pinFrom(p.oz, sourceTitle) : t.pinOf(p.oz)}
      tip={t.pinTip}
      pressed={isPinned(a, p.key, q)}
      data={{ 'data-anheften': p.key }}
      onClick={() => pinAll([p.key], q)}
    />
  );
}

/**
 * Die Zettel-Gruppe der Ansichtsleiste: die Auswahl (oder die gewählte Zeile) anheften — mehrere
 * öffnen das eigene Fenster —, wo die Zettel stehen, anordnen, alle lösen.
 */
export function SlipButtons({ table }: { table?: LvTable }) {
  const t = useDesign().texts.positionView;
  const a = usePinned();
  const activeTrack = useStack((s) => s.activeTrack);
  return (
    <div role="group" aria-label={t.slip} data-pa-gruppe="zettel">
      {table ? <PinSelection table={table} quelle={ownSource(activeTrack)} /> : null}
      {SLIP_KINDS.map((kind) => (
        <SymbolButton key={kind} what={kind} name={t.slipKinds[kind]} tip={t.slipTips[kind]} pressed={a.art === kind} data={{ 'data-pa-zettel-art': kind }}
          onClick={() => {
            if (kind === 'fenster' && a.zettel.length > 0) windowInClick();
            placeSlipKind(kind);
          }}
        />
      ))}
      {a.art === 'schwebend' && a.zettel.length > 1 ? <SymbolButton what="anordnen" name={t.arrange} tip={t.arrangeTip} onClick={() => slipArrange(freeArea())} /> : null}
      {a.zettel.length > 0 ? <SymbolButton what="alleLoesen" name={t.detachAll} tip={t.allDetachTip} onClick={detachAll} /> : null}
    </div>
  );
}

function PinSelection({ table, quelle: source }: { table: LvTable; quelle: string }) {
  const t = useDesign().texts.positionView;
  const { view: x } = useLvTable(table);
  const a = usePinned();
  const cursor = table.rows()[x.cur.r];
  const keys = x.sel.length > 0 ? x.sel : cursor ? [cursor.key] : [];
  const all = keys.length > 0 && keys.every((k) => isPinned(a, k, source));
  return (
    <SymbolButton
      what="anheften"
      name={x.sel.length > 1 ? t.pinSelection(x.sel.length) : t.pinCursor}
      tip={t.pinCursorTip}
      aus={keys.length === 0}
      pressed={all}
      data={{ 'data-pa-anheften-cursor': '' }}
      onClick={() => {
        if (keys.length > 1) windowInClick();
        pinAll(keys, source);
      }}
    />
  );
}

/** Die Fläche für „anordnen": rechts zwei Drittel des Fensters, unter der Kopfzeile. */
function freeArea(): { x: number; y: number; w: number; h: number } {
  const w = typeof window === 'undefined' ? 1280 : window.innerWidth;
  const h = typeof window === 'undefined' ? 800 : window.innerHeight;
  return { x: Math.round(w / 3), y: 120, w: Math.round((w * 2) / 3) - 16, h: h - 136 };
}

/* ---------- Zettel lesen ---------- */

interface ReadSlip {
  z: Slip;
  p: Position | null;
  /** Titel des LV, wenn es nicht das offene ist (eine andere Spur, eine Referenz): dann nur lesen. */
  aus: string | null;
  /** Aus einer als Datei geladenen Referenz: ihr Dateiname (für „zum Übernehmen markieren“). */
  datei: string | null;
  oz: string;
  kurz: string;
  lang: string;
}

/**
 * Die Zettel mit ihren Positionen, live aus dem Motor; andere Spuren nur, wenn ein Zettel daraus ist.
 * Ein Zettel aus einer geladenen Referenz (`ref:<id>`) liest deren Positionen und trägt ihren Namen;
 * einer aus einer Spur den Namen, den die Referenz dafür hat, sonst den der Spur.
 */
function useReadSlip(): ReadSlip[] {
  const { zettel: slip, modus: mode } = usePinned();
  const project = useStore((s) => s.project);
  const stack = useStack((s) => s.stack);
  const activeTrack = useStack((s) => s.activeTrack);
  const ref = useReferences();
  const t = useDesign().texts.positionView;
  const own = ownSource(activeTrack);
  const foreign = slip.some((z) => z.quelle !== own && z.quelle !== 'dieses' && !z.quelle.startsWith('ref:'));
  const sources = useMemo(() => (foreign ? lvSources(stack, activeTrack, project, t.this) : []), [foreign, stack, activeTrack, project, t.this]);
  return slip.map((z) => {
    const k = mode === 'kopie' ? z.kopie : undefined;
    if (z.quelle.startsWith('ref:')) {
      const id = z.quelle.slice(4);
      const e = ref.liste.eintraege.find((x) => x.id === id);
      const p = ref.inhalte[id]?.positionen.find((x) => x.key === z.key && !x.flags.isRemoved) ?? null;
      return {
        z,
        p,
        aus: e?.name ?? t.referenceRemoved,
        datei: e?.art === 'datei' ? e.datei : null,
        oz: k?.oz ?? p?.oz ?? '',
        kurz: k?.kurz ?? (p ? shortTextOf(p) : ''),
        lang: k?.lang ?? (p ? longTextOf(p) : ''),
      };
    }
    const isOwn = z.quelle === own || z.quelle === 'dieses';
    const q = isOwn ? null : sources.find((x) => x.id === z.quelle);
    const p = (isOwn ? project?.positions : q?.positions)?.find((x) => x.key === z.key && !x.flags.isRemoved) ?? null;
    const ownName = isOwn ? null : ref.liste.eintraege.find((x) => x.art === 'spur' && x.spur === z.quelle)?.name;
    return {
      z,
      p,
      aus: isOwn ? null : (ownName ?? q?.title ?? null),
      datei: null,
      oz: k?.oz ?? p?.oz ?? '',
      kurz: k?.kurz ?? (p ? shortTextOf(p) : ''),
      lang: k?.lang ?? (p ? longTextOf(p) : ''),
    };
  });
}

/* ---------- Ein Zettel ---------- */

function SlipText({ g, table, mode }: { g: ReadSlip; table: LvTable; mode: SlipMode }) {
  const { texts, classes } = useDesign();
  const t = texts.positionView;
  const ed = useLvTable(table).view.editing;
  // A pin from another LV (a reference) is only read, also as a copy.
  if (mode === 'kopie' && g.z.kopie && !g.aus)
    return (
      <textarea
        data-pa-zettel-kopie=""
        aria-label={t.editLongText(g.oz)}
        value={g.lang}
        rows={Math.max(4, Math.min(16, g.lang.split('\n').length + 1))}
        onChange={(e) => writeCopy(slipId(g.z), e.target.value)}
      />
    );
  const p = g.p;
  if (p && !g.aus && ed?.key === p.key && ed.field === 'longText') return <LongTextEditor table={table} oz={p.oz} />;
  return (
    <div
      data-pa-zettel-text=""
      title={p && !g.aus && mode === 'original' ? t.editTip : undefined}
      onDoubleClick={() => {
        if (p && !g.aus && mode === 'original') table.startEdit(p, 'longText');
      }}
    >
      {g.lang || <i className={classes.quiet}>{t.longTextEmpty}</i>}
    </div>
  );
}

function SlipCard({
  g,
  table,
  mode,
  header,
  style,
}: {
  g: ReadSlip;
  table: LvTable;
  mode: SlipMode;
  header?: (content: ReactNode) => ReactNode;
  style?: CSSProperties;
}) {
  const { ui, texts, classes } = useDesign();
  const t = texts.positionView;
  const [copied, setCopied] = useState(false);
  const { z, p } = g;
  if (!p && !(mode === 'kopie' && z.kopie))
    return (
      <article data-pa-zettel="weg" style={style}>
        <p className={classes.quiet}>{t.givesEsNot}</p>
        <ui.Button kind="link" onClick={() => detach(z.key, z.quelle)}>
          {t.detach}
        </ui.Button>
      </article>
    );
  const title = (
    <header data-pa-zettel-kopf="">
      <span className={classes.count}>{g.oz}</span> <span className={classes.strong}>{g.kurz || '—'}</span>
      {g.aus ? (
        <span data-pa-zettel-herkunft="" className={`${classes.quiet} ${classes.small}`}>
          {' '}
          {t.fromLv(g.aus)} · {t.onlyReadShort}
        </span>
      ) : null}
      {mode === 'kopie' && z.kopie ? <span className={`${classes.quiet} ${classes.small}`}> · {t.copyFrom(z.kopie.am)}</span> : null}
    </header>
  );
  return (
    <article data-pa-zettel={slipId(z)} data-pa-zettel-modus={mode} aria-label={`${g.oz} ${g.kurz}`} style={style}>
      {header ? header(title) : title}
      <SlipText g={g} table={table} mode={mode} />
      <div data-pa-zettel-knoepfe="">
        <SymbolButton
          what="kopieren"
          name={copied ? t.copied : t.copyOf(g.oz)}
          pressed={copied}
          onClick={() => {
            void navigator.clipboard?.writeText(g.lang).then(() => setCopied(true));
          }}
        />
        {g.aus || !p ? null : <SymbolButton what="zurPosition" name={t.toPositionOf(g.oz)} onClick={() => table.jumpTo(p.key)} />}
        {g.datei && p ? <AdoptButton datei={g.datei} p={p} /> : null}
        <SymbolButton what="loesen" name={t.detachOf(g.oz)} onClick={() => detach(z.key, z.quelle)} />
      </div>
    </article>
  );
}

/**
 * Eine Position einer als Datei geladenen Referenz zum Übernehmen markieren — nur über den Weg, den
 * es dafür gibt: den Baustein „Übernehmen und bewerten“, der diese Datei hält (`vorlageMarkieren`),
 * danach der Lauf; ins LV schreibt nur der Kern. Hält kein solcher Baustein die Datei, kein Knopf.
 */
function AdoptButton({ datei: file, p }: { datei: string; p: Position }) {
  const { texts, services } = useDesign();
  const t = texts.positionView;
  // `undefined`: no block holds the file; `null`: not marked yet.
  const marker = useStore((s) => {
    const b = adoptBlockFor(s, file);
    return b ? b.markiert(p.key) : undefined;
  });
  if (marker === undefined) return null;
  const on = marker === 'uebernehmen';
  return (
    <SymbolButton
      what="uebernehmen"
      name={t.adoptOf(p.oz)}
      tip={t.adoptTip}
      pressed={on}
      data={{ 'data-pa-zettel-uebernehmen': p.key }}
      onClick={() => {
        const s = useStore.getState();
        const b = adoptBlockFor(s, file);
        if (!b) return;
        const r = s.templateMark(b.instanceId, file, p.key, on ? null : 'uebernehmen');
        if (!r.ok) services.reportMessage(r.grund);
        void services.recalculate();
      }}
    />
  );
}

/* ---------- Frei verschiebbar ---------- */

const START_W = 320;
const START_H = 240;

/** `r`: the how-many-th pin (the newest is the highest), so a new box lands offset on top of the others. */
function FloatingSlip({ g, r, table, mode }: { g: ReadSlip; r: number; table: LvTable; mode: SlipMode }) {
  const t = useDesign().texts.positionView;
  const width = typeof window === 'undefined' ? 1280 : window.innerWidth;
  const id = slipId(g.z);
  const offset = (r % 10) * 28;
  const remembered = { x: g.z.x ?? Math.max(0, width - START_W - 24 - offset), y: g.z.y ?? 140 + offset, w: g.z.w ?? START_W, h: g.z.h ?? START_H };
  const [layer, setLayer] = useState(remembered);
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  const ref = useRef<HTMLDivElement | null>(null);
  // „anordnen" moved it: take the stored place.
  // biome-ignore lint/correctness/useExhaustiveDependencies: follows the stored values only
  useEffect(() => setLayer(remembered), [g.z.x, g.z.y, g.z.w, g.z.h]);
  // A new box keeps the place it was given, also when more are pinned after it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the box first appears
  useEffect(() => {
    if (g.z.x === undefined) putSlip(id, remembered);
  }, []);
  const limited = (x: number, y: number) => ({
    x: Math.min(Math.max(0, x), Math.max(0, (typeof window === 'undefined' ? 1280 : window.innerWidth) - 80)),
    y: Math.min(Math.max(0, y), Math.max(0, (typeof window === 'undefined' ? 800 : window.innerHeight) - 40)),
  });
  return (
    <div
      ref={ref}
      data-pa-zettel-lage="schwebend"
      style={{ position: 'fixed', left: layer.x, top: layer.y, width: layer.w, height: layer.h, zIndex: 40 + r, resize: 'both', overflow: 'auto', display: 'flex' }}
      onPointerUp={() => {
        const el = ref.current;
        if (!el || drag.current) return;
        if (el.offsetWidth !== layer.w || el.offsetHeight !== layer.h) putSlip(id, { w: el.offsetWidth, h: el.offsetHeight });
      }}
    >
      <SlipCard
        g={g}
        table={table}
        mode={mode}
        style={{ flex: '1 1 auto', minWidth: 0, overflow: 'auto' }}
        header={(content) => (
          <div
            data-pa-zettel-griff=""
            title={t.move(g.oz)}
            style={{ cursor: 'move', touchAction: 'none' }}
            onPointerDown={(e) => {
              if ((e.target as HTMLElement).closest('button')) return;
              drag.current = { dx: e.clientX - layer.x, dy: e.clientY - layer.y };
              (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
            }}
            onPointerMove={(e) => {
              const z = drag.current;
              if (z) setLayer((l) => ({ ...l, ...limited(e.clientX - z.dx, e.clientY - z.dy) }));
            }}
            onPointerUp={() => {
              if (!drag.current) return;
              drag.current = null;
              putSlip(id, { x: layer.x, y: layer.y, w: layer.w, h: layer.h });
            }}
          >
            {content}
          </div>
        )}
      />
    </div>
  );
}

/* ---------- Eigenes Fenster ---------- */

/**
 * Ein leeres Fenster, in das die Zettel per Portal gezeichnet werden. Es bekommt die Attribute von
 * `<html>` (Layout, Thema) und die Stile dieses Fensters; schließt es jemand, stehen die Zettel
 * wieder am Rand (`geschlossen`). Schließt das Hauptfenster, schließt es mit. Auch das Referenz-LV
 * nutzt es, unter eigenem Fensternamen.
 */
export function useOwnWindow(
  on: boolean,
  title: string,
  locked: () => void,
  anchor: { current: HTMLElement | null },
  name: string = WINDOW_NAME,
  closed: () => void = () => placeSlipKind('rand'),
): HTMLElement | null {
  const [target, setTarget] = useState<HTMLElement | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: opens and closes with `an` only
  useEffect(() => {
    if (!on || typeof window === 'undefined') return;
    const w = window.open('', name, WINDOW_DIMENSIONS);
    if (!w) {
      locked();
      return;
    }
    const d = w.document;
    for (const at of Array.from(document.documentElement.attributes)) d.documentElement.setAttribute(at.name, at.value);
    d.head.replaceChildren(...Array.from(document.head.querySelectorAll('style, link[rel="stylesheet"]')).map((n) => d.importNode(n, true)));
    const meta = d.createElement('meta');
    meta.setAttribute('charset', 'utf-8');
    d.head.prepend(meta);
    // After the head is replaced: setting it before lost the <title> with the old head.
    d.title = title;
    d.body.className = document.body.className;
    const colour = getComputedStyle(anchor.current?.parentElement ?? document.body);
    d.body.style.margin = '0';
    // The layout's colours and type often hang on its root element (`.xl`, `.kl` …), not on :root:
    // the chain of classes around the anchor is rebuilt, its own layout (grid, height) neutralised.
    let outside: HTMLElement = d.body;
    const chain: Element[] = [];
    for (let e = anchor.current?.parentElement ?? null; e && e !== document.body; e = e.parentElement) chain.unshift(e);
    for (const e of chain) {
      const div = d.createElement('div');
      if (e.className && typeof e.className === 'string') div.className = e.className;
      for (const at of Array.from(e.attributes)) if (at.name.startsWith('data-') && !at.name.startsWith('data-pa-')) div.setAttribute(at.name, at.value);
      div.style.cssText = 'display:block;position:static;height:auto;min-height:0;width:auto;overflow:visible;padding:0;margin:0;border:0;';
      outside.appendChild(div);
      outside = div;
    }
    const root = d.createElement('div');
    root.setAttribute('data-pa-zettel-fenster', '');
    root.style.cssText = `min-height:100vh;background:${colour.backgroundColor};color:${colour.color};font-family:${colour.fontFamily};`;
    outside.appendChild(root);
    if (chain.length === 0) d.body.replaceChildren(root);
    setTarget(root);
    let self = false;
    const to = () => {
      if (!self) closed();
    };
    const withTo = () => w.close();
    w.addEventListener('pagehide', to);
    window.addEventListener('pagehide', withTo);
    return () => {
      self = true;
      w.removeEventListener('pagehide', to);
      window.removeEventListener('pagehide', withTo);
      w.close();
      setTarget(null);
    };
  }, [on]);
  return target;
}

const today = () => new Intl.DateTimeFormat('de-DE', { dateStyle: 'short', timeStyle: 'short' }).format(new Date());

/** Zwei Formate in die Zwischenablage: Text mit Tabs (Excel, jede Tabelle) und eine HTML-Tabelle. */
async function copyTable(rows: string[][]): Promise<void> {
  const text = asTablesText(rows);
  const esc = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\n/g, '<br style="mso-data-placement:same-cell">');
  const html = `<table>${rows.map((z) => `<tr>${z.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</table>`;
  const c = navigator.clipboard;
  if (!c) return;
  if (typeof ClipboardItem !== 'undefined' && c.write) {
    try {
      await c.write([new ClipboardItem({ 'text/plain': new Blob([text], { type: 'text/plain' }), 'text/html': new Blob([html], { type: 'text/html' }) })]);
      return;
    } catch {
      /* nur Text */
    }
  }
  await c.writeText(text);
}

/** „In allen ändern": suchen (Text oder jede DIN-Angabe), einfügen davor/dahinter/ersetzen, mit Vorschau. */
function InAllChange({ slip, table, mode }: { slip: ReadSlip[]; table: LvTable; mode: SlipMode }) {
  const { ui, texts, classes, services } = useDesign();
  const t = texts.positionView;
  const [a, setA] = useState<TextChange>({ search: '', pattern: 'din', insert: 'oder gleichwertig', where: 'dahinter' });
  const copy = mode === 'kopie';
  // Pins from another LV (a reference) stay as they are, in the copy as well.
  const targets = slip.filter((g) => !g.aus && (copy ? !!g.z.kopie : !!g.p));
  const foreign = slip.filter((g) => g.aus).length;
  const results = targets.map((g) => ({ g, r: textChange(g.lang, a) }));
  const changed = results.filter((x) => x.r.created !== x.g.lang);
  const place = results.reduce((s, x) => s + x.r.hit, 0);
  const alreadyPresent = results.reduce((s, x) => s + x.r.alreadyThere, 0);
  const what = `${a.pattern === 'din' ? t.pattern.din : `„${a.search}"`} ${t.where[a.where]} „${a.insert}"`;
  return (
    <section aria-label={t.change} data-pa-zettel-aendern="">
      <ui.Row kind="auswahl">
        <ui.Choice
          label={t.search}
          name="zettel-muster"
          list
          value={a.pattern ?? 'text'}
          options={[
            { value: 'din', label: t.pattern.din },
            { value: 'text', label: t.pattern.text },
          ]}
          onChoice={(v) => setA({ ...a, pattern: v === 'din' ? 'din' : 'text' })}
        />
        {a.pattern === 'din' ? null : <ui.Input label={t.search} value={a.search} onChange={(v) => setA({ ...a, search: v })} />}
        <ui.Choice
          label={t.insert}
          name="zettel-wo"
          list
          value={a.where}
          options={(['dahinter', 'davor', 'ersetzen'] as const).map((w) => ({ value: w, label: t.where[w] }))}
          onChoice={(v) => setA({ ...a, where: v as TextChange['where'] })}
        />
        <ui.Input label={t.insert} value={a.insert} onChange={(v) => setA({ ...a, insert: v })} />
        <ui.Button
          kind="haupt"
          disabled={changed.length === 0}
          onClick={() => {
            if (copy) {
              for (const x of changed) writeCopy(slipId(x.g.z), x.r.created);
              services.reportMessage(t.changed(changed.length));
              return;
            }
            const n = table.writeLongTexts(
              changed.map((x) => ({ key: x.g.z.key, value: x.r.created })),
              t.changeReason(what),
            );
            services.reportMessage(t.changed(n));
          }}
        >
          {t.apply}
        </ui.Button>
      </ui.Row>
      <p className={`${classes.quiet} ${classes.small}`}>
        {place === 0 ? t.changeNothing : t.changePreview(changed.length, place, alreadyPresent)} {foreign > 0 ? t.changeForeign(foreign) : ''}
      </p>
    </section>
  );
}

function SlipWindowContent({ slip, table }: { slip: ReadSlip[]; table: LvTable }) {
  const { texts, classes, services } = useDesign();
  const t = texts.positionView;
  const { sicht: view, modus: mode } = usePinned();
  const [change, setChange] = useState(false);
  const rows = (withHeader: boolean) => [
    ...(withHeader ? [[t.columns.oz, t.columns.short, t.columns.long]] : []),
    ...slip.map((g) => [g.oz, g.kurz, g.lang]),
  ];
  const read = (z: Slip) => {
    const g = slip.find((x) => x.z === z);
    return g && (g.p || g.z.kopie) ? { oz: g.oz, kurz: g.kurz, lang: g.lang } : null;
  };
  return (
    <section aria-label={t.windowTitle} data-pa-zettel-raster={view} style={{ padding: 12 }}>
      <div role="toolbar" aria-label={t.windowTitle} data-pa-leiste="" style={{ marginBottom: 8 }}>
        <span className={classes.strong}>{t.pinnedCount(slip.length)}</span>
        <div role="group" aria-label={t.windowTitle} data-pa-gruppe="fenstersicht">
          {WINDOW_VIEWS.map((s) => (
            <SymbolButton key={s} what={s} name={t.windowViews[s]} tip={t.windowViewTips[s]} pressed={view === s} data={{ 'data-pa-fenstersicht': s }} onClick={() => placeWindowView(s)} />
          ))}
        </div>
        <div role="group" aria-label={t.modes.original} data-pa-gruppe="modus">
          {(['original', 'kopie'] as const).map((m) => (
            <SymbolButton key={m} what={m} name={t.modes[m]} tip={t.modeTips[m]} pressed={mode === m} data={{ 'data-pa-modus': m }} onClick={() => placeSlipMode(m, read, today())} />
          ))}
          {mode === 'kopie' ? <SymbolButton what="verwerfen" name={t.discardCopy} tip={t.copyDiscardTip} onClick={() => { discardCopy(); placeSlipMode('original', read, today()); }} /> : null}
        </div>
        <div role="group" aria-label={t.copyTable} data-pa-gruppe="kopieren">
          <SymbolButton what="tabelle" name={t.copyTable} tip={t.tableCopyTip} onClick={() => void copyTable(rows(true)).then(() => services.reportMessage(t.copiedRows(slip.length + 1)))} />
          <SymbolButton
            what="spalte"
            name={t.copyColumn}
            tip={t.columnCopyTip}
            onClick={() => void copyTable(slip.map((g) => [g.lang])).then(() => services.reportMessage(t.copiedRows(slip.length)))}
          />
          <SymbolButton what="aendern" name={t.change} tip={t.changeTip} pressed={change} onClick={() => setChange(!change)} />
        </div>
        <SlipButtons />
      </div>
      <p className={`${classes.quiet} ${classes.small}`}>{t.modeHint[mode]}</p>
      {change ? <InAllChange slip={slip} table={table} mode={mode} /> : null}
      {view === 'tabelle' ? (
        <table data-pa-zettel-tabelle="">
          <thead>
            <tr>
              <th scope="col">{t.columns.oz}</th>
              <th scope="col">{t.columns.short}</th>
              <th scope="col">{t.columns.long}</th>
              <th scope="col" aria-label={t.slip} />
            </tr>
          </thead>
          <tbody>
            {slip.map((g) => (
              <tr key={slipId(g.z)} data-pa-zettel-zeile={slipId(g.z)}>
                <td className={classes.count}>{g.oz}</td>
                <td>
                  {g.kurz || '—'}
                  {g.aus ? <div className={`${classes.quiet} ${classes.small}`}>{t.fromLv(g.aus)}</div> : null}
                </td>
                <td>
                  <SlipText g={g} table={table} mode={mode} />
                </td>
                <td>
                  <SymbolButton what="loesen" name={t.detachOf(g.oz)} onClick={() => detach(g.z.key, g.z.quelle)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : view === 'liste' ? (
        <div data-pa-zettel-liste="">
          {slip.map((g) => (
            <details key={slipId(g.z)} data-pa-zettel-zeile={slipId(g.z)}>
              <summary>
                <span className={classes.count}>{g.oz}</span> <span className={classes.strong}>{g.kurz || '—'}</span>{' '}
                <span className={classes.quiet}>{g.lang.split('\n')[0]}</span>
              </summary>
              <SlipText g={g} table={table} mode={mode} />
            </details>
          ))}
        </div>
      ) : (
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(300px, 1fr))', gap: 12, alignItems: 'start' }}>
          {slip.map((g) => (
            <SlipCard key={slipId(g.z)} g={g} table={table} mode={mode} />
          ))}
        </div>
      )}
    </section>
  );
}

/* ---------- Alle Zettel ---------- */

/**
 * Die angehefteten Positionen, so wie gewählt: am Rand (eine Spalte, die `PositionView` neben
 * die Ansicht legt), frei über dem Bildschirm oder im eigenen Fenster.
 */
export function PositionPinned({ table }: { table: LvTable }) {
  const { texts, classes, services } = useDesign();
  const t = texts.positionView;
  const { art: kind, modus: mode } = usePinned();
  const slip = useReadSlip();
  const anchor = useRef<HTMLSpanElement | null>(null);
  const target = useOwnWindow(
    kind === 'fenster' && slip.length > 0,
    t.windowTitle,
    () => {
      placeSlipKind('rand');
      services.reportMessage(t.windowLocked);
    },
    anchor,
  );
  if (slip.length === 0) return null;
  if (kind === 'schwebend')
    return (
      <>
        {slip.map((g, i) => (
          <FloatingSlip key={slipId(g.z)} g={g} r={slip.length - 1 - i} table={table} mode={mode} />
        ))}
      </>
    );
  if (kind === 'fenster')
    return (
      <span ref={anchor} hidden data-pa-zettel-anker="">
        {target ? createPortal(<SlipWindowContent slip={slip} table={table} />, target) : null}
      </span>
    );
  return (
    <aside aria-label={t.pinned} data-pa-angeheftet="">
      <span className={classes.strong}>{t.pinnedCount(slip.length)}</span>
      {slip.map((g) => (
        <SlipCard key={slipId(g.z)} g={g} table={table} mode={mode} />
      ))}
    </aside>
  );
}
