/**
 * The plan itself: the page drawn by pdf.js, the markings over it, and what the pointer does with the
 * tool of the session. A shared part: no class, no colour, no word of its own — the sheet, the
 * markings and the handles are `data-plan-*` elements the layout's stylesheet draws, and the markings
 * draw in `currentColor`. Only the part of the page on screen is drawn (the canvas is as big as the
 * window, not as the sheet), so a large plan at 400 % costs no more than at 50 %.
 *
 * Pointer: „Auswählen“ picks a marking (the topmost), drags a corner of the chosen one (also a corner of
 * one of its deductions) or the whole marking with its deductions, or picks a text comment (in „Kommentieren“ a comment first); „Verschieben“ pans, as the
 * middle button does in every tool; „Zoom“ zooms in at the click, out with Shift; Ctrl + wheel zooms at
 * the pointer. The drawing tools set points (snapped where the vector model offers a point near the
 * pointer); „Abzug“ draws a deduction into the chosen area as „Fläche“ draws an area. An area shows
 * its deductions „abziehen“ as holes and „übermessen“ dashed and filled; a deduction with a problem (over
 * the edge, overlapping) carries the layout's sign beside it as well. An Umfang is drawn as an outline
 * without fill; a Radius and a Durchmesser show the circle they were measured on (`circleOf` in plaene),
 * the measured line and „r = …“ or „Ø …“, and while they are drawn the circle the points so far give. The comment tools: Hervorheben, Unterstreichen and Durchstreichen select the page's text by
 * dragging over it (pdf.js's text content, `selectText` in plaene) and make the comment on release;
 * Notiz and Text make theirs where the page is clicked. Keys on the plan: Enter finishes, Esc drops
 * the draft (or the choice), Backspace takes the last point back, Delete removes the chosen marking or
 * comment (undo brings it back).
 *
 * A marking's own colour and line (PW5) are names on its element (`data-plan-colour`, `data-plan-line`) that the
 * layout draws with the design system's tokens; a Legende filled from tools draws per tool its sign (in that
 * tool's colour and line), its name and its sum, computed from the page's markings each time (`toolLegend`).
 *
 * Regions (Ausschnitte, PW6) with a scale of their own are drawn under the markings, a frame with their name and
 * scale in words. „Ausschnitt“ draws one by two opposite corners; with „Auswählen“ a click on a region's frame chooses
 * and drags it, a click inside it (where no marking is) chooses it, its corners resize it; Delete removes it. A move
 * that would overlap another region is refused by the session, which says why. Every move of the pointer tells the
 * session which region is under it (`pointerOver`), so the bar shows the scale there.
 *
 * „Vergleichen“ (PW7): while a second page lies over the page shown, the part of the page on screen is drawn twice by
 * pdf.js — the open page and, through its alignment, the second page — and laid over each other by
 * `composeComparison` (`compare-paint.ts`) in the two hues the layout gives on the hidden `data-plan-compare-hue`
 * swatches; the bar shows the one alone that is asked for. Markings stay drawn over it and work as always. While
 * aligning by hand a click sets the point the bar asks for — on the open page as it is, on the second page turned back
 * through the alignment so far, each snapped to its own page's drawing — and the points stand on the plan with their
 * number and state in words; Backspace takes one back, Enter aligns, Esc stops.
 *
 * „Seiten benennen“ (PW11): while a field of the title block is asked for, a click sets its first corner and the next
 * its opposite one (no snapping, no choice); the fields stand on every page of their size with their names in words,
 * as long as „Seiten benennen“ is open. Esc takes the first corner back, then closes it.
 *
 * „Schwärzen“ (PW12): the tool takes two opposite corners of a rectangle (no snapping); the marks of the page shown
 * stand under the markings as hatched frames with the word „Schwärzen“, in the preview as the solid bars they will be.
 *
 * „Gleiche finden“ (PW13), with „Zählen“: two clicks frame the symbol (no snapping, no count mark); the proposals of the
 * page shown stand as dashed frames with their numbers and their differences in words, and a click in one ticks it.
 * While they stand, a click sets no count mark: proposals are no count. Esc takes the first corner back, then closes it.
 *
 * „Raum per Klick“ (PW14), „Fläche“ in that form: a click into a room (not snapped, no corner) has the session search the
 * boundary around it; the proposal stands dashed with the word „Vorschlag“ and its area, each opening closed as a
 * stretch of its own with its width, each inner outline as a proposed deduction with its size and whether it is taken.
 * A new click searches anew; Enter takes it over, Esc discards it. Nothing is an area before it is taken over.
 *
 * The page is shown one at a time (‹ › and the page number); a long text PDF is read page by page, not
 * in one continuous scroll. In „Kommentieren“, and wherever the page has comments, the ground keeps a
 * margin at the right of the sheet for the note boxes.
 */
import {
  angleDegrees,
  applySimilarity,
  barsOn,
  redactionReleased,
  type CompareRole,
  invertSimilarity,
  type CircleResult,
  circleOf,
  circlePoints,
  commentAt,
  type DeductionRow,
  deductionPointAt,
  fieldsOnPage,
  findDifference,
  germanNumber,
  KIND_WORD,
  liesIn,
  NAME_FIELD_KINDS,
  type NameFieldKind,
  type LegendEntry,
  marksText,
  type Markup,
  markupAt,
  markupRow,
  type Matrix,
  moveDeductionPoint,
  moveMarkup,
  movePoint,
  moveRect,
  openingWidthText,
  type PageRect,
  type Point,
  pointAt,
  rectangleCorners,
  rectCornerAt,
  rectCorners,
  regionAt,
  regionFrameAt,
  regionRect,
  regionsOn,
  resizeRect,
  rowValueText,
  selectText,
  type SnapPoint,
  type SnapIndex,
  snap,
  snapIndex,
  stampLine,
  type SymbolProposal,
  type TextSelection,
  toolLegend,
  viewMatrix,
} from '@lv-studio/plaene';
import type { RenderTask } from 'pdfjs-dist';
import { type KeyboardEvent, type MouseEvent, type PointerEvent, useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useDesign } from '../../controls/design-core.js';
import { scaleWord } from './bar.js';
import { CommentHighlights, CommentMarks, NoteBoxes, on } from './comment-marks.js';
import { RecognisedWords } from './recognition.js';
import { sayAligned } from './compare.js';
import { composeComparison, hueOf } from './compare-paint.js';
import { commentKindOf, type CompareView, type PlanSession, type PlanState, type RoomView, stepZoom, usePlan } from './session.js';

/** Snap radius, a marking's touch and a handle's grip, in screen pixels. */
const SNAP_PX = 10;
const TOUCH_PX = 6;
const HANDLE_PX = 7;
/** Size of a count symbol and of the letters of a label on screen, in pixels. */
const SYMBOL_PX = 18;
const LABEL_PX = 12;
/** How far the pointer must travel before a press on a marking becomes a drag. */
const DRAG_PX = 3;
/** The scallops of a cloud, in screen pixels along its outline. */
const CLOUD_PX = 14;

function inverse(m: Matrix): Matrix {
  const [a, b, c, d, e, f] = m;
  const det = a * d - b * c;
  return [d / det, -b / det, -c / det, a / det, (c * f - d * e) / det, (b * e - a * f) / det];
}

/** A path through screen points. */
const pathD = (pts: readonly Point[], closed: boolean): string =>
  pts.length === 0 ? '' : `M ${pts.map((q) => `${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(' L ')}${closed ? ' Z' : ''}`;

/** A revision cloud around screen points: arcs bulging outward along each side. */
export function cloudD(pts: readonly Point[]): string {
  if (pts.length < 3) return pathD(pts, true);
  let area = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i] as Point;
    const b = pts[(i + 1) % pts.length] as Point;
    area += a.x * b.y - b.x * a.y;
  }
  // Screen y runs down: a positive sum is clockwise on screen; the arcs turn the other way to bulge out.
  const sweep = area > 0 ? 1 : 0;
  const first = pts[0] as Point;
  let d = `M ${first.x.toFixed(1)} ${first.y.toFixed(1)}`;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i] as Point;
    const b = pts[(i + 1) % pts.length] as Point;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.round(len / CLOUD_PX));
    const r = len / n / 2;
    for (let k = 1; k <= n; k += 1) {
      const x = a.x + ((b.x - a.x) * k) / n;
      const y = a.y + ((b.y - a.y) * k) / n;
      d += ` A ${r.toFixed(1)} ${r.toFixed(1)} 0 0 ${sweep} ${x.toFixed(1)} ${y.toFixed(1)}`;
    }
  }
  return `${d} Z`;
}

/** The middle of a path (half its length along it), for a value written beside a line. */
function middleOf(pts: readonly Point[]): Point {
  let total = 0;
  for (let i = 1; i < pts.length; i += 1) total += Math.hypot((pts[i] as Point).x - (pts[i - 1] as Point).x, (pts[i] as Point).y - (pts[i - 1] as Point).y);
  let rest = total / 2;
  for (let i = 1; i < pts.length; i += 1) {
    const a = pts[i - 1] as Point;
    const b = pts[i] as Point;
    const l = Math.hypot(b.x - a.x, b.y - a.y);
    if (l >= rest && l > 0) return { x: a.x + ((b.x - a.x) * rest) / l, y: a.y + ((b.y - a.y) * rest) / l };
    rest -= l;
  }
  return pts[0] ?? { x: 0, y: 0 };
}

/** A circle as a path (two half arcs), screen units. */
const circleD = (c: Point, r: number): string =>
  `M ${(c.x - r).toFixed(1)} ${c.y.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 1 0 ${(c.x + r).toFixed(1)} ${c.y.toFixed(1)} A ${r.toFixed(1)} ${r.toFixed(1)} 0 1 0 ${(c.x - r).toFixed(1)} ${c.y.toFixed(1)}`;

/** A circle of page units on screen: its centre through the view, its radius by the view's scale (a turn and a flip keep a circle round). */
function circleOn(vm: Matrix, c: Extract<CircleResult, { ok: true }>): { mitte: Point; r: number } {
  return { mitte: on(vm, c.mitte), r: c.radius * Math.hypot(vm[0], vm[1]) };
}

const centroid = (pts: readonly Point[]): Point => ({ x: pts.reduce((s, p) => s + p.x, 0) / (pts.length || 1), y: pts.reduce((s, p) => s + p.y, 0) / (pts.length || 1) });

/**
 * The width of a character in a font family, as the browser draws a font of that family (for where a
 * text selection's end lies inside a run); none where there is no canvas to measure with.
 */
let measureContext: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
function measureChar(ch: string, font: string): number {
  const key = `${font}|${ch}`;
  const known = widths.get(key);
  if (known !== undefined) return known;
  if (measureContext === undefined) {
    try {
      measureContext = typeof document === 'undefined' ? null : document.createElement('canvas').getContext('2d');
    } catch {
      measureContext = null;
    }
  }
  if (!measureContext) return 1;
  measureContext.font = `100px ${font}`;
  const w = measureContext.measureText(ch).width || 1;
  widths.set(key, w);
  return w;
}

/** A rough width of a line of letters on screen (no measuring in the part). */
const textWidth = (s: string, px: number) => Math.max(24, s.length * px * 0.58);

interface MarkingProps {
  m: Markup;
  vm: Matrix;
  value: string | null;
  selected: boolean;
  /** An area's deductions as its row has them (mode and problem, by id). */
  deductions?: readonly DeductionRow[];
  /** The layout's sign beside a deduction with a problem. */
  problemSign?: string;
  /** A radius's and a diameter's label on the plan, around the value („r = …“, „Ø …“). */
  circleLabel?: (value: string) => string;
  /** A Legende filled from tools: the tools of its page (`toolLegend`). */
  legend?: readonly LegendEntry[];
}

/** The room a tool's sign takes before its line in a Legende, in pixels. */
const LEGEND_SIGN_PX = 20;

/** A tool's sign in a Legende, `x` its left, `y` its middle: the count's symbol, a small box for an area, else a stroke; its colour and line by name. */
function LegendSign({ entry, x, y }: { entry: LegendEntry; x: number; y: number }) {
  const look = { ...(entry.farbe ? { 'data-plan-colour': entry.farbe } : {}), ...(entry.linie ? { 'data-plan-line': entry.linie } : {}) };
  const closed = entry.art === 'flaeche' || entry.art === 'umfang' || entry.art === 'wolke';
  return (
    <g data-plan-legend-sign={entry.art} {...look}>
      {entry.art === 'zaehlen' ? (
        <text x={x + 6} y={y} fill="currentColor" fontSize={11} fontWeight={700} textAnchor="middle" dominantBaseline="central">
          {entry.symbol ?? '○'}
        </text>
      ) : (
        <path d={closed ? `M ${x} ${y - 4} h 12 v 8 h -12 Z` : `M ${x} ${y} h 14`} fill="none" stroke="currentColor" strokeWidth={2} />
      )}
    </g>
  );
}

/** One marking on the sheet, in screen pixels. */
function Marking({ m, vm, value, selected, deductions = [], problemSign = '', circleLabel = (v) => v, legend = [] }: MarkingProps) {
  const pts = m.punkte.map((p) => on(vm, p));
  const sel = selected ? '' : undefined;
  // its own colour and line by name (the layout draws them); without, the layout's markings' colour, solid. No status
  // (PF: a status is not shown for now, so it does not colour the marking either)
  const common = {
    'data-plan-marking': m.art,
    'data-plan-selected': sel,
    ...(m.farbe ? { 'data-plan-colour': m.farbe } : {}),
    ...(m.linie ? { 'data-plan-line': m.linie } : {}),
  } as const;
  switch (m.art) {
    case 'zaehlen':
      return (
        <g {...common}>
          {pts.map((q, i) => (
            <text key={`${m.id}-${i}`} x={q.x} y={q.y} fill="currentColor" fontSize={SYMBOL_PX} fontWeight={700} textAnchor="middle" dominantBaseline="central" data-plan-count-mark="">
              {m.symbol ?? '○'}
            </text>
          ))}
        </g>
      );
    case 'text': {
      const q = pts[0] as Point;
      return (
        <g {...common}>
          <text x={q.x} y={q.y} fill="currentColor" fontSize={LABEL_PX} dominantBaseline="central" data-plan-label="">
            {m.bezeichnung || KIND_WORD.text}
          </text>
        </g>
      );
    }
    case 'stempel': {
      const q = pts[0] as Point;
      const line = m.stempel ? stampLine(m.stempel) : KIND_WORD.stempel;
      const w = textWidth(line, LABEL_PX) + 12;
      return (
        <g {...common}>
          <rect x={q.x - w / 2} y={q.y - 11} width={w} height={22} fill="none" stroke="currentColor" strokeWidth={2} data-plan-stamp="" />
          <text x={q.x} y={q.y} fill="currentColor" fontSize={LABEL_PX} fontWeight={700} textAnchor="middle" dominantBaseline="central" data-plan-label="">
            {line}
          </text>
        </g>
      );
    }
    case 'legende': {
      const [tip, at] = pts as [Point, Point | undefined];
      if (!at) return null;
      // filled from the tools of its page: the Betreff as title, then per tool its sign, name and sum (computed, live)
      const entries = m.ausWerkzeugen ? legend : null;
      const title = m.bezeichnung.trim() !== '' ? [m.bezeichnung] : [];
      const lines = entries ? [...title, ...entries.map((e) => e.text)] : [m.bezeichnung, m.notiz].filter((x) => x.trim() !== '');
      const indent = entries && entries.length > 0 ? LEGEND_SIGN_PX : 0;
      const w = Math.max(...lines.map((l) => textWidth(l, 11)), 40) + 14 + indent;
      const h = Math.max(1, lines.length) * 15 + 8;
      // The box stands at the second point; the arrow runs from its nearer side to the tip.
      const left = at.x;
      const top = at.y - h / 2;
      const from = { x: tip.x < left ? left : left + w, y: Math.max(top, Math.min(top + h, tip.y)) };
      const ang = Math.atan2(from.y - tip.y, from.x - tip.x);
      const head = (s: number) => `${(tip.x + 9 * Math.cos(ang + s)).toFixed(1)} ${(tip.y + 9 * Math.sin(ang + s)).toFixed(1)}`;
      return (
        <g {...common}>
          <path d={`M ${from.x.toFixed(1)} ${from.y.toFixed(1)} L ${tip.x.toFixed(1)} ${tip.y.toFixed(1)}`} stroke="currentColor" strokeWidth={1.5} fill="none" />
          <path d={`M ${head(0.4)} L ${tip.x.toFixed(1)} ${tip.y.toFixed(1)} L ${head(-0.4)} Z`} fill="currentColor" stroke="currentColor" strokeWidth={1} />
          <rect x={left} y={top} width={w} height={h} strokeWidth={1.5} stroke="currentColor" data-plan-callout="" />
          {lines.map((l, i) => {
            const entry = entries && i >= title.length ? entries[i - title.length] : undefined;
            const y = top + 4 + 15 * i + 7.5;
            return (
              <g key={`${m.id}-${i}`}>
                {entry ? <LegendSign entry={entry} x={left + 7} y={y} /> : null}
                <text x={left + 7 + (entry ? indent : 0)} y={y} fill="currentColor" fontSize={11} fontWeight={i === 0 && (!entries || title.length > 0) ? 700 : 400} dominantBaseline="central" data-plan-label="">
                  {l}
                </text>
              </g>
            );
          })}
        </g>
      );
    }
    case 'wolke':
      return (
        <g {...common}>
          <path d={cloudD(pts)} fill="none" stroke="currentColor" strokeWidth={2} />
        </g>
      );
    case 'flaeche': {
      const cuts = (m.abzuege ?? []).map((d) => ({ d, row: deductions.find((r) => r.id === d.id), pts: d.punkte.map((p) => on(vm, p)) }));
      // a deduction that counts is a hole in the fill (even-odd); one measured over stays filled
      const holes = cuts.filter((c) => (c.d.modus ?? 'abziehen') === 'abziehen').map((c) => ` ${pathD(c.pts, true)}`);
      return (
        <g {...common}>
          <path d={`${pathD(pts, true)}${holes.join('')}`} fill="currentColor" fillOpacity={0.12} fillRule="evenodd" stroke="none" />
          <path d={pathD(pts, true)} fill="none" stroke="currentColor" strokeWidth={2} />
          {cuts.map(({ d, row, pts: q }) => (
            <g key={d.id} data-plan-deduction={d.modus ?? 'abziehen'} data-plan-deduction-problem={row?.problem ? '' : undefined}>
              <path d={pathD(q, true)} fill="none" stroke="currentColor" strokeWidth={1.5} />
              {row?.problem ? (
                <text x={centroid(q).x} y={centroid(q).y} fill="currentColor" fontSize={LABEL_PX} fontWeight={700} textAnchor="middle" dominantBaseline="central" data-plan-deduction-sign="">
                  {problemSign}
                </text>
              ) : null}
            </g>
          ))}
          {value ? <ValueLabel at={centroid(pts)} text={value} /> : null}
        </g>
      );
    }
    case 'umfang':
      return (
        <g {...common}>
          <path d={pathD(pts, true)} fill="none" stroke="currentColor" strokeWidth={2} />
          {value ? <ValueLabel at={middleOf([...pts, pts[0] as Point])} text={value} /> : null}
        </g>
      );
    case 'radius':
    case 'durchmesser': {
      const circle = circleOf(m);
      // a circle that cannot be given: its points as they stand, no value
      if (!circle.ok) {
        return (
          <g {...common}>
            <path d={pathD(pts, false)} fill="none" stroke="currentColor" strokeWidth={2} />
          </g>
        );
      }
      const { mitte, r } = circleOn(vm, circle);
      const first = pts[circle.way === 'mittelpunkt' ? 1 : 0] as Point;
      const len = Math.hypot(first.x - mitte.x, first.y - mitte.y) || 1;
      const edge = { x: mitte.x + ((first.x - mitte.x) * r) / len, y: mitte.y + ((first.y - mitte.y) * r) / len };
      const across = { x: 2 * mitte.x - edge.x, y: 2 * mitte.y - edge.y };
      // the measured line: centre to the circle (radius) or across the circle through the centre (diameter)
      const line = m.art === 'radius' ? [mitte, edge] : [across, edge];
      return (
        <g {...common}>
          <circle cx={mitte.x} cy={mitte.y} r={r} fill="none" stroke="currentColor" strokeWidth={1.2} data-plan-circle="" />
          <path d={pathD(line, false)} fill="none" stroke="currentColor" strokeWidth={2} />
          <path d={`M ${mitte.x - 4} ${mitte.y} h 8 M ${mitte.x} ${mitte.y - 4} v 8`} fill="none" stroke="currentColor" strokeWidth={1.2} />
          {value ? <ValueLabel at={middleOf(line)} text={circleLabel(value)} /> : null}
        </g>
      );
    }
    case 'winkel': {
      const [a, s, b] = pts as [Point, Point | undefined, Point | undefined];
      const arc = (() => {
        if (!s || !b) return '';
        const r = 18;
        const a1 = Math.atan2(a.y - s.y, a.x - s.x);
        const a2 = Math.atan2(b.y - s.y, b.x - s.x);
        let d = a2 - a1;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        const p1 = { x: s.x + r * Math.cos(a1), y: s.y + r * Math.sin(a1) };
        const p2 = { x: s.x + r * Math.cos(a2), y: s.y + r * Math.sin(a2) };
        return `M ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} A ${r} ${r} 0 0 ${d > 0 ? 1 : 0} ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
      })();
      return (
        <g {...common}>
          <path d={pathD(pts, false)} fill="none" stroke="currentColor" strokeWidth={2} />
          {arc ? <path d={arc} fill="none" stroke="currentColor" strokeWidth={1.2} /> : null}
          {value && s ? <ValueLabel at={{ x: s.x + 22, y: s.y - 14 }} text={value} /> : null}
        </g>
      );
    }
    default:
      return (
        <g {...common}>
          <path d={pathD(pts, false)} fill="none" stroke="currentColor" strokeWidth={2} />
          {value ? <ValueLabel at={middleOf(pts)} text={value} /> : null}
        </g>
      );
  }
}

/** A measured value written on the sheet, on a small light ground so it stays legible over the drawing. */
function ValueLabel({ at, text }: { at: Point; text: string }) {
  const w = textWidth(text, 11) + 8;
  return (
    <g data-plan-value="">
      <rect x={at.x - w / 2} y={at.y - 9} width={w} height={18} data-plan-value-ground="" />
      <text x={at.x} y={at.y} fill="currentColor" fontSize={11} fontWeight={600} textAnchor="middle" dominantBaseline="central">
        {text}
      </text>
    </g>
  );
}

/**
 * A region (Ausschnitt) on the sheet: its frame (dashed by the layout, thicker while chosen) and, at its top left, its
 * name and scale in words („Detail A · 1:20“, „Ausschnitt 1 · nicht kalibriert“): never told by colour alone.
 */
function RegionFrame({ corners, label, selected }: { corners: readonly Point[]; label: string; selected: boolean }) {
  const left = Math.min(...corners.map((c) => c.x));
  const top = Math.min(...corners.map((c) => c.y));
  return (
    <g data-plan-region="" data-plan-selected={selected ? '' : undefined}>
      <path d={pathD(corners, true)} fill="none" stroke="currentColor" strokeWidth={1.2} />
      <ValueLabel at={{ x: left + (textWidth(label, 11) + 8) / 2 + 4, y: top + 13 }} text={label} />
    </g>
  );
}

/**
 * A field of the title block (Seiten benennen, PW11) on the sheet: its frame and, above its top left, which field it is
 * in words („Feld Plannummer“): the three fields are told apart by their names, never by colour alone.
 */
function NameFieldFrame({ kind, corners, label }: { kind: NameFieldKind; corners: readonly Point[]; label: string }) {
  const left = Math.min(...corners.map((c) => c.x));
  const top = Math.min(...corners.map((c) => c.y));
  return (
    <g data-plan-name-field={kind}>
      <path d={pathD(corners, true)} fill="none" stroke="currentColor" strokeWidth={1.5} />
      <ValueLabel at={{ x: left + (textWidth(label, 11) + 8) / 2, y: top - 11 }} text={label} />
    </g>
  );
}

/**
 * The proposals of „Gleiche finden“ (PW13) on the page shown: each found outline as a dashed frame with its number and,
 * in words, what sets it apart („Vorlage“, „gedreht 90°“, „gespiegelt“), „schon gezählt“, and a tick while chosen. The
 * layout draws the three states with different dashes; the words carry them as well, never colour alone.
 */
function SymbolProposals({ proposals, page, vm, counted, chosen, words }: { proposals: readonly SymbolProposal[]; page: number; vm: Matrix; counted: ReadonlySet<string>; chosen: Readonly<Record<string, boolean>>; words: { onPlan: (nr: number, words: readonly string[]) => string; counted: string; chosenSign: string } }) {
  return (
    <g data-plan-symbol-proposals="">
      {proposals
        .filter((p) => p.fund.seite === page)
        .map((p) => {
          const corners = p.fund.umriss.map((q) => on(vm, q));
          const done = counted.has(p.id);
          const ticked = !done && chosen[p.id] === true;
          const label = words.onPlan(p.nr, [...findDifference(p.fund), ...(done ? [words.counted] : []), ...(ticked ? [words.chosenSign] : [])]);
          const left = Math.min(...corners.map((c) => c.x));
          const top = Math.min(...corners.map((c) => c.y));
          return (
            <g key={p.id} data-plan-symbol-proposal={done ? 'gezaehlt' : p.fund.vorlage ? 'vorlage' : 'vorschlag'} data-plan-symbol-chosen={ticked ? '' : undefined}>
              <path d={pathD(corners, true)} fill="none" stroke="currentColor" strokeWidth={1.5} />
              <ValueLabel at={{ x: left + (textWidth(label, 11) + 8) / 2, y: top - 11 }} text={label} />
            </g>
          );
        })}
    </g>
  );
}

/**
 * The proposal of „Raum per Klick“ (PW14) on the page shown: the room's outline dashed with the word „Vorschlag“ and its
 * area, each opening closed as a stretch of its own with its width (the layout draws it apart), each inner outline as a
 * proposed deduction with its number, size and whether it is taken, and the click as a small cross. Never told by colour
 * alone: every part says what it is in words.
 */
function RoomProposal({ room, page, vm, words }: { room: RoomView; page: number; vm: Matrix; words: { onPlan: (area: string | null) => string; hole: (nr: number, area: string | null, taken: boolean) => string } }) {
  if (!room.klick || room.klick.seite !== page) return null;
  const click = on(vm, room.klick.punkt);
  const r = room.ergebnis;
  const m2 = (units: number) => (room.meterJeEinheit === null ? null : `${germanNumber(units * room.meterJeEinheit * room.meterJeEinheit, 2)} m²`);
  const cross = <path data-plan-room-click="" d={`M ${click.x - 6} ${click.y - 6} L ${click.x + 6} ${click.y + 6} M ${click.x - 6} ${click.y + 6} L ${click.x + 6} ${click.y - 6}`} stroke="currentColor" strokeWidth={1.5} />;
  if (!r?.ok) return <g data-plan-room-proposal="ohne">{cross}</g>;
  const corners = r.punkte.map((p) => on(vm, p));
  const left = Math.min(...corners.map((c) => c.x));
  const top = Math.min(...corners.map((c) => c.y));
  const label = words.onPlan(m2(r.flaeche));
  return (
    <g data-plan-room-proposal="vorschlag">
      <path d={pathD(corners, true)} fill="none" stroke="currentColor" strokeWidth={2} />
      {r.loecher.map((h, i) => {
        const pts = h.punkte.map((p) => on(vm, p));
        const taken = room.abzuege[i] !== false;
        const text = words.hole(i + 1, m2(h.flaeche), taken);
        const hx = Math.max(...pts.map((c) => c.x));
        const hy = Math.min(...pts.map((c) => c.y));
        return (
          <g key={`loch${i}-${h.punkte[0]?.x}-${h.punkte[0]?.y}`} data-plan-room-hole={taken ? 'abziehen' : 'nicht'}>
            <path d={pathD(pts, true)} fill="none" stroke="currentColor" strokeWidth={1.5} />
            <ValueLabel at={{ x: hx + (textWidth(text, 11) + 8) / 2 + 4, y: hy }} text={text} />
          </g>
        );
      })}
      {r.bruecken.map((b) => {
        const a = on(vm, b.von);
        const c = on(vm, b.bis);
        return (
          <g key={`b${b.von.x}-${b.von.y}`} data-plan-room-bridge="">
            <path d={`M ${a.x} ${a.y} L ${c.x} ${c.y}`} fill="none" stroke="currentColor" strokeWidth={3} />
            <ValueLabel at={{ x: (a.x + c.x) / 2, y: (a.y + c.y) / 2 }} text={openingWidthText(b.breite, room.meterJeEinheit === null)} />
          </g>
        );
      })}
      {cross}
      <ValueLabel at={{ x: left + (textWidth(label, 11) + 8) / 2, y: top - 11 }} text={label} />
    </g>
  );
}

/** The proposal on the page shown whose outline holds `p`, or `null`. */
function proposalAt(proposals: readonly SymbolProposal[], page: number, p: Point): SymbolProposal | null {
  return proposals.find((x) => x.fund.seite === page && liesIn(p, x.fund.umriss)) ?? null;
}

/**
 * The marks to blacken of the page shown (Schwärzen, PW12), as their bars will be (grown by `REDACTION_PAD`): pending,
 * a hatched frame with the word „Schwärzen“ at its top left (a mark is never told by colour alone); in the preview, the
 * solid bar. The hatching is a pattern of this overlay (its id unique per canvas), drawn in `currentColor`.
 */
function RedactionMarks({ bars, vm, preview, word }: { bars: readonly PageRect[]; vm: Matrix; preview: boolean; word: string }) {
  const id = `schraffur-${useId().replace(/[^a-zA-Z0-9-]/g, '')}`;
  if (bars.length === 0) return null;
  return (
    <g data-plan-redaction={preview ? 'vorschau' : 'vorgemerkt'}>
      {preview ? null : (
        <defs>
          <pattern id={id} patternUnits="userSpaceOnUse" width={8} height={8} patternTransform="rotate(45)">
            <path d="M 0 0 V 8" stroke="currentColor" strokeWidth={2} />
          </pattern>
        </defs>
      )}
      {bars.map((b) => {
        const corners = rectCorners(b).map((q) => on(vm, q));
        const left = Math.min(...corners.map((c) => c.x));
        const top = Math.min(...corners.map((c) => c.y));
        const key = `${b.x0},${b.y0},${b.x1},${b.y1}`;
        return preview ? (
          <path key={key} d={pathD(corners, true)} data-plan-redaction-bar="" />
        ) : (
          <g key={key} data-plan-redaction-mark="">
            <path d={pathD(corners, true)} fill={`url(#${id})`} stroke="currentColor" strokeWidth={1.5} />
            <ValueLabel at={{ x: left + (textWidth(word, 11) + 8) / 2, y: top - 11 }} text={word} />
          </g>
        );
      })}
    </g>
  );
}

/** What a press on the sheet started: panning, moving a point of a marking, or the whole marking. */
type Drag =
  | { kind: 'pan'; x: number; y: number; sl: number; st: number }
  | { kind: 'text'; from: Point; to: Point }
  | { kind: 'point'; id: string; index: number; key: string; x: number; y: number; moved: boolean }
  | { kind: 'cut'; id: string; cut: string; index: number; key: string; x: number; y: number; moved: boolean }
  | { kind: 'move'; id: string; key: string; x: number; y: number; last: Point; moved: boolean }
  | { kind: 'region-corner'; id: string; corner: number; rect: PageRect; key: string; x: number; y: number; moved: boolean }
  | { kind: 'region-move'; id: string; rect: PageRect; from: Point; key: string; x: number; y: number; moved: boolean };

let drags = 0;

/** Whether a marking is drawn: on this page, and its layer not hidden. */
export const drawn = (m: Markup, s: Pick<PlanState, 'page' | 'hiddenLayers'>) => m.seite === s.page && !s.hiddenLayers.includes(m.ebene ?? '');

export function PlanCanvas({ session }: { session: PlanSession }) {
  const { texts } = useDesign();
  const t = texts.planviewer;
  const st = usePlan(session, (s) => s) as PlanState;
  const { doc, page, zoom, tool, draft, selected, layerVersion } = st;
  const shell = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const renderTask = useRef<RenderTask | null>(null);
  const drag = useRef<Drag | null>(null);
  const [cursor, setCursor] = useState<{ p: Point; snap: SnapPoint | null } | null>(null);
  const [size, setSize] = useState({ width: 0, height: 0 });
  const [peek, setPeek] = useState({ x: 0, y: 0 });
  const [pick, setPick] = useState<TextSelection | null>(null);
  const ground = useRef<HTMLDivElement>(null);
  const compareTasks = useRef<RenderTask[]>([]);
  const altHue = useRef<HTMLSpanElement>(null);
  const neuHue = useRef<HTMLSpanElement>(null);

  // „Vergleichen“: the page's comparison, the PDF it names (when open), its page's model for snapping while aligning
  const cmp: CompareView | null = st.compare;
  const pair = cmp ? session.comparisonNow() : null;
  const other = pair ? session.compareDocument(pair) : null;
  const otherDoc = usePlan(other, (s) => s.doc) ?? null;
  const otherRaw = usePlan(other, (s) => (pair ? s.models[pair.andereSeite] : undefined));
  const otherModel = otherRaw && typeof otherRaw === 'object' ? otherRaw : null;
  const otherIndex: SnapIndex | null = useMemo(() => (otherModel ? snapIndex(otherModel) : null), [otherModel]);
  useEffect(() => {
    if (!other || !pair) return;
    other.open();
    if (cmp?.step === 'ausrichten') other.model(pair.andereSeite);
  }, [other, pair, cmp?.step]);
  const aligning = cmp?.step === 'ausrichten' && pair !== null;
  const next = aligning ? session.compareNext() : null;
  // while aligning, the page whose point is asked for is shown alone
  const showNow = cmp ? (aligning && next ? next.role : cmp.show) : 'beide';

  const raw = st.models[page];
  const model = raw && typeof raw === 'object' ? raw : null;
  const index: SnapIndex | null = useMemo(() => (model ? snapIndex(model) : null), [model]);
  const view = useMemo(() => (model ? viewMatrix(model) : null), [model]);
  const vm: Matrix | null = view ? (view.matrix.map((x) => x * zoom) as Matrix) : null;
  // the recognised text of a scan (PW15), drawn thinly while „Erkannten Text zeigen“ is on
  const recognisedHere = st.history.present.recognised?.find((r) => r.seite === page) ?? null;

  // the page's size in PDF points
  useEffect(() => {
    if (!doc) return;
    let gone = false;
    void doc.getPage(page).then((p) => {
      const v = p.getViewport({ scale: 1 });
      if (!gone) setSize({ width: v.width, height: v.height });
    });
    return () => {
      gone = true;
    };
  }, [doc, page]);

  const comments = st.history.present.comments;
  const pageComments = comments.filter((c) => c.seite === page);
  // the margin for the note boxes: in „Kommentieren“, and wherever the page has comments
  const margin = st.mode === 'kommentieren' || pageComments.length > 0;

  // until a zoom is set by hand, the page fits into the window — also when the window changes size
  // biome-ignore lint/correctness/useExhaustiveDependencies: the margin (`margin`) changes the room the page has
  useEffect(() => {
    const h = shell.current;
    if (st.zoomSet || !size.width || !h) return;
    const fit = () => {
      if (!h.clientWidth || !h.clientHeight) return;
      // the ground's own padding (the margin for notes is the stylesheet's) is room the page does not get
      const g = ground.current ? getComputedStyle(ground.current) : null;
      const padX = g ? (Number.parseFloat(g.paddingLeft) || 0) + (Number.parseFloat(g.paddingRight) || 0) + 2 : 30;
      const padY = g ? (Number.parseFloat(g.paddingTop) || 0) + (Number.parseFloat(g.paddingBottom) || 0) + 2 : 30;
      session.fitZoom(Math.floor(Math.min((h.clientWidth - padX) / size.width, (h.clientHeight - padY) / size.height) * 100) / 100);
    };
    fit();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(fit);
    ro?.observe(h);
    return () => ro?.disconnect();
  }, [st.zoomSet, size, session, margin]);

  // draw the part of the page on screen
  // biome-ignore lint/correctness/useExhaustiveDependencies: a PDF layer shown or hidden (`layerVersion`) draws the page anew
  const draw = useCallback(async () => {
    const h = shell.current;
    const s = sheet.current;
    const c = canvas.current;
    if (!doc || !h || !s || !c) return;
    const pdfPage = await doc.getPage(page);
    const density = window.devicePixelRatio || 1;
    const sr = s.getBoundingClientRect();
    const hr = h.getBoundingClientRect();
    const x0 = Math.max(0, hr.left - sr.left);
    const y0 = Math.max(0, hr.top - sr.top);
    const w = Math.max(1, Math.min(sr.width, hr.right - sr.left) - x0);
    const hh = Math.max(1, Math.min(sr.height, hr.bottom - sr.top) - y0);
    renderTask.current?.cancel();
    for (const old of compareTasks.current) old.cancel();
    compareTasks.current = [];
    c.width = Math.max(1, Math.floor(w * density));
    c.height = Math.max(1, Math.floor(hh * density));
    c.style.width = `${w}px`;
    c.style.height = `${hh}px`;
    setPeek({ x: x0, y: y0 });
    const vp = pdfPage.getViewport({ scale: zoom * density, offsetX: -x0 * density, offsetY: -y0 * density });
    const optional = session.optionalContent;
    const plain = async () => {
      const task = pdfPage.render({ canvas: c, viewport: vp, ...(optional ? { optionalContentConfigPromise: Promise.resolve(optional as never) } : {}) });
      renderTask.current = task;
      try {
        await task.promise;
      } catch {
        /* cancelled by a newer frame */
      }
    };
    if (!cmp || !pair) {
      await plain();
      return;
    }
    // the two pages over each other; where that cannot be, the open page alone, and the bar says why
    if (!otherDoc) {
      session.compareDrawn('nicht-offen');
      await plain();
      return;
    }
    const tasks: RenderTask[] = [];
    compareTasks.current = tasks;
    const alt = hueOf(altHue.current);
    const neu = hueOf(neuHue.current);
    const otherPage = await otherDoc.getPage(pair.andereSeite);
    if (compareTasks.current !== tasks) return;
    const pixels = await composeComparison(
      { here: pdfPage, viewport: vp, other: otherPage, pair, hues: alt && neu ? { alt, neu } : null, show: showNow, opacity: cmp.opacity, width: c.width, height: c.height, optional, tasks },
      c.ownerDocument,
    );
    if (pixels === 'abgebrochen' || compareTasks.current !== tasks) return;
    if (typeof pixels === 'string') {
      session.compareDrawn(pixels);
      await plain();
      return;
    }
    c.getContext('2d')?.putImageData(pixels, 0, 0);
    session.compareDrawn('ja');
  }, [doc, page, zoom, session, layerVersion, size, pair, otherDoc, showNow, cmp?.opacity, cmp !== null]);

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

  // the wheel with Ctrl zooms at the pointer (a listener of its own: React's wheel listener is passive)
  const zoomAtRef = useRef<(n: number, x?: number, y?: number) => void>(() => undefined);
  useEffect(() => {
    const h = shell.current;
    if (!h) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      e.preventDefault();
      zoomAtRef.current(stepZoom(session.get().zoom, e.deltaY < 0 ? 1 : -1), e.clientX, e.clientY);
    };
    h.addEventListener('wheel', wheel, { passive: false });
    return () => h.removeEventListener('wheel', wheel);
  }, [session]);

  /** Zoom to `next`, keeping the point under (x, y) (the window's centre when not given) where it is. */
  const zoomAt = (next: number, x?: number, y?: number) => {
    const h = shell.current;
    const s = sheet.current;
    if (h && s && next !== zoom) {
      const f = next / zoom;
      const hr = h.getBoundingClientRect();
      const sr = s.getBoundingClientRect();
      const cx = x ?? hr.left + h.clientWidth / 2;
      const cy = y ?? hr.top + h.clientHeight / 2;
      // where (cx, cy) lies on the sheet now, and where the sheet will put it after the zoom
      const px = cx - sr.left;
      const py = cy - sr.top;
      const before = { l: h.scrollLeft, t: h.scrollTop };
      requestAnimationFrame(() => {
        h.scrollLeft = before.l + px * (f - 1);
        h.scrollTop = before.t + py * (f - 1);
      });
    }
    session.setZoom(next);
  };
  zoomAtRef.current = zoomAt;

  /** A screen point in the page's own units (PDF points, y up). */
  const pagePoint = (clientX: number, clientY: number): Point | null => {
    const s = sheet.current;
    if (!s || !view) return null;
    const r = s.getBoundingClientRect();
    return on(inverse(view.matrix), { x: (clientX - r.left) / zoom, y: (clientY - r.top) / zoom });
  };

  const markups = session.markings.markups;
  const redactions = session.redactions;
  const calibration = session.markings.calibrations.get(page);
  const regions = session.regions;
  const pageRegions = regionsOn(regions, page);
  const visible = markups.filter((m) => drawn(m, st));
  // „Seiten benennen“ (PW11): the field asked for is drawn by two corners; the fields stand on every page of their size
  const naming = st.naming;
  const namingField = naming && naming.step !== 'liste' ? naming.step : null;
  const nameFields = st.history.present.nameFields;
  const fieldsHere = naming && nameFields && model ? fieldsOnPage(nameFields, { x0: model.sichtbar[0], y0: model.sichtbar[1], x1: model.sichtbar[2], y1: model.sichtbar[3] }) : null;
  // „Gleiche finden“ (PW13): two corners frame the symbol; while proposals stand, a click on one ticks it and nothing is counted
  const symbolView = st.symbolSearch;
  const framingSymbol = symbolView?.step === 'rahmen';
  const symbolProposals = symbolView && !framingSymbol ? symbolView.proposals : null;
  const symbolCounted = symbolProposals ? session.symbolCounted() : null;
  // „Raum per Klick“ (PW14): a click into a room asks for its boundary; the click itself is no corner
  const roomView = tool === 'flaeche' && st.shape === 'raum' ? st.room : null;
  // counting places marks freely, a field is drawn around text: no snapping
  // a bar to blacken is drawn around text, not along lines: no snapping either; nor a click into a room
  const snapped = (p: Point): SnapPoint | null => (st.snapOn && index && tool !== 'zaehlen' && tool !== 'schwaerzen' && !namingField && !roomView ? snap(index, p, SNAP_PX / zoom, { von: draft.points.at(-1) }) : null);
  const drawing = session.kindOfTool(tool) !== null || tool === 'kalibrieren' || tool === 'abzug' || tool === 'ausschnitt' || tool === 'schwaerzen' || namingField !== null;
  const commentKind = commentKindOf(tool);
  const runs = st.pageTexts[page];

  /** The comment (in „Kommentieren“ first) or else the marking under the pointer; chosen, its id or `null`. */
  const pickAt = (p: Point): { comment: string | null; marking: string | null } => {
    const comment = () => commentAt(pageComments, page, p, 2 / zoom, 12 / zoom);
    const marking = () => markupAt(visible, page, p, TOUCH_PX / zoom, (LABEL_PX * 2) / zoom);
    if (st.mode === 'kommentieren') {
      const c = comment();
      return c ? { comment: c, marking: null } : { comment: null, marking: marking() };
    }
    const m = marking();
    return m ? { comment: null, marking: m } : { comment: comment(), marking: null };
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    const h = shell.current;
    if (!h) return;
    if (e.button === 1 || (tool === 'verschieben' && e.button === 0)) {
      drag.current = { kind: 'pan', x: e.clientX, y: e.clientY, sl: h.scrollLeft, st: h.scrollTop };
      h.setPointerCapture?.(e.pointerId);
      return;
    }
    if (e.button === 0) session.dropHit();
    // aligning, or drawing a field of the title block: a click sets a point (on release, `onClick`), nothing is chosen or dragged
    if ((aligning || namingField) && e.button === 0) return;
    if (commentKind && marksText(commentKind) && e.button === 0) {
      const p = pagePoint(e.clientX, e.clientY);
      if (!p) return;
      drag.current = { kind: 'text', from: p, to: p };
      setPick(null);
      h.setPointerCapture?.(e.pointerId);
      return;
    }
    if (tool !== 'auswahl' || e.button !== 0) return;
    const p = pagePoint(e.clientX, e.clientY);
    if (!p) return;
    // a corner of the chosen region resizes it
    const region = session.selectedRegionNow();
    if (region && region.seite === page) {
      const corner = rectCornerAt(region.rechteck, p, HANDLE_PX / zoom);
      if (corner !== null) {
        drag.current = { kind: 'region-corner', id: region.id, corner, rect: region.rechteck, key: `drag-${drags++}`, x: e.clientX, y: e.clientY, moved: false };
        h.setPointerCapture?.(e.pointerId);
        return;
      }
    }
    const chosen = session.selectedMarking();
    if (chosen && drawn(chosen, st)) {
      const at = pointAt(chosen, p, HANDLE_PX / zoom);
      if (at !== null) {
        drag.current = { kind: 'point', id: chosen.id, index: at, key: `drag-${drags++}`, x: e.clientX, y: e.clientY, moved: false };
        h.setPointerCapture?.(e.pointerId);
        return;
      }
      const cut = deductionPointAt(chosen, p, HANDLE_PX / zoom);
      if (cut) {
        drag.current = { kind: 'cut', id: chosen.id, cut: cut.id, index: cut.index, key: `drag-${drags++}`, x: e.clientX, y: e.clientY, moved: false };
        h.setPointerCapture?.(e.pointerId);
        return;
      }
    }
    const under = pickAt(p);
    if (under.comment) {
      session.selectComment(under.comment);
      return;
    }
    const hit = under.marking;
    session.select(hit);
    if (hit) {
      drag.current = { kind: 'move', id: hit, key: `drag-${drags++}`, x: e.clientX, y: e.clientY, last: p, moved: false };
      h.setPointerCapture?.(e.pointerId);
      return;
    }
    session.selectComment(null);
    // no marking there: a region's frame chooses it and drags it; a click inside a region chooses it only
    const frame = regionFrameAt(regions, page, p, TOUCH_PX / zoom);
    session.selectRegion((frame ?? regionAt(regions, page, p))?.id ?? null);
    if (frame) {
      drag.current = { kind: 'region-move', id: frame.id, rect: frame.rechteck, from: p, key: `drag-${drags++}`, x: e.clientX, y: e.clientY, moved: false };
      h.setPointerCapture?.(e.pointerId);
    }
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const h = shell.current;
    const d = drag.current;
    // the scale under the pointer, for the bar (the session changes only when the region under it changes)
    const here = pagePoint(e.clientX, e.clientY);
    session.pointerOver(here ? (regionAt(regions, page, here)?.id ?? null) : undefined);
    if (d && h) {
      if (d.kind === 'pan') {
        h.scrollLeft = d.sl - (e.clientX - d.x);
        h.scrollTop = d.st - (e.clientY - d.y);
        return;
      }
      if (d.kind === 'text') {
        const p = pagePoint(e.clientX, e.clientY);
        if (!p) return;
        d.to = p;
        setPick(runs ? selectText(runs, d.from, p, measureChar) : null);
        return;
      }
      if (!d.moved && Math.hypot(e.clientX - d.x, e.clientY - d.y) < DRAG_PX) return;
      d.moved = true;
      const p = pagePoint(e.clientX, e.clientY);
      if (!p) return;
      if (d.kind === 'point') {
        const f = st.snapOn && index ? snap(index, p, SNAP_PX / zoom) : null;
        session.change(d.id, (m) => movePoint(m, d.index, f?.p ?? p, f?.art ?? null), d.key);
      } else if (d.kind === 'cut') {
        const f = st.snapOn && index ? snap(index, p, SNAP_PX / zoom) : null;
        session.change(d.id, (m) => moveDeductionPoint(m, d.cut, d.index, f?.p ?? p, f?.art ?? null), d.key);
      } else if (d.kind === 'move') {
        const dx = p.x - d.last.x;
        const dy = p.y - d.last.y;
        d.last = p;
        session.change(d.id, (m) => moveMarkup(m, dx, dy), d.key);
      } else if (d.kind === 'region-corner') {
        // the opposite corner stays; a step that would overlap another region or leave no area is refused and said
        const f = st.snapOn && index ? snap(index, p, SNAP_PX / zoom) : null;
        session.placeRegion(d.id, resizeRect(d.rect, d.corner, f?.p ?? p), d.key);
      } else {
        session.placeRegion(d.id, moveRect(d.rect, p.x - d.from.x, p.y - d.from.y), d.key);
      }
      return;
    }
    if (!drawing) return;
    const p = pagePoint(e.clientX, e.clientY);
    setCursor(p ? { p, snap: snapped(p) } : null);
  };

  const endDrag = (e?: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    drag.current = null;
    if (d?.kind !== 'text' || !commentKind) return;
    const end = e ? (pagePoint(e.clientX, e.clientY) ?? d.to) : d.to;
    setPick(null);
    // a page without text says so in the bar; a click without dragging says nothing
    if (!runs || runs.length === 0) return;
    const sel = selectText(runs, d.from, end, measureChar);
    if (sel) {
      session.say(null);
      session.addTextComment(commentKind, sel);
    } else if (Math.hypot(end.x - d.from.x, end.y - d.from.y) * zoom > DRAG_PX) session.say(t.nothingSelected);
  };

  /** A click while aligning: the point asked for, in its own page's units, snapped to that page's drawing. */
  const pickForAlignment = (clientX: number, clientY: number) => {
    const at = pagePoint(clientX, clientY);
    if (!at || !pair || !next) return;
    let q: Point = at;
    if (next.page === 'hier') {
      const f = st.snapOn && index ? snap(index, at, SNAP_PX / zoom) : null;
      q = f?.p ?? at;
    } else {
      const back = invertSimilarity(pair.ausrichtung);
      const there = applySimilarity(back, at);
      const f = st.snapOn && otherIndex ? snap(otherIndex, there, (SNAP_PX / zoom) * Math.hypot(back.a, back.b)) : null;
      q = f?.p ?? there;
    }
    const r = session.comparePick(q);
    if (r?.ok) sayAligned(session, r, t.compare);
  };

  const onClick = (e: MouseEvent<HTMLDivElement>) => {
    shell.current?.focus({ preventScroll: true });
    if (aligning) {
      pickForAlignment(e.clientX, e.clientY);
      return;
    }
    if (namingField) {
      const p = pagePoint(e.clientX, e.clientY);
      if (p) void session.nameCorner(p);
      return;
    }
    if (framingSymbol) {
      const p = pagePoint(e.clientX, e.clientY);
      if (p) void session.symbolCorner(p);
      return;
    }
    if (symbolView && tool === 'zaehlen') {
      // proposals are no count: a click ticks the proposal under it (one already counted stays as it is), else nothing
      const p = pagePoint(e.clientX, e.clientY);
      const hit = p && symbolProposals && symbolView.step === 'vorschlaege' ? proposalAt(symbolProposals, page, p) : null;
      if (hit && !symbolCounted?.has(hit.id)) session.chooseSymbol(hit.id, symbolView.chosen[hit.id] !== true);
      return;
    }
    if (roomView) {
      // a click into a room: its boundary is searched and proposed; nothing is drawn yet
      const p = pagePoint(e.clientX, e.clientY);
      if (p) void session.roomClick(p);
      return;
    }
    if (tool === 'zoom') {
      zoomAt(stepZoom(zoom, e.shiftKey ? -1 : 1), e.clientX, e.clientY);
      return;
    }
    if (commentKind === 'notiz' || commentKind === 'text') {
      // a note or free text goes on the page, never on the ground beside it
      const r = sheet.current?.getBoundingClientRect();
      const onSheet = !r || r.width === 0 || (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom);
      const p = pagePoint(e.clientX, e.clientY);
      if (p && onSheet) session.addPointComment(commentKind, p);
      return;
    }
    if (!drawing || !model) return;
    const raw = pagePoint(e.clientX, e.clientY);
    if (!raw) return;
    const f = snapped(raw);
    session.addPoint(f?.p ?? raw, f?.art ?? null, view?.matrix);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (aligning) {
      if (e.key === 'Escape') session.cancelAlign();
      else if (e.key === 'Backspace') {
        e.preventDefault();
        session.undoComparePick();
      } else if (e.key === 'Enter') {
        e.preventDefault();
        const r = session.align();
        if (r.ok) sayAligned(session, r, t.compare);
      }
      return;
    }
    if (namingField) {
      // Esc takes the first corner back, then leaves „Seiten benennen“
      if (e.key === 'Escape') {
        if (naming?.corner) session.cancelNameCorner();
        else session.endNaming();
      }
      return;
    }
    if (symbolView && e.key === 'Escape') {
      // the frame's first corner back, then „Gleiche finden“ closed: nothing is counted
      if (symbolView.corner) session.cancelSymbolCorner();
      else session.endSymbolSearch();
      return;
    }
    if (roomView) {
      // Esc discards the proposal, Enter takes it over; nothing else is drawn in this form
      if (e.key === 'Escape' && roomView.klick) session.discardRoom();
      else if (e.key === 'Enter' && roomView.ergebnis?.ok) {
        e.preventDefault();
        session.confirmRoom();
      } else if (e.key === 'Escape') session.select(null);
      return;
    }
    if (e.key === 'Escape') {
      if (draft.points.length > 0) session.cancelDraft();
      else {
        session.select(null);
        session.selectComment(null);
        session.selectRegion(null);
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      session.finish();
    } else if (e.key === 'Backspace' && draft.points.length > 0) {
      e.preventDefault();
      session.undoPoint();
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && selected && draft.points.length === 0) {
      e.preventDefault();
      session.remove(selected);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && st.selectedComment && draft.points.length === 0) {
      e.preventDefault();
      session.removeComment(st.selectedComment);
    } else if ((e.key === 'Delete' || e.key === 'Backspace') && st.selectedRegion && draft.points.length === 0) {
      e.preventDefault();
      session.removeRegion(st.selectedRegion);
    }
  };

  /** The dashed draft: the points so far and the pointer; a rectangle as its four corners. */
  const draftPoints = (): Point[] => {
    const tip = cursor ? (cursor.snap?.p ?? cursor.p) : null;
    const rect = (tool === 'flaeche' || tool === 'umfang' || tool === 'wolke' || tool === 'abzug') && st.shape === 'rechteck';
    if (rect && draft.points[0] && tip) return rectangleCorners(draft.points[0], tip, view?.matrix);
    // a region's sides, and a bar's, run along the page's axes
    if ((tool === 'ausschnitt' || tool === 'schwaerzen') && draft.points[0] && tip) return rectCorners(regionRect(draft.points[0], tip));
    return tip ? [...draft.points, tip] : [...draft.points];
  };
  const closedDraft = tool === 'flaeche' || tool === 'umfang' || tool === 'wolke' || tool === 'abzug' || tool === 'ausschnitt' || tool === 'schwaerzen';
  /** While a radius or diameter is drawn: the circle its points and the pointer give, once they are as many as its way takes. */
  const draftCircle = (() => {
    if ((tool !== 'radius' && tool !== 'durchmesser') || !vm || !cursor || draft.points.length === 0) return null;
    const punkte = [...draft.points, cursor.snap?.p ?? cursor.p];
    if (punkte.length !== circlePoints(st.circleBy)) return null;
    const c = circleOf({ art: tool, punkte });
    return c.ok ? circleOn(vm, c) : null;
  })();
  const width = size.width * zoom;
  const height = size.height * zoom;
  const chosen = session.selectedMarking();
  const hit = st.search.current !== null ? st.search.hits[st.search.current] : undefined;

  return (
    <div
      ref={shell}
      data-plan-canvas={tool}
      data-plan-drawing={drawing || aligning || commentKind === 'notiz' || commentKind === 'text' ? '' : undefined}
      // the plan is worked with pointer and keys (Enter, Esc, Backspace, Delete)
      role="application"
      // biome-ignore lint/a11y/noNoninteractiveTabindex: keyboard (Enter, Esc, Backspace, Delete) works on the plan
      tabIndex={0}
      aria-label={doc ? t.pageOf(page, st.pages) : t.loads}
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={() => {
        drag.current = null;
        setPick(null);
      }}
      onPointerLeave={() => {
        if (drag.current?.kind === 'pan') drag.current = null;
        setCursor(null);
        session.pointerOver(undefined);
      }}
      onMouseDown={(e) => {
        // no browser auto-scroll on the middle button
        if (e.button === 1) e.preventDefault();
      }}
      onAuxClick={(e) => {
        if (e.button === 1) e.preventDefault();
      }}
      onClick={onClick}
      onDoubleClick={() => {
        // counting: two quick clicks are two marks, never the end
        if (tool !== 'zaehlen') session.finish();
      }}
    >
      <div ref={ground} data-plan-ground="" data-plan-margin={margin ? '' : undefined}>
        <div ref={sheet} data-plan-sheet="" style={{ width, height }}>
          <canvas ref={canvas} style={{ left: peek.x, top: peek.y }} />
          {cmp ? (
            // the two hues of the comparison, as the layout draws them; read when the plan is drawn
            <>
              <span data-plan-compare-hue="alt" ref={altHue} hidden />
              <span data-plan-compare-hue="neu" ref={neuHue} hidden />
            </>
          ) : null}
          {vm ? <CommentHighlights comments={pageComments} vm={vm} width={width} height={height} /> : null}
          {vm ? (
            <svg width={width} height={height} aria-hidden="true" data-plan-overlay="">
              {hit?.rect && hit.page === page ? (
                <rect x={hit.rect[0] * zoom - 2} y={hit.rect[1] * zoom - 2} width={(hit.rect[2] - hit.rect[0]) * zoom + 4} height={(hit.rect[3] - hit.rect[1]) * zoom + 4} data-plan-hit="" />
              ) : null}
              {pageRegions.map((r) => (
                <RegionFrame key={r.id} corners={rectCorners(r.rechteck).map((q) => on(vm, q))} label={t.regionLabel(r.name, scaleWord(r.kalibrierung, t))} selected={r.id === st.selectedRegion} />
              ))}
              {/* the marks to blacken, under the markings (those stay valid on a page drawn as a picture); not shown while „Schwärzen“ is not released */}
              {redactionReleased() ? <RedactionMarks bars={barsOn(redactions, page)} vm={vm} preview={st.redact.preview} word={t.redact.markWord} /> : null}
              {/* the recognised words of a scan (PW15), thin, under the markings */}
              {recognisedHere && st.recognition.show ? <RecognisedWords page={recognisedHere} vm={vm} title={t.recognition.wordTitle} /> : null}
              {visible.map((m) => {
                const row = markupRow(m, calibration, regions);
                return (
                  <Marking
                    key={m.id}
                    m={m}
                    vm={vm}
                    selected={m.id === selected}
                    value={rowValueText(row)}
                    deductions={row.abzuege}
                    problemSign={t.deductionProblemSign}
                    circleLabel={m.art === 'durchmesser' ? t.diameterLabel : t.radiusLabel}
                    {...(m.art === 'legende' && m.ausWerkzeugen ? { legend: toolLegend(markups, session.markings.calibrations, page, regions) } : {})}
                  />
                );
              })}
              <CommentMarks comments={pageComments} vm={vm} selected={st.selectedComment} pick={pick} sheetWidth={width} />
              {/* a text and a stamp move as a whole: a handle on their one point would stand over their word */}
              {chosen && drawn(chosen, st) && chosen.art !== 'stempel' && chosen.art !== 'text'
                ? [...chosen.punkte, ...(chosen.abzuege ?? []).flatMap((d) => d.punkte)].map((p, i) => {
                    const q = on(vm, p);
                    return <rect key={`h${i}-${p.x}-${p.y}`} x={q.x - 4} y={q.y - 4} width={8} height={8} data-plan-handle="" />;
                  })
                : null}
              {st.selectedRegion
                ? pageRegions
                    .filter((r) => r.id === st.selectedRegion)
                    .flatMap((r) => rectCorners(r.rechteck))
                    .map((p, i) => {
                      const q = on(vm, p);
                      return <rect key={`rh${i}-${p.x}-${p.y}`} x={q.x - 4} y={q.y - 4} width={8} height={8} data-plan-handle="" />;
                    })
                : null}
              {symbolProposals && symbolCounted ? (
                <SymbolProposals proposals={symbolProposals} page={page} vm={vm} counted={symbolCounted} chosen={symbolView?.chosen ?? {}} words={t.symbolSearch} />
              ) : null}
              {st.room ? <RoomProposal room={st.room} page={page} vm={vm} words={t.room} /> : null}
              {framingSymbol ? (
                symbolView?.corner && cursor ? (
                  <path data-plan-draft="" d={pathD(rectCorners(regionRect(symbolView.corner, cursor.p)).map((q) => on(vm, q)), true)} fill="none" stroke="currentColor" strokeWidth={1.5} strokeDasharray="6 4" />
                ) : null
              ) : symbolView && tool === 'zaehlen' ? null : tool === 'zaehlen' ? (
                <>
                  {draft.points.map((p, i) => {
                    const q = on(vm, p);
                    return (
                      <text key={`z${i}-${p.x}-${p.y}`} x={q.x} y={q.y} fill="currentColor" fontSize={SYMBOL_PX} fontWeight={700} textAnchor="middle" dominantBaseline="central" data-plan-count-mark="neu">
                        {st.symbol}
                      </text>
                    );
                  })}
                  {cursor ? (
                    <text x={on(vm, cursor.p).x} y={on(vm, cursor.p).y} fill="currentColor" fontSize={SYMBOL_PX} fontWeight={700} textAnchor="middle" dominantBaseline="central" data-plan-cursor="">
                      {st.symbol}
                    </text>
                  ) : null}
                </>
              ) : draft.points.length > 0 ? (
                <path data-plan-draft="" d={pathD(draftPoints().map((p) => on(vm, p)), closedDraft)} fill="none" stroke="currentColor" strokeWidth={1.5} strokeDasharray="6 4" />
              ) : null}
              {draftCircle ? <path data-plan-draft="" d={circleD(draftCircle.mitte, draftCircle.r)} fill="none" stroke="currentColor" strokeWidth={1.2} strokeDasharray="6 4" /> : null}
              {tool === 'winkel' && draft.points.length === 2 && cursor ? (
                <text x={on(vm, draft.points[1] as Point).x + 22} y={on(vm, draft.points[1] as Point).y - 14} fill="currentColor" fontSize={11} data-plan-draft-value="">
                  {(() => {
                    const deg = angleDegrees(draft.points[0] as Point, draft.points[1] as Point, cursor.snap?.p ?? cursor.p);
                    return deg === null ? '' : `${deg.toFixed(1).replace('.', ',')}°`;
                  })()}
                </text>
              ) : null}
              {aligning && pair && cmp
                ? cmp.picks.flatMap((x, i) =>
                    (['hier', 'dort'] as const).flatMap((where) => {
                      const p = x[where];
                      if (!p) return [];
                      const role: CompareRole = where === 'hier' ? pair.offen : pair.offen === 'neu' ? 'alt' : 'neu';
                      const q = on(vm, where === 'hier' ? p : applySimilarity(pair.ausrichtung, p));
                      return [
                        <g key={`p${i}-${where}`} data-plan-compare-point={role}>
                          <circle cx={q.x} cy={q.y} r={6} fill="none" stroke="currentColor" strokeWidth={2} />
                          <path d={`M ${q.x - 9} ${q.y} h 18 M ${q.x} ${q.y - 9} v 18`} stroke="currentColor" strokeWidth={1} />
                          <text x={q.x + 9} y={q.y - 9} fill="currentColor" fontSize={12} fontWeight={700}>
                            {t.compare.pointLabel(i + 1, t.compare.role[role] ?? role)}
                          </text>
                        </g>,
                      ];
                    }),
                  )
                : null}
              {naming && fieldsHere
                ? NAME_FIELD_KINDS.flatMap((k) => {
                    const r = fieldsHere[k];
                    return r ? [<NameFieldFrame key={`feld-${k}`} kind={k} corners={rectCorners(r).map((q) => on(vm, q))} label={t.pageNames.fieldOnPlan(t.pageNames.fieldWord[k] ?? k)} />] : [];
                  })
                : null}
              {namingField && naming?.corner && cursor ? (
                <path data-plan-draft="" d={pathD(rectCorners(regionRect(naming.corner, cursor.p)).map((q) => on(vm, q)), true)} fill="none" stroke="currentColor" strokeWidth={1.5} strokeDasharray="6 4" />
              ) : null}
              {cursor?.snap ? (
                <g data-plan-snap={cursor.snap.art}>
                  <rect x={on(vm, cursor.snap.p).x - 5} y={on(vm, cursor.snap.p).y - 5} width={10} height={10} fill="none" stroke="currentColor" strokeWidth={1.5} />
                  <text x={on(vm, cursor.snap.p).x + 8} y={on(vm, cursor.snap.p).y + 14} fill="currentColor" fontSize={11}>
                    {t.snapKind[cursor.snap.art]}
                  </text>
                </g>
              ) : null}
            </svg>
          ) : null}
          {vm ? <NoteBoxes comments={pageComments} vm={vm} selected={st.selectedComment} sheetWidth={width} onChoose={(id) => session.selectComment(id)} /> : null}
        </div>
      </div>
    </div>
  );
}
