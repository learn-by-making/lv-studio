/**
 * The Fahrplan of the frame: the open Workflow as a
 * reduced node graph. The LVZ is one long stop, a capsule standing upright, every line arrives at it
 * on its own height; sources at the left (○, with their file), steps between (◇ übersetzt, □ Arbeit),
 * what goes out as branches at the right (■, with its file, dashed while not written). Track 5 px
 * at right angles, dotted where it starts at a stop that is not current. A line is one of the 14
 * families, coloured as in the Baukasten, and carries the family's three letters on a plaque
 * where it starts, never colour alone.
 *
 * Where everything stands is `netLayout()` (packages/stapel), pure and tested, the stops' names too
 * (`netLabelBox`: where the lines cross them least); this part only draws, in grid units scaled here.
 *
 * It fits its window: on opening, on another Workflow and on every change of the window's size the
 * map is scaled to the room it has (`fitScale`, never larger than drawn), the names included, but
 * never below `NET_LEAST` (60 %, still readable); below that the window scrolls (`shownScale`). The
 * layout's „Einpassen“ (`whole`) fits the whole map even below that. Ctrl + mouse wheel zooms from
 * there around the pointer (as the Baukasten does) and leaves „Einpassen“ (`onWholeEnd`); the next
 * change of size fits it again. Like every shared part it writes no class, no colour and no word: the
 * track and the plaques carry `data-line` and `data-fam` (the family, the attribute the Baukasten's
 * colours read), a stop `data-stop-kind`, `data-state`,
 * `data-current`, `data-frozen`, a piece of track `data-stale`; the layout's CSS draws them and the
 * words come from the layout's texts (`texts.transitMap.net`). The open Spur's marks come from
 * `useRunMarks()` (`runMarksOf`), never computed here.
 *
 * A stop is a button (Tab, Enter, Space) and opens what a station opens: in the
 * LV-Erstellung the block at its node (its page or the general station view), elsewhere the
 * station's page or, without one, the Baukasten (`onStation`).
 */
import { type NavTarget, useStack, useStore, withLiveGraph } from '@lv-studio/app-state';
import { countManualChanges } from '@lv-studio/lv-model';
import { isFamilyLine, isLvTrack, type NetMap, type NetStop, netLabelBox, netLayout, netLinesOf, trackTitle, workflowNodesOf } from '@lv-studio/stapel';
import { familyInfo, mainLvBlock } from '@lv-studio/workflow';
import { type KeyboardEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { Bar } from '../controls/kit.js';
import { navigate } from './frame.js';
import { clampZoom } from './graph-zoom.js';
import { stationForBlock } from './level.js';
import { useRunMarks } from './refresh.js';
import { KIT_WINDOW_ID, minimizeWindow, TRANSIT_WINDOW_ID } from './window-frame.js';
import { useLvStation } from './workflow-tabs.js';

export interface NetMapProps {
  /** A block without a page of its own outside the LV-Erstellung: the layout shows it in the Baukasten. */
  onStation: (track: string, block: string) => void;
  /** Whether the legend „Linien / Stationen / Zeichen“ is shown (the frame's button „Legende“). */
  legend?: boolean;
  /** „Einpassen“: the whole map in the window, even below `NET_LEAST` (the frame's button). */
  whole?: boolean;
  /** A Ctrl + wheel zoom left „Einpassen“: the layout clears its switch. */
  onWholeEnd?: () => void;
}

/* The grid in pixels. */
const COL = 150;
const ROW = 38;
const LEFT = 84;
const TOP = 54;
const x = (col: number) => LEFT + col * COL;
const y = (row: number) => TOP + row * ROW;

/** A rectangle of the drawing, in its own pixels. */
export interface NetBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** The box a stop's name takes in the drawing (`netLabelBox` in pixels). */
function labelRect(s: NetStop) {
  const b = netLabelBox(s);
  return { left: x(b.x1), right: x(b.x2), top: y(b.y1), bottom: y(b.y2), textX: x(b.textX), baseline: y(b.baseline), anchor: b.anchor };
}

/** Everything the drawing paints: track, stops, their names, plaques and file signs, with a margin. */
export function netBounds(map: NetMap): NetBounds {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const g of map.segments) {
    for (const p of g.points) {
      xs.push(x(p.x));
      ys.push(y(p.y));
    }
  }
  for (const s of map.stops) {
    const cx = x(s.column);
    const l = labelRect(s);
    xs.push(l.left, l.right, cx - 12, cx + 12);
    ys.push(l.top, l.bottom, y(s.row) - 14, y(s.rowEnd) + 14);
    if (s.plaque === 'before') xs.push(cx - 12 - PLAQUE);
    if (s.plaque === 'after') xs.push(cx + 12 + PLAQUE);
    if (s.file === 'in') xs.push(cx - 26 - PLAQUE);
    if (s.file && s.file !== 'in') {
      xs.push(cx + 26);
      ys.push(y(s.rowEnd) + 11);
    }
  }
  if (xs.length === 0) return { left: 0, top: 0, width: 0, height: 0 };
  const M = 8;
  const left = Math.min(...xs) - M;
  const top = Math.min(...ys) - M;
  return { left, top, width: Math.max(...xs) + M - left, height: Math.max(...ys) + M - top };
}

/**
 * The scale that shows a drawing of `size` whole in a room of `room`: the smaller of the two ratios,
 * never above 1 (the map is not drawn larger than its own size) and never below the zoom's least.
 * Without a room (not measured yet, or nothing to fit) it is 1.
 */
export function fitScale(size: { width: number; height: number }, room: { width: number; height: number } | null): number {
  if (!room || room.width <= 0 || room.height <= 0 || size.width <= 0 || size.height <= 0) return 1;
  return clampZoom(Math.min(1, room.width / size.width, room.height / size.height));
}

/** The least scale the Fahrplan fits itself to: below it the names are hard to read, the window scrolls. */
export const NET_LEAST = 0.6;

/**
 * The scale the Fahrplan is shown at without a zoom: the fitted one (`fitScale`, never above 1), but
 * never below `NET_LEAST`; with `whole` („Einpassen“) the fitted one even below it.
 */
export function shownScale(size: { width: number; height: number }, room: { width: number; height: number } | null, whole: boolean): number {
  const fit = fitScale(size, room);
  return whole ? fit : Math.max(fit, NET_LEAST);
}

/** The shape of a stop by its kind; a capsule spans its rows. */
function Shape({ s }: { s: NetStop }) {
  const cx = x(s.column);
  const cy = y(s.row);
  if (s.kind === 'kapsel') {
    const top = y(s.row) - 14;
    return <rect data-shape="" x={cx - 10} y={top} width={20} height={y(s.rowEnd) + 14 - top} rx={10} />;
  }
  if (s.kind === 'eingang') return <circle data-shape="" cx={cx} cy={cy} r={6.5} />;
  if (s.kind === 'uebersetzt') return <rect data-shape="" x={cx - 6} y={cy - 6} width={12} height={12} transform={`rotate(45 ${cx} ${cy})`} />;
  return <rect data-shape="" x={cx - 6.5} y={cy - 6.5} width={13} height={13} />;
}

/** The area a click finds the stop in: its shape and its name, not only their painted lines. */
function HitArea({ s }: { s: NetStop }) {
  const cx = x(s.column);
  const l = labelRect(s);
  const left = Math.min(cx - 14, l.left - 4);
  const right = Math.max(cx + 14, l.right + 4);
  const top = Math.min(y(s.row) - 14, l.top - 3);
  const bottom = Math.max(y(s.rowEnd) + 14, l.bottom + 3);
  return <rect data-hit="" x={left} y={top} width={right - left} height={bottom - top} />;
}

/** The small file sign: a sheet with a folded corner. */
function FileSign({ at, left, top, title }: { at: NetStop['file']; left: number; top: number; title: string }) {
  return (
    <path data-file="" data-unwritten={at === 'unwritten' ? '' : undefined} d={`M${left} ${top} h6 l4 4 v9 h-10 z M${left + 6} ${top} v4 h4`}>
      <title>{title}</title>
    </path>
  );
}

/** How wide a plaque is: room for a family's three letters. */
const PLAQUE = 30;

/** A line's plaque: its family's letters on the family's colour. */
function Plaque({ line, left, top }: { line: string; left: number; top: number }) {
  return (
    <g data-plaque="" data-line={line} data-fam={line}>
      <rect x={left} y={top} width={PLAQUE} height={16} rx={4} />
      <text x={left + PLAQUE / 2} y={top + 12} textAnchor="middle">
        {line}
      </text>
    </g>
  );
}

function Drawing({
  map,
  bounds,
  scale,
  current,
  nodeName,
  open,
}: {
  map: NetMap;
  bounds: NetBounds;
  scale: number;
  current: string | null;
  nodeName: (id: string | null) => string | null;
  open: (s: NetStop) => void;
}) {
  const { texts } = useDesign();
  const t = texts.transitMap.net;
  const word = (s: string) => texts.node.tier[s] ?? s;
  const width = Math.floor(bounds.width * scale);
  const height = Math.floor(bounds.height * scale);
  const signsOf = (s: NetStop) => [
    ...(s.hand ? [['hand', t.signs.hand, t.signWords.hand] as const] : []),
    ...(s.state === 'fehler' ? [['error', t.signs.error, t.signWords.error] as const] : []),
    ...(s.stale ? [['stale', t.signs.stale, t.signWords.stale] as const] : s.fresh ? [['fresh', t.signs.fresh, t.signWords.fresh] as const] : []),
  ];
  const key = (e: KeyboardEvent, s: NetStop) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    open(s);
  };
  return (
    <svg data-net="" width={width} height={height} viewBox={`${bounds.left} ${bounds.top} ${bounds.width} ${bounds.height}`}>
      {map.segments.map((g) => (
        <path
          key={`${g.from}>${g.to}`}
          data-segment=""
          data-line={g.line}
          data-fam={isFamilyLine(g.line) ? g.line : undefined}
          data-stale={g.stale ? '' : undefined}
          d={g.points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(p.x)} ${y(p.y)}`).join(' ')}
        />
      ))}
      {map.stops.map((s) => {
        const cx = x(s.column);
        const cy = y(s.row);
        const here = current === s.rid;
        const signs = signsOf(s);
        const name = `${s.label}${signs.map((g) => ` ${g[1]}`).join('')}`;
        const label = t.stop(s.label, t.kinds[s.kind] ?? s.kind, nodeName(s.node), word(s.state), signs.map((g) => g[2]));
        const at = labelRect(s);
        return (
          <g
            key={s.rid}
            role="button"
            tabIndex={0}
            data-stop={s.rid}
            data-stop-kind={s.kind}
            data-line={s.line}
            data-fam={isFamilyLine(s.line) ? s.line : undefined}
            data-state={s.state}
            data-signs={signs.length > 0 ? '' : undefined}
            data-current={here ? '' : undefined}
            data-frozen={s.frozen ? '' : undefined}
            data-checkpoint={s.checkpoint ? '' : undefined}
            aria-current={here ? 'true' : undefined}
            aria-label={label}
            onClick={() => open(s)}
            onKeyDown={(e) => key(e, s)}
          >
            <title>{label}</title>
            <HitArea s={s} />
            {here && s.kind !== 'kapsel' ? <circle data-ring="" cx={cx} cy={cy} r={12} /> : null}
            <Shape s={s} />
            <text data-stop-name="" x={at.textX} y={at.baseline} textAnchor={at.anchor}>
              {name}
            </text>
            {s.plaque === 'before' ? <Plaque line={s.line} left={cx - 12 - PLAQUE} top={cy - 8} /> : null}
            {s.plaque === 'after' ? <Plaque line={s.line} left={cx + 12} top={cy - 8} /> : null}
            {s.file === 'in' ? <FileSign at={s.file} left={cx - 26 - PLAQUE} top={cy - 7} title={t.file.in} /> : null}
            {s.file && s.file !== 'in' && s.kind !== 'kapsel' ? (
              <FileSign at={s.file} left={cx + 12} top={cy - 7} title={s.file === 'out' ? t.file.out : t.file.unwritten} />
            ) : null}
            {s.file && s.kind === 'kapsel' ? <FileSign at={s.file} left={cx + 16} top={y(s.rowEnd) - 2} title={t.file.out} /> : null}
          </g>
        );
      })}
    </svg>
  );
}

/** The legend: the families the map uses (letters and name), the four kinds of stop and the capsule, the signs. */
function Legend({ map }: { map: NetMap }) {
  const { texts } = useDesign();
  const t = texts.transitMap.net;
  const l = t.legend;
  return (
    <div data-transit-legend="" data-net-legend="" role="group" aria-label={texts.transitMap.legend}>
      <div data-legend-part="lines">
        <b>{l.lines}</b>
        {netLinesOf(map).map((line) => (
          <span key={line} data-key="line">
            <span data-plaque-key="" data-line={line} data-fam={isFamilyLine(line) ? line : undefined} aria-hidden="true">
              {isFamilyLine(line) ? line : ''}
            </span>
            {isFamilyLine(line) ? familyInfo(line).name : l.neutral}
          </span>
        ))}
      </div>
      <div data-legend-part="stops">
        <b>{l.stops}</b>
        {(['eingang', 'uebersetzt', 'arbeit', 'ausgabe', 'kapsel'] as const).map((k) => (
          <span key={k} data-key="stop">
            <span data-stop-key={k} aria-hidden="true" />
            {t.kinds[k]}
          </span>
        ))}
      </div>
      <div data-legend-part="signs">
        <b>{l.signs}</b>
        {(['hand', 'stale', 'fresh', 'error'] as const).map((k) => (
          <span key={k} data-key="sign">
            <span data-sign-key="" aria-hidden="true">
              {t.signs[k]}
            </span>
            {t.signWords[k]}
          </span>
        ))}
        <span data-key="sign">
          <span data-dotted-key="" aria-hidden="true" />
          {l.dotted}
        </span>
        <span data-key="sign">
          <span data-file-key="" aria-hidden="true" />
          {l.file}
        </span>
        <span data-key="sign">
          <span data-file-key="" data-unwritten="" aria-hidden="true" />
          {l.unwritten}
        </span>
      </div>
    </div>
  );
}

/**
 * Where the Fahrplan stands, in the row under its head: „Ebene: Projekt › VE › Workflow“ with the
 * names (the project's, the VE's, the Workflow's; a project-wide Workflow has no VE), the Workflow it
 * draws in bold and marked as the current place. Names stand here, in the window, never in its head.
 * Read only: the Fahrplan draws one Workflow; a Fahrplan of the project or of a VE does not exist.
 * `data-net-level` with `data-net-level-step` (`project`, `ve`, `workflow`).
 */
export function NetMapLevel() {
  const { texts } = useDesign();
  const t = texts.transitMap;
  const stack = useStack((s) => s.stack);
  const active = useStack((s) => s.activeTrack);
  const track = stack ? (stack.tracks.find((x) => x.id === active) ?? stack.tracks.find((x) => isLvTrack(x)) ?? null) : null;
  if (!stack || !track) return null;
  const trade = track.trade ? stack.trades.find((g) => g.id === track.trade) : undefined;
  return (
    <Bar data={{ 'data-net-level': '' }}>
      <nav aria-label={t.level}>
        <span data-net-level-word="">{`${t.level}:`}</span>
        <span data-net-level-step="project">{stack.name}</span>
        {trade ? (
          <>
            <span data-net-level-sep="" aria-hidden="true">
              ›
            </span>
            <span data-net-level-step="ve">{trade.name}</span>
          </>
        ) : null}
        <span data-net-level-sep="" aria-hidden="true">
          ›
        </span>
        <span data-net-level-step="workflow" aria-current="location">
          {track.name}
        </span>
      </nav>
    </Bar>
  );
}

/** The Fahrplan of the open Workflow (the LV-Erstellung of the open Gewerk, or the Spur open now). */
export function NetMapView({ onStation, legend = false, whole = false, onWholeEnd }: NetMapProps) {
  const { texts, classes } = useDesign();
  const t = texts.transitMap;
  const stack = useStack((s) => s.stack);
  const active = useStack((s) => s.activeTrack);
  const live = useStore((s) => s.workflow);
  const positions = useStore((s) => s.project?.positions);
  const marks = useRunMarks();
  const shown = useLvStation();
  const current = shown.workflow?.node && shown.station ? `${shown.workflow.node}/${shown.station.id}` : (shown.station?.id ?? null);
  const shownStack = stack ? withLiveGraph(stack, active, live) : null;
  const track = shownStack ? (shownStack.tracks.find((x) => x.id === active) ?? shownStack.tracks.find((x) => isLvTrack(x)) ?? null) : null;
  const isOpen = track !== null && track.id === active;
  const main = track ? mainLvBlock(track.workflow) : undefined;
  const mainRid = main ? [...main.path, main.block.id].join('/') : null;
  const handEdited = isOpen && mainRid !== null && countManualChanges(positions ?? []) > 0;
  const map = useMemo(
    () => (track ? netLayout(track, isOpen ? { changed: marks.changed, hand: new Set(handEdited && mainRid ? [mainRid] : []) } : {}) : null),
    [track, isOpen, marks.changed, handEdited, mainRid],
  );
  const bounds = useMemo(() => (map ? netBounds(map) : null), [map]);
  const scroller = useRef<HTMLDivElement>(null);
  const hasStops = (map?.stops.length ?? 0) > 0;
  // The room the map has: measured on opening and on every change of its window's size.
  const [room, setRoom] = useState<{ width: number; height: number } | null>(null);
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !hasStops) return;
    // The box's own size, not its inner one: a scroll bar that comes with a zoom changes no room.
    const measure = () => setRoom((r) => (r && r.width === el.offsetWidth && r.height === el.offsetHeight ? r : { width: el.offsetWidth, height: el.offsetHeight }));
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    ro?.observe(el);
    return () => ro?.disconnect();
  }, [hasStops]);
  // Ctrl + wheel zooms from the fitted scale; a zoom holds only for the room and the Workflow it was
  // made in, so a new room or another Workflow fits the map again. „Einpassen“ drops a zoom; a zoom
  // made while it is on leaves it (`onWholeEnd`) and holds.
  const fitKey = `${room?.width ?? 0}x${room?.height ?? 0}:${track?.id ?? ''}`;
  const [zoomed, setZoomed] = useState<{ key: string; scale: number } | null>(null);
  useEffect(() => {
    if (whole) setZoomed(null);
  }, [whole]);
  const fit = bounds ? shownScale(bounds, room, whole) : 1;
  const scale = zoomed?.key === fitKey && !whole ? zoomed.scale : fit;
  const scaleNow = useRef({ scale, key: fitKey, whole, onWholeEnd });
  scaleNow.current = { scale, key: fitKey, whole, onWholeEnd };
  const anchor = useRef<{ px: number; py: number; mx: number; my: number } | null>(null);
  useEffect(() => {
    const el = scroller.current;
    if (!el || !hasStops) return;
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      const { scale: before, key, whole: wholeNow, onWholeEnd: end } = scaleNow.current;
      const next = clampZoom(before * Math.exp(-e.deltaY * 0.0015));
      if (next === before) return;
      // The point of the map under the pointer stays under it.
      anchor.current = { px: (el.scrollLeft + mx) / before, py: (el.scrollTop + my) / before, mx, my };
      setZoomed({ key, scale: next });
      if (wholeNow) end?.();
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, [hasStops]);
  useLayoutEffect(() => {
    const el = scroller.current;
    const a = anchor.current;
    if (!el || !a) return;
    anchor.current = null;
    el.scrollLeft = a.px * scale - a.mx;
    el.scrollTop = a.py * scale - a.my;
  }, [scale]);
  // The stop shown now stays in sight: the map scrolls sideways to it when it lies outside.
  const here = map?.stops.find((s) => s.rid === current);
  const hereX = here && bounds ? (x(here.column) - bounds.left) * scale : null;
  useEffect(() => {
    const el = scroller.current;
    if (!el || hereX === null) return;
    if (hereX < el.scrollLeft + 60 || hereX > el.scrollLeft + el.clientWidth - 100) el.scrollLeft = Math.max(0, hereX - el.clientWidth / 2);
  }, [hereX]);
  if (!stack || !track || !map) return <p className={classes.quiet}>{t.noProject}</p>;
  const nodes = new Map(workflowNodesOf(track).map((n) => [n.id, n.label]));
  const nodeName = (id: string | null) => (id ? (nodes.get(id) ?? id) : null);
  const trade = track.trade;
  // A stop opens what a station of the line Fahrplan opens (the Fahrplan's frame goes small where it
  // would cover what opens; an open Baukasten window goes small too).
  const toPage = (target: NavTarget) => {
    navigate(target);
    minimizeWindow(KIT_WINDOW_ID);
  };
  const open = (s: NetStop) => {
    minimizeWindow(TRANSIT_WINDOW_ID);
    if (s.node) {
      toPage({ kind: 'workflow', phase: track.phase, track: track.id, trade, node: s.node, station: s.block });
      return;
    }
    const station = stationForBlock(s.definition, track.phase);
    if (station) toPage({ kind: 'workflow', phase: track.phase, track: track.id, trade, station });
    else onStation(track.id, s.block);
  };
  const title = trackTitle(stack, track);
  return (
    <div data-transit-map="" data-net-map="" role="group" aria-label={t.net.area(title)}>
      {map.stops.length === 0 ? (
        <p className={classes.quiet}>{t.net.empty}</p>
      ) : (
        <div data-net-scroll="" ref={scroller}>
          <Drawing map={map} bounds={bounds ?? netBounds(map)} scale={scale} current={current} nodeName={nodeName} open={open} />
        </div>
      )}
      {legend ? <Legend map={map} /> : null}
    </div>
  );
}
