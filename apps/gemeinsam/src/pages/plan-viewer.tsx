/**
 * The plan viewer of the PDF tool as a shared part: the same
 * viewer in the standalone `lv-studio-pdf.html` and in LV-Studio's layouts.
 *
 * Two readings of one file, kept apart on purpose:
 * - **the picture** comes from pdf.js (`pdf-anzeige.ts`), and only the part on screen is drawn —
 *   the canvas is as big as the window, not as the sheet, so a 1600 × 900 mm plan at 400 % costs
 *   no more than at 50 %;
 * - **what the plan means** — snap points, calibration, lengths and areas — comes from LV-Studio's
 *   own vector model (`@lv-studio/plaene`), exact and testable. pdf.js is never asked where a line is.
 *
 * Words come from the layout's Gestaltung, controls are its `ui`; the drawing layer has no colour
 * of its own: markups draw in `currentColor` under `data-pv-*` attributes the layout styles.
 */
import {
  viewMatrix,
  KIND_WORD,
  confirmCalibration,
  germanNumber,
  type SnapKind,
  type SnapIndex,
  type SnapPoint,
  snap,
  snapIndex,
  type Calibration,
  calibrateScale,
  calibrateTwoPoints,
  readGermanNumber,
  type Markup,
  type MarkupKind,
  markupsCsv,
  markupSums,
  markupsXlsx,
  markupRows,
  type Matrix,
  planView,
  rectangleCorners,
  type Point,
  type PageModel,
  COUNT_SYMBOLS,
} from '@lv-studio/plaene';
import type { PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { type CSSProperties, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useDesign } from '../controls/design-core.js';
import { measurementFromQuantities, sharedWidths, writeDa11 } from '@lv-studio/abrechnung';
import { encode } from '@lv-studio/datei';
import { download } from '../controls/download.js';
import { openPdf } from '../pdf-display.js';

export type PlanTool = 'auswahl' | 'kalibrieren' | 'strecke' | 'flaeche' | 'zaehlen' | 'text' | 'rechteck';
const TOOLS: readonly PlanTool[] = ['auswahl', 'kalibrieren', 'strecke', 'flaeche', 'zaehlen', 'rechteck', 'text'];
const TIERS = [0.1, 0.15, 0.2, 0.25, 0.33, 0.5, 0.67, 0.75, 1, 1.25, 1.5, 2, 3, 4, 6, 8];
/** Snap radius in screen pixels. */
const SNAP_PX = 10;
/** Size of a count symbol on screen, in pixels. */
const SYMBOL_PX = 18;

/* ---------- Mathe ---------- */

function inverse(m: Matrix): Matrix {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}
const apply = (m: Matrix, p: Point): Point => ({ x: m[0] * p.x + m[2] * p.y + m[4], y: m[1] * p.x + m[3] * p.y + m[5] });

let nextId = 1;

/** Why a PDF did not open, in the part's words for the time limit (`PdfTimeout`, told by name). */
function pdfReason(e: unknown, timeout: (seconds: number) => string): string {
  if (e instanceof Error && e.name === 'PdfTimeout') return timeout((e as Error & { seconds: number }).seconds);
  return e instanceof Error ? e.message : String(e);
}

/* ---------- Teil ---------- */

export interface PlanViewerProps {
  /** The PDF's bytes; the viewer opens it itself. */
  bytes: Uint8Array;
  /** File name, for the export and the formula. */
  name: string;
  /** Markups held by the host (LV-Studio: the project); without them the viewer keeps its own. */
  markups?: readonly Markup[];
  onMarkups?: (m: Markup[]) => void;
  /** Height of the drawing area (CSS length), default 70vh. */
  height?: string;
  /**
   * Docked layout: the plan fills its parent and all controls (pages, zoom, tools, calibration,
   * list) sit in one menu at the bottom that folds in and out. The parent must have a height.
   */
  docked?: boolean;
}

export function PlanViewer({ bytes, name, markups: vonAussen, onMarkups, height = '70vh', docked = false }: PlanViewerProps) {
  const { ui, texts, classes } = useDesign();
  const t = texts.planviewer;
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** Counts „Erneut versuchen“: a new attempt opens the PDF (and pdf.js, if it failed) anew. */
  const [attempt, setAttempt] = useState(0);
  const [page, setPage] = useState(1);
  const [tier, setTier] = useState(TIERS.indexOf(0.5));
  const zoom = TIERS[tier] ?? 0.5;
  const [models, setModels] = useState<Record<number, PageModel | string>>({});
  const [tool, setTool] = useState<PlanTool>('auswahl');
  const [snapOn, setSnapOn] = useState(true);
  const [items, setItems] = useState<Point[]>([]);
  const [snapList, setSnapList] = useState<(SnapKind | null)[]>([]);
  const [cursor, setCursor] = useState<{ p: Point; snap: SnapPoint | null } | null>(null);
  const [own, setOwn] = useState<Markup[]>([]);
  const markups = vonAussen ? [...vonAussen] : own;
  const setMarkups = (m: Markup[]) => (onMarkups ? onMarkups(m) : setOwn(m));
  const [calibration, setCalibration] = useState<Map<number, Calibration>>(new Map());
  const [stretch, setStretch] = useState('');
  const [scale, setScale] = useState('50');
  const [hint, setHint] = useState<string | null>(null);
  const [peek, setPeek] = useState({ x: 0, y: 0, w: 800, h: 600 });
  const [symbol, setSymbol] = useState<string>(COUNT_SYMBOLS[0]);
  const [dockOpen, setDockOpen] = useState(true);

  const shell = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderTask = useRef<RenderTask | null>(null);
  const zug = useRef<{ x: number; y: number; sl: number; st: number } | null>(null);

  // open the document (picture) and read page models (meaning)
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` is „Erneut versuchen“: opened anew when it counts up
  useEffect(() => {
    let from = false;
    setDoc(null);
    setError(null);
    setModels({});
    setPage(1);
    openPdf(bytes).then(
      (d) => {
        if (!from) setDoc(d);
      },
      (e: unknown) => {
        if (!from) setError(t.error(pdfReason(e, t.timeout)));
      },
    );
    return () => {
      from = true;
    };
  }, [bytes, t, attempt]);

  useEffect(() => {
    if (models[page] !== undefined) return;
    let from = false;
    void planView(bytes, page).then((r) => {
      if (!from) setModels((m) => ({ ...m, [page]: r.ok ? r.ergebnis : r.fehler }));
    });
    return () => {
      from = true;
    };
  }, [bytes, page, models]);

  const model = typeof models[page] === 'object' ? (models[page] as PageModel) : null;
  const index: SnapIndex | null = useMemo(() => (model ? snapIndex(model) : null), [model]);
  const view = useMemo(() => (model ? viewMatrix(model) : null), [model]);
  const [pageDimension, setPageDimension] = useState({ breite: 0, hoehe: 0 });

  useEffect(() => {
    if (!doc) return;
    void doc.getPage(page).then((s) => {
      const v = s.getViewport({ scale: 1 });
      setPageDimension({ breite: v.width, hoehe: v.height });
    });
  }, [doc, page]);

  // draw the visible part of the page
  const draw = useCallback(async () => {
    const h = shell.current;
    const c = canvas.current;
    if (!doc || !h || !c) return;
    const s = await doc.getPage(page);
    const density = window.devicePixelRatio || 1;
    const w = h.clientWidth;
    const hh = h.clientHeight;
    renderTask.current?.cancel();
    c.width = Math.max(1, Math.floor(w * density));
    c.height = Math.max(1, Math.floor(hh * density));
    c.style.width = `${w}px`;
    c.style.height = `${hh}px`;
    c.style.left = `${h.scrollLeft}px`;
    c.style.top = `${h.scrollTop}px`;
    const vp = s.getViewport({ scale: zoom * density, offsetX: -h.scrollLeft * density, offsetY: -h.scrollTop * density });
    const task = s.render({ canvas: c, viewport: vp });
    renderTask.current = task;
    setPeek({ x: h.scrollLeft, y: h.scrollTop, w, h: hh });
    try {
      await task.promise;
    } catch {
      /* cancelled by a newer frame */
    }
  }, [doc, page, zoom]);

  useEffect(() => {
    void draw();
  }, [draw]);

  useEffect(() => {
    const h = shell.current;
    if (!h) return;
    let wait = 0;
    const fresh = () => {
      cancelAnimationFrame(wait);
      wait = requestAnimationFrame(() => void draw());
    };
    h.addEventListener('scroll', fresh);
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fresh);
    ro?.observe(h);
    return () => {
      h.removeEventListener('scroll', fresh);
      ro?.disconnect();
    };
  }, [draw]);

  /** A screen point in the page's own units (PDF points, y up). */
  const pagePoint = (clientX: number, clientY: number): Point | null => {
    const h = shell.current;
    if (!h || !view) return null;
    const r = h.getBoundingClientRect();
    const v = { x: (clientX - r.left + h.scrollLeft) / zoom, y: (clientY - r.top + h.scrollTop) / zoom };
    return apply(inverse(view.matrix), v);
  };

  // counting places marks freely: no snapping and no polyline logic (perpendicular from the last point)
  const snapped = (p: Point): SnapPoint | null =>
    snapOn && index && tool !== 'zaehlen' ? snap(index, p, SNAP_PX / zoom, { von: items.at(-1) }) : null;

  const newMarkup = (kind: MarkupKind, pkt: Point[], fg: (SnapKind | null)[], mark?: string) => {
    const number = markups.length + 1;
    const m: Markup = { id: `m${Date.now().toString(36)}${nextId++}`, seite: page, art: kind, punkte: pkt, fang: fg, bezeichnung: `${KIND_WORD[kind]} ${number}`, notiz: '', ...(mark ? { symbol: mark } : {}) };
    setMarkups([...markups, m]);
  };

  const finish = () => {
    if (tool === 'strecke' && items.length >= 2) newMarkup('strecke', items, snapList);
    if (tool === 'flaeche' && items.length >= 3) newMarkup('flaeche', items, snapList);
    if (tool === 'zaehlen' && items.length >= 1) newMarkup('zaehlen', items, snapList, symbol);
    if (tool !== 'kalibrieren') {
      setItems([]);
      setSnapList([]);
    }
  };

  const click = (e: React.MouseEvent) => {
    if (tool === 'auswahl' || !model) return;
    const raw = pagePoint(e.clientX, e.clientY);
    if (!raw) return;
    const f = snapped(raw);
    const p = f?.p ?? raw;
    if (tool === 'text') {
      newMarkup('text', [p], [f?.art ?? null]);
      return;
    }
    if (tool === 'rechteck') {
      if (items.length === 0) {
        setItems([p]);
        setSnapList([f?.art ?? null]);
        return;
      }
      const corners = rectangleCorners(items[0] as Point, p, view?.matrix);
      newMarkup('flaeche', corners, [snapList[0] ?? null, null, f?.art ?? null, null]);
      setItems([]);
      setSnapList([]);
      return;
    }
    if (tool === 'kalibrieren') {
      const fresh = items.length >= 2 ? [p] : [...items, p];
      setItems(fresh);
      setSnapList(fresh.map(() => f?.art ?? null));
      return;
    }
    setItems([...items, p]);
    setSnapList([...snapList, f?.art ?? null]);
  };

  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setItems([]);
      setSnapList([]);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      finish();
    } else if (e.key === 'Backspace' && items.length > 0) {
      e.preventDefault();
      setItems(items.slice(0, -1));
      setSnapList(snapList.slice(0, -1));
    }
  };

  /** Change the page; an open count is finished first (its marks belong to the page they were set on). */
  const goPage = (n: number) => {
    if (tool === 'zaehlen') finish();
    setItems([]);
    setSnapList([]);
    setCursor(null);
    setPage(n);
  };

  const zoomOn = (fresh: number) => {
    const h = shell.current;
    const n = Math.max(0, Math.min(TIERS.length - 1, fresh));
    if (h) {
      // keep the centre of the window where it is
      const f = (TIERS[n] ?? 1) / zoom;
      const cx = h.scrollLeft + h.clientWidth / 2;
      const cy = h.scrollTop + h.clientHeight / 2;
      requestAnimationFrame(() => {
        h.scrollLeft = cx * f - h.clientWidth / 2;
        h.scrollTop = cy * f - h.clientHeight / 2;
      });
    }
    setTier(n);
  };

  const fit = () => {
    const h = shell.current;
    if (!h || !pageDimension.breite) return;
    const fits = Math.min(h.clientWidth / pageDimension.breite, h.clientHeight / pageDimension.hoehe);
    let n = 0;
    for (let i = 0; i < TIERS.length; i += 1) if ((TIERS[i] ?? 0) <= fits) n = i;
    setTier(n);
  };

  const calibrationHere = calibration.get(page);
  const rows = markupRows(markups, calibration);
  const sums = markupSums(rows).filter((s) => s.zeilen > 1 || s.ohneWert > 0);
  const vm: Matrix | null = view ? (view.matrix.map((x) => x * zoom) as Matrix) : null;
  const svgPoint = (p: Point) => (vm ? apply(vm, p) : p);
  const pathD = (pkt: readonly Point[], to: boolean) =>
    pkt.length === 0 ? '' : `M ${pkt.map((p) => { const q = svgPoint(p); return `${q.x.toFixed(1)} ${q.y.toFixed(1)}`; }).join(' L ')}${to ? ' Z' : ''}`;
  const width = pageDimension.breite * zoom;
  const heightPage = pageDimension.hoehe * zoom;
  const modelError = typeof models[page] === 'string' ? (models[page] as string) : null;

  /** The dashed draft: points so far plus the cursor; for the rectangle its four corners. */
  const entwurf = (): Point[] => {
    const tip = cursor ? (cursor.snap?.p ?? cursor.p) : null;
    if (tool === 'rechteck') return items[0] && tip ? rectangleCorners(items[0], tip, view?.matrix) : items;
    return tip ? [...items, tip] : items;
  };

  if (error) {
    return (
      <section data-planviewer={name} data-pv-fehler="" aria-label={`${t.title} ${name}`}>
        <ui.Hint kind="meldung">{error}</ui.Hint>
        <ui.Button onClick={() => setAttempt((a) => a + 1)} data={{ 'data-pdf-retry': '' }}>
          {t.retry}
        </ui.Button>
      </section>
    );
  }

  const area: CSSProperties = docked
    ? { position: 'relative', overflow: 'auto', flex: '1 1 0', minHeight: 0, outline: 'none', touchAction: 'none' }
    : { position: 'relative', overflow: 'auto', height: height, outline: 'none', touchAction: 'none' };

  const bar = (
    <>
      <ui.Row kind="aktionen" data={{ 'data-pv-leiste': '' }}>
        <ui.Button label={t.previous} disabled={page <= 1} onClick={() => goPage(page - 1)}>
          ‹
        </ui.Button>
        <span className={classes.count}>{doc ? t.page(page, doc.numPages) : t.loads}</span>
        <ui.Button label={t.next} disabled={!doc || page >= doc.numPages} onClick={() => goPage(page + 1)}>
          ›
        </ui.Button>
        <ui.Button label={t.smaller} disabled={tier === 0} onClick={() => zoomOn(tier - 1)}>
          −
        </ui.Button>
        <span className={classes.count} data-pv-zoom="">
          {t.zoom(Math.round(zoom * 100))}
        </span>
        <ui.Button label={t.larger} disabled={tier === TIERS.length - 1} onClick={() => zoomOn(tier + 1)}>
          +
        </ui.Button>
        <ui.Button onClick={fit}>{t.fit}</ui.Button>
      </ui.Row>
      <ui.Row kind="auswahl" data={{ 'data-pv-werkzeuge': '' }}>
        {TOOLS.map((w) => (
          <ui.Button
            key={w}
            pressed={tool === w}
            label={t.toolTip[w]}
            data={{ 'data-pv-werkzeug': w }}
            onClick={() => {
              if (tool === 'zaehlen') finish();
              setTool(w);
              setItems([]);
              setSnapList([]);
            }}
          >
            {t.tool[w]}
          </ui.Button>
        ))}
        <ui.Tick label={t.snap} on={snapOn} onSwitch={() => setSnapOn(!snapOn)} />
        {items.length > 0 && tool !== 'kalibrieren' ? (
          <>
            <span className={classes.quiet} data-pv-zaehler={tool === 'zaehlen' ? items.length : undefined}>
              {tool === 'zaehlen' ? t.counted(items.length) : t.items(items.length)}
            </span>
            {tool === 'rechteck' ? null : (
              <ui.Button kind="haupt" onClick={finish}>
                {t.done}
              </ui.Button>
            )}
            <ui.Button onClick={() => setItems([])}>{t.cancel}</ui.Button>
          </>
        ) : null}
      </ui.Row>
      {tool === 'zaehlen' ? (
        <ui.Row kind="auswahl" data={{ 'data-pv-symbole': '' }}>
          <span className={classes.quiet}>{t.symbolTitle}</span>
          {COUNT_SYMBOLS.map((z) => (
            <ui.Button key={z} pressed={symbol === z} label={t.symbolLabel(z)} data={{ 'data-pv-symbol': z }} onClick={() => setSymbol(z)}>
              {z}
            </ui.Button>
          ))}
          {items.length === 0 ? (
            <span className={classes.quiet} data-pv-zaehler="0">
              {t.counted(0)}
            </span>
          ) : null}
        </ui.Row>
      ) : null}
      {modelError ? <ui.Hint kind="meldung">{t.modelMissing(modelError)}</ui.Hint> : null}
      <p className={calibrationHere ? classes.quiet : classes.warning} data-pv-kalibrierung={calibrationHere ? 'ja' : 'nein'}>
        {calibrationHere ? t.calibrated(calibrationHere.satz) : `▲ ${t.notCalibrated}`}
      </p>
      {tool === 'kalibrieren' ? (
        <ui.Row kind="auswahl" data={{ 'data-pv-kalibrieren': '' }}>
          <span className={classes.quiet}>{t.items(items.length)}</span>
          <ui.Input label={t.stretch} value={stretch} onChange={setStretch} />
          <ui.Button
            kind="haupt"
            disabled={items.length < 2 || !model}
            onClick={() => {
              const m = readGermanNumber(stretch);
              if (!model || m === null || !(m > 0)) {
                setHint(t.noCount);
                return;
              }
              const r = calibrateTwoPoints(model, items[0] as Point, items[1] as Point, m);
              if (!r.ok) setHint(r.fehler);
              else {
                setCalibration(new Map(calibration).set(page, r.ergebnis));
                setHint(null);
                setItems([]);
              }
            }}
          >
            {t.adopt}
          </ui.Button>
          <ui.Input label={t.scale} value={scale} onChange={setScale} />
          <ui.Button
            disabled={!model}
            onClick={() => {
              const n = readGermanNumber(scale);
              if (!model || n === null || !(n > 0)) {
                setHint(t.noCount);
                return;
              }
              const r = calibrateScale(model, n);
              if (!r.ok) setHint(r.fehler);
              else {
                setCalibration(new Map(calibration).set(page, confirmCalibration(r.ergebnis)));
                setHint(null);
              }
            }}
          >
            {t.setScale}
          </ui.Button>
        </ui.Row>
      ) : null}
      {hint ? <ui.Hint kind="meldung">{hint}</ui.Hint> : null}
    </>
  );
  const surface = (
      <div
        ref={shell}
        data-pv-flaeche={tool}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard (Enter, Esc, Backspace) works on the plan surface
        tabIndex={0}
        style={area}
        onKeyDown={key}
        onWheel={(e) => {
          if (!e.ctrlKey) return;
          e.preventDefault();
          zoomOn(tier + (e.deltaY < 0 ? 1 : -1));
        }}
        onPointerDown={(e) => {
          const h = shell.current;
          // left drag in the move tool, or the middle button held down in every tool
          if (h && ((tool === 'auswahl' && e.button === 0) || e.button === 1)) {
            zug.current = { x: e.clientX, y: e.clientY, sl: h.scrollLeft, st: h.scrollTop };
            h.setPointerCapture?.(e.pointerId);
          }
        }}
        onMouseDown={(e) => {
          // no browser auto-scroll on the middle button
          if (e.button === 1) e.preventDefault();
        }}
        onAuxClick={(e) => {
          if (e.button === 1) e.preventDefault();
        }}
        onPointerMove={(e) => {
          const h = shell.current;
          if (zug.current && h) {
            h.scrollLeft = zug.current.sl - (e.clientX - zug.current.x);
            h.scrollTop = zug.current.st - (e.clientY - zug.current.y);
            return;
          }
          if (tool === 'auswahl') return;
          const p = pagePoint(e.clientX, e.clientY);
          setCursor(p ? { p, snap: snapped(p) } : null);
        }}
        onPointerUp={() => {
          zug.current = null;
        }}
        onPointerLeave={() => {
          zug.current = null;
          setCursor(null);
        }}
        onClick={click}
        onDoubleClick={() => {
          // counting: two quick clicks are two marks, never the end
          if (tool !== 'zaehlen') finish();
        }}
      >
        <div style={{ width: width, height: heightPage, position: 'relative' }} data-pv-blatt="">
          <canvas ref={canvas} style={{ position: 'absolute', left: peek.x, top: peek.y }} aria-label={t.page(page, doc?.numPages ?? 1)} />
          <svg
            width={width}
            height={heightPage}
            style={{ position: 'absolute', left: 0, top: 0, pointerEvents: 'none', overflow: 'visible' }}
            aria-hidden="true"
            data-pv-ebene=""
          >
            {markups
              .filter((m) => m.seite === page)
              .map((m) =>
                m.art === 'zaehlen' || m.art === 'text' ? (
                  <g key={m.id} data-pv-markup={m.art}>
                    {m.punkte.map((p, i) => {
                      const q = svgPoint(p);
                      return m.art === 'text' ? (
                        <text key={`${m.id}-${i}`} x={q.x + 6} y={q.y - 6} fill="currentColor" fontSize={12}>
                          {m.bezeichnung}
                        </text>
                      ) : (
                        <text key={`${m.id}-${i}`} x={q.x} y={q.y} fill="currentColor" fontSize={SYMBOL_PX} fontWeight={700} textAnchor="middle" dominantBaseline="central" data-pv-marke="">
                          {m.symbol ?? '○'}
                        </text>
                      );
                    })}
                  </g>
                ) : (
                  <path key={m.id} data-pv-markup={m.art} d={pathD(m.punkte, m.art === 'flaeche')} fill={m.art === 'flaeche' ? 'currentColor' : 'none'} fillOpacity={0.12} stroke="currentColor" strokeWidth={2} />
                ),
              )}
            {tool === 'zaehlen' ? (
              <>
                {items.map((p, i) => (
                  <text key={`z${i}-${p.x}-${p.y}`} x={svgPoint(p).x} y={svgPoint(p).y} fill="currentColor" fontSize={SYMBOL_PX} fontWeight={700} textAnchor="middle" dominantBaseline="central" data-pv-marke="neu">
                    {symbol}
                  </text>
                ))}
                {cursor ? (
                  <text x={svgPoint(cursor.p).x} y={svgPoint(cursor.p).y} fill="currentColor" fontSize={SYMBOL_PX} fontWeight={700} textAnchor="middle" dominantBaseline="central" opacity={0.7} data-pv-cursor="">
                    {symbol}
                  </text>
                ) : null}
              </>
            ) : items.length > 0 ? (
              <path data-pv-entwurf="" d={pathD(entwurf(), tool === 'flaeche' || tool === 'rechteck')} fill="none" stroke="currentColor" strokeWidth={1.5} strokeDasharray="6 4" />
            ) : null}
            {cursor?.snap ? (
              <g data-pv-fang={cursor.snap.art}>
                <rect x={svgPoint(cursor.snap.p).x - 5} y={svgPoint(cursor.snap.p).y - 5} width={10} height={10} fill="none" stroke="currentColor" strokeWidth={1.5} />
                <text x={svgPoint(cursor.snap.p).x + 8} y={svgPoint(cursor.snap.p).y + 14} fill="currentColor" fontSize={11}>
                  {t.snapKind[cursor.snap.art]}
                </text>
              </g>
            ) : null}
          </svg>
        </div>
      </div>
  );
  const list = (
      <ui.Section title={t.markups} data={{ 'data-pv-liste': '' }}>
        {rows.length === 0 ? <p className={classes.quiet}>{t.noMarkups}</p> : null}
        {rows.length > 0 ? (
          <ui.Table
            columns={[
              { key: 'nr', label: t.columns.number, count: true },
              { key: 'art', label: t.columns.kind },
              { key: 'bezeichnung', label: t.columns.designation },
              { key: 'oz', label: t.columns.oz },
              { key: 'raum', label: t.columns.room },
              { key: 'menge', label: t.columns.quantity, count: true },
              { key: 'rechenweg', label: t.columns.calculationPath },
              { key: 'aktion', label: t.columns.action },
            ]}
            rows={rows.map((z, i) => ({
              key: z.id,
              cells: {
                nr: `${i + 1}`,
                art: `${KIND_WORD[z.art]} · S. ${z.seite}`,
                bezeichnung: (
                  <ui.Input
                    label={t.designation(i + 1)}
                    value={z.bezeichnung}
                    onChange={(v) => setMarkups(markups.map((m) => (m.id === z.id ? { ...m, bezeichnung: v } : m)))}
                  />
                ),
                oz: z.art === 'text' ? '' : <ui.Input label={t.ozOf(i + 1)} value={z.oz} onChange={(v) => setMarkups(markups.map((m) => (m.id === z.id ? { ...m, oz: v } : m)))} />,
                raum: <ui.Input label={t.roomOf(i + 1)} value={z.raum} onChange={(v) => setMarkups(markups.map((m) => (m.id === z.id ? { ...m, raum: v } : m)))} />,
                menge:
                  z.art === 'text' ? '' : z.wert === null ? <i className={classes.warning}>{t.withoutQuantity}</i> : `${germanNumber(z.wert, z.einheit === 'St' ? 0 : 2)} ${z.einheit}`,
                rechenweg: <span className={`${classes.quiet} ${classes.small}`}>{z.grund ?? z.formel}</span>,
                aktion: (
                  <ui.Button kind="link" label={`${t.remove} ${z.bezeichnung}`} onClick={() => setMarkups(markups.filter((m) => m.id !== z.id))}>
                    {t.remove}
                  </ui.Button>
                ),
              },
            }))}
          />
        ) : null}
        {sums.map((s) => (
          <p key={`${s.bezeichnung}|${s.einheit}`} className={classes.small}>
            <b>{s.bezeichnung}</b> · {t.sum(`${germanNumber(s.summe, s.einheit === 'St' ? 0 : 2)} ${s.einheit}`)}
            {s.ohneWert > 0 ? <span className={classes.warning}> · {s.ohneWert} {t.withoutQuantity}</span> : null}
          </p>
        ))}
        {rows.length > 0 ? (
          <ui.Output
            label={t.download}
            button={t.download}
            options={[
              { value: 'xlsx', label: t.excel },
              { value: 'csv', label: t.csv },
              { value: 'da11', label: t.da11 },
            ]}
            onOutput={(w) => {
              const base = name.replace(/\.pdf$/i, '');
              if (w === 'da11') {
                const { aufmass: measurement, ausgelassen: omitted } = measurementFromQuantities(`Markups ${base}`, name, rows.filter((z) => z.art !== 'text').map((z) => ({ id: z.bezeichnung, oz: z.oz, wert: z.wert, raum: z.raum, text: z.formel })));
                const shape = sharedWidths(measurement.ansaetze.map((x) => x.oz));
                if (measurement.ansaetze.length === 0) setHint(t.da11Empty);
                else if (!shape.ok) setHint(t.da11Oz(shape.oz));
                else {
                  const widths = shape.breiten;
                  // real Windows-1252 bytes, as the Abrechnung writes DA11 (a Blob of a string is UTF-8)
                  download(`${base}_Aufmass.d11`, encode(writeDa11(measurement, widths).text, 'windows-1252').bytes, 'text/plain;charset=windows-1252');
                  setHint(omitted.length ? t.da11Omitted(omitted.length, omitted.join('; ')) : null);
                }
                return;
              }
              if (w === 'xlsx') download(`${base}_Markups.xlsx`, markupsXlsx(rows, name), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
              else download(`${base}_Markups.csv`, markupsCsv(rows), 'text/csv;charset=utf-8');
            }}
          />
        ) : null}
      </ui.Section>
  );

  if (docked) {
    return (
      <section data-planviewer={name} aria-label={`${t.title} ${name}`} style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
        {surface}
        <div data-pv-dock="" data-pv-dock-offen={dockOpen ? 'ja' : 'nein'}>
          <ui.Row kind="aktionen" data={{ 'data-pv-dock-kopf': '' }}>
            <ui.Button pressed={dockOpen} label={dockOpen ? t.dockClose : t.dockOpen} data={{ 'data-pv-dock-schalter': '' }} onClick={() => setDockOpen(!dockOpen)}>
              {dockOpen ? '▾' : '▴'} {t.dockTitle}
            </ui.Button>
            {dockOpen ? null : (
              <span className={classes.quiet}>
                {t.tool[tool]} · {doc ? t.page(page, doc.numPages) : t.loads}
                {markups.length > 0 ? ` · ${t.markups} ${markups.length}` : ''}
              </span>
            )}
          </ui.Row>
          {dockOpen ? (
            <div data-pv-dock-inhalt="">
              {bar}
              {list}
            </div>
          ) : null}
        </div>
      </section>
    );
  }

  return (
    <section data-planviewer={name} aria-label={`${t.title} ${name}`}>
      {bar}
      {surface}
      {list}
    </section>
  );
}
