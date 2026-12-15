/**
 * The Fahrplan of the frame (NE3): the simple picture of the level the Baukasten shows, for the planner
 * who is not at home with computers. Its stops are exactly the Bausteine the Baukasten shows on that level,
 * in the order of the run, joined by the same wires (`useShownLevel()`, from the one derivation
 * `levelView()`); one navigation moves both. Default is the open Workflow; one level up, entered on purpose
 * (the VE's name in the row „Ebene“, or the Baukasten's crumbs), the stops are the Workflows of the
 * Vergabeeinheit and the line their connections.
 *
 * Very reduced: a line, each stop with the sign of its Art (`roleOf`, the Baukasten's `ArtShape`: ◇ Übersetzer,
 * □ Hauptbaustein, ■ Ausgabe, △ Ansicht, ○ Strukturbaustein) and its name, its state in a word below
 * (`nodeState()`, as the Baukasten's node has it). A Workflow one level up is a capsule with its name: Workflows
 * have no sign. A line wears the colour of its Datenart, as the Baukasten's cable does (`data-fam`, NF3), and every
 * corner of it is round (`roundedPath`); a Baustein with a Prüfpunkt has its sign ◆ at its output (open, or
 * confirmed with ✓; `NodeState.checkpoint`). No plugs, no Datenart's name, no settings, no ids: everything else
 * stays in the Baukasten.
 *
 * A stop is a button (Tab, Enter, Space): it opens what the Baustein opens (`openLevelBlock`: its page by
 * `surfaceTarget()`, else what it gave, else the Baukasten with it chosen) and chooses it, so „Eigenschaften“
 * shows it. IN and OUT list their files under the stop instead (`BoundaryFiles`, NF1); one level up a
 * Workflow is only chosen — Workflows are switched by the tabs alone.
 *
 * Where everything stands is `levelLine()` (packages/workflow), pure and tested; this part draws it, in grid
 * units scaled here. It fits its window: on opening, on another level and on every change of the window's
 * size the map is scaled to the room it has (`fitScale`, never larger than drawn), but never below
 * `NET_LEAST` (60 %); below that the window scrolls (`shownScale`). The layout's „Einpassen“ (`whole`) fits
 * the whole map even below that. Ctrl + mouse wheel zooms around the pointer and leaves „Einpassen“
 * (`onWholeEnd`). Like every shared part it writes no class, no colour and no word: a stop `data-stop` with
 * `data-stop-art` (its sign) or `data-stop-workflow`, `data-state`, `data-current`, `data-frozen` with the pin
 * `data-stop-frozen` on `data-pin-ground` (its result held, „festgehalten“ also in its name), its Prüfpunkt
 * `data-stop-checkpoint` (`open`/`confirmed`), the track `data-segment` with its family `data-fam`; the words come
 * from the layout's texts (`texts.transitMap.net`, `texts.refresh`).
 */
import { isBoundary, useStack, useStore } from '@lv-studio/app-state';
import { isLvTrack, type Track, workflowNodesOf } from '@lv-studio/stapel';
import { type BlockInstance, type BlockRole, definitionOf, instanceLabel, type LevelLine, levelLine, pathNames, portFamily, reportId, ROLE_NAME, ROLE_ORDER, roleOf, WORKFLOW_NODE_ID } from '@lv-studio/workflow';
import { type KeyboardEvent, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useDesign } from '../controls/design.js';
import { Bar } from '../controls/kit.js';
import { ArtShape } from './art-sign.js';
import { PinShape, PinSign } from './pin-sign.js';
import { clampZoom } from './graph-zoom.js';
import { showProjectLevel } from './project-graph.js';
import { useSelection, select } from './selection.js';
import { openLevelBlock, type ShownLevel, useLevelStates, useShownLevel } from './shown-level.js';
import { KIT_WINDOW_ID, minimizeWindow, TRANSIT_WINDOW_ID } from './window-frame.js';
import { useLvStation } from './workflow-tabs.js';
import { BoundaryFiles } from './boundary-files.js';
import { roundedPath } from './net-path.js';

export interface NetMapProps {
  /** Whether the legend is shown (the frame's button „Legende“). */
  legend?: boolean;
  /** „Einpassen“: the whole map in the window, even below `NET_LEAST` (the frame's button). */
  whole?: boolean;
  /** A Ctrl + wheel zoom left „Einpassen“: the layout clears its switch. */
  onWholeEnd?: () => void;
}

/* The grid in pixels. */
const COL = 170;
const ROW = 64;
const LEFT = 90;
const TOP = 34;
const x = (col: number) => LEFT + col * COL;
const y = (row: number) => TOP + row * ROW;
/** How wide a character of a name is drawn (13 px type), for the room a name takes. */
const CHAR = 7;

/** A rectangle of the drawing, in its own pixels. */
export interface NetBounds {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Everything the drawing paints: track, stops, their names above and their state words below, with a margin. */
export function netBounds(line: Pick<LevelLine, 'stops' | 'segments'>, labelOf: (id: string) => string): NetBounds {
  const xs: number[] = [];
  const ys: number[] = [];
  for (const g of line.segments) {
    for (const p of g.points) {
      xs.push(x(p.x));
      ys.push(y(p.y));
    }
  }
  for (const s of line.stops) {
    const half = Math.max(16, (labelOf(s.id).length * CHAR) / 2);
    xs.push(x(s.column) - half, x(s.column) + half);
    ys.push(y(s.row) - 31, y(s.row) + 29);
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

/** The name of a block of the level, by id (`instanceLabel`). */
export const labelIn =
  (level: ShownLevel) =>
  (id: string): string => {
    const b = level.view.blocks.find((x) => x.id === id);
    return b ? instanceLabel(b) : id;
  };

/** A block's Art (`roleOf`, an own block by its definition); a block this build does not know is drawn as an Übersetzer. */
const artOf = (b: BlockInstance): BlockRole => roleOf(definitionOf(b) ?? b.definition) ?? 'uebersetzer';

/** Whether a stop is a Workflow of the upper level: drawn as a capsule with its name, without a sign. */
const isWorkflowStop = (level: ShownLevel, b: BlockInstance) => level.upper && b.definition === WORKFLOW_NODE_ID;

/** The shape of a stop: the sign of its Art, as the Baukasten draws it, centred on the stop; a Workflow a capsule. */
function Shape({ cx, cy, art }: { cx: number; cy: number; art: BlockRole | 'workflow' }) {
  if (art === 'workflow') return <rect data-shape="" x={cx - 15} y={cy - 8} width={30} height={16} rx={8} />;
  return (
    <svg data-shape-box="" x={cx - 9} y={cy - 9} width={18} height={18} viewBox="0 0 12 12" overflow="visible">
      <circle data-shape-ground="" cx="6" cy="6" r="6.4" />
      <ArtShape role={art} />
    </svg>
  );
}

/**
 * The Prüfpunkt ◆ at a Baustein's output, on its line to the right of the sign: open a plain ◆, confirmed a ◆ with
 * ✓ beside it — told apart by the ✓, never by colour alone; its words are the tooltip, and the stop's name says them.
 */
function CheckpointMark({ cx, cy, state, word }: { cx: number; cy: number; state: 'open' | 'confirmed'; word: string }) {
  // Beyond the ring of the stop marked now (r 12.5), on the line.
  const mx = cx + 21;
  return (
    <g data-stop-checkpoint={state}>
      <title>{word}</title>
      <polygon data-checkpoint-sign="" points={`${mx},${cy - 6} ${mx + 6},${cy} ${mx},${cy + 6} ${mx - 6},${cy}`} />
      {state === 'confirmed' ? <path data-checkpoint-done="" d={`M${mx + 5} ${cy - 9} l2.5 2.5 l5 -5.5`} /> : null}
    </g>
  );
}

/**
 * A held result („Ergebnis festhalten“) at a stop: the pin left of it on the line, on the sheet's ground, mirrored to
 * the Prüfpunkt's ◆; its word „festgehalten“ is in the stop's name too, so the paler stop never says it alone.
 */
function HeldMark({ cx, cy, word }: { cx: number; cy: number; word: string }) {
  const mx = cx - 21;
  return (
    <g data-stop-frozen="">
      <title>{word}</title>
      <circle data-pin-ground="" cx={mx} cy={cy} r={7.5} />
      <g transform={`translate(${mx - 7} ${cy - 7}) scale(0.875)`} fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">
        <PinShape />
      </g>
    </g>
  );
}

function Drawing({
  level,
  line,
  bounds,
  scale,
  current,
  onBoundary,
}: {
  level: ShownLevel;
  line: LevelLine;
  bounds: NetBounds;
  scale: number;
  current: string | null;
  /** IN or OUT was pressed: the map lists its files under it (NF1). */
  onBoundary: (id: string) => void;
}) {
  const { texts } = useDesign();
  const t = texts.transitMap.net;
  const cp = texts.refresh;
  const states = useLevelStates(level);
  const word = (stage: string) => texts.node.tier[stage] ?? stage;
  const width = Math.floor(bounds.width * scale);
  const height = Math.floor(bounds.height * scale);
  const blocks = new Map(level.view.blocks.map((b) => [b.id, b]));
  const open = (id: string) => {
    const b = blocks.get(id);
    // IN and OUT list their files in place; a Workflow one level up is only chosen (NF1): nothing opens.
    if (isBoundary(b) || (b && isWorkflowStop(level, b))) {
      openLevelBlock(level, id);
      if (isBoundary(b)) onBoundary(id);
      return;
    }
    // What opens is not covered: the Fahrplan's frame and an open Baukasten window go small.
    minimizeWindow(TRANSIT_WINDOW_ID);
    minimizeWindow(KIT_WINDOW_ID);
    openLevelBlock(level, id);
  };
  const key = (e: KeyboardEvent, id: string) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    e.preventDefault();
    open(id);
  };
  return (
    <svg data-net="" width={width} height={height} viewBox={`${bounds.left} ${bounds.top} ${bounds.width} ${bounds.height}`}>
      {line.segments.map((g) => (
        <path key={`${g.from}>${g.to}`} data-segment="" data-fam={portFamily(g.kind)} d={roundedPath(g.points.map((p) => ({ x: x(p.x), y: y(p.y) })))} />
      ))}
      {line.stops.map((s) => {
        const b = blocks.get(s.id);
        if (!b) return null;
        const cx = x(s.column);
        const cy = y(s.row);
        const workflow = isWorkflowStop(level, b);
        const art = workflow ? 'workflow' : artOf(b);
        const state = states.get(s.id);
        const stage = state?.stage ?? 'offen';
        const label = instanceLabel(b);
        const here = current === s.id;
        const half = Math.max(16, (label.length * CHAR) / 2);
        // Its Prüfpunkt ◆ at its output, never a word at the Baustein (NF3): open, or confirmed with ✓.
        const checkpoint = state?.checkpoint;
        const checkpointWord = checkpoint === 'open' ? cp.checkpointOpen : checkpoint === 'confirmed' ? cp.checkpointConfirmed : null;
        // A held result is said in the name beside the state („bereit, festgehalten“).
        const said = b.frozen ? `${word(stage)}, ${cp.frozenWord}` : word(stage);
        const name = checkpointWord ? t.stopWithCheckpoint(label, t.kinds[art] ?? art, said, checkpointWord) : t.stop(label, t.kinds[art] ?? art, said);
        return (
          <g
            key={s.id}
            role="button"
            tabIndex={0}
            data-stop={s.id}
            data-stop-art={workflow ? undefined : art}
            data-stop-workflow={workflow ? '' : undefined}
            data-state={stage}
            data-current={here ? '' : undefined}
            data-frozen={b.frozen ? '' : undefined}
            aria-current={here ? 'true' : undefined}
            aria-label={name}
            onClick={() => open(s.id)}
            onKeyDown={(e) => key(e, s.id)}
          >
            <title>{name}</title>
            <rect data-hit="" x={cx - half - 4} y={cy - 31} width={2 * half + 8} height={60} />
            {here ? workflow ? <rect data-ring="" x={cx - 19} y={cy - 11} width={38} height={22} rx={11} /> : <circle data-ring="" cx={cx} cy={cy} r={12.5} /> : null}
            <Shape cx={cx} cy={cy} art={art} />
            {checkpoint && checkpointWord ? <CheckpointMark cx={cx} cy={cy} state={checkpoint} word={checkpointWord} /> : null}
            {b.frozen && !workflow ? <HeldMark cx={cx} cy={cy} word={cp.frozenWord} /> : null}
            <text data-stop-name="" x={cx} y={cy - 18} textAnchor="middle">
              {label}
            </text>
            <text data-stop-state="" x={cx} y={cy + 25} textAnchor="middle">
              {word(stage)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

/** The legend: the five Arten with their signs (the Baukasten's, `ArtShape`; their words `ROLE_NAME`), a Workflow, the pin of a held result, the state word. */
function Legend() {
  const { texts } = useDesign();
  const l = texts.transitMap.net.legend;
  return (
    <div data-transit-legend="" data-net-legend="" role="group" aria-label={texts.transitMap.legend}>
      <div data-legend-part="stops">
        <b>{l.stops}</b>
        {ROLE_ORDER.map((role) => (
          <span key={role} data-key="stop">
            <svg viewBox="0 0 12 12" width="12" height="12" data-art-key={role} aria-hidden="true">
              <ArtShape role={role} />
            </svg>
            {ROLE_NAME[role]}
          </span>
        ))}
        <span data-key="stop">
          <span data-stop-key="workflow" aria-hidden="true" />
          {l.workflow}
        </span>
        <span data-key="held">
          <PinSign />
          {texts.refresh.frozenWord}
        </span>
        <span data-key="state">{l.state}</span>
      </div>
    </div>
  );
}

/** The VE of a Spur, or none (a project-wide Spur). */
function veOf(track: Track): { id: string; name: string } | null {
  const stack = useStack.getState().stack;
  const trade = track.trade ? stack?.trades.find((g) => g.id === track.trade) : undefined;
  return trade ? { id: trade.id, name: trade.name } : null;
}

/** One level up, in the Fahrplan and the Baukasten together: the Workflows of the VE (the row's VE name, a layout's command). */
export function levelUp(): void {
  showProjectLevel(false);
  useStore.getState().kitJump([]);
}

/**
 * Where the Fahrplan stands, in the row under its head: „Ebene: Projekt › VE › Workflow“ with their names
 * (a project-wide Spur has no VE). On a Workflow the VE's name goes one level up (`data-net-level-up`), in
 * the Fahrplan and the Baukasten together; one level up the VE is the current place. The Workflow's name
 * chooses that Workflow, so „Eigenschaften“ shows it (NE1.3). Names stand here, never in the head.
 * `data-net-level` with `data-net-level-step` (`project`, `ve`, `workflow`).
 */
export function NetMapLevel() {
  const { texts, ui } = useDesign();
  const t = texts.transitMap;
  const stack = useStack((s) => s.stack);
  const live = useStore((s) => s.workflow);
  const level = useShownLevel();
  if (!stack || !level) return null;
  const { track, upper, path } = level;
  const ve = veOf(track);
  const lv = isLvTrack(track) && workflowNodesOf({ workflow: live }).length > 0;
  // The names of the levels below the Spur's top (a Workflow, a node inside it); a Spur without Workflow nodes is named itself.
  const names = lv ? pathNames(live, path) : [{ id: track.id, name: track.name }];
  const node = lv ? (path[0] ?? null) : null;
  const sep = (
    <span data-net-level-sep="" aria-hidden="true">
      ›
    </span>
  );
  const up = levelUp;
  return (
    <Bar data={{ 'data-net-level': '' }}>
      <nav aria-label={t.level}>
        <span data-net-level-word="">{`${t.level}:`}</span>
        <span data-net-level-step="project">{stack.name}</span>
        {ve ? (
          <>
            {sep}
            <span data-net-level-step="ve" aria-current={upper ? 'location' : undefined}>
              {lv && !upper ? (
                <ui.Button kind="link" label={t.up(ve.name)} data={{ 'data-net-level-up': '' }} onClick={up}>
                  {ve.name}
                </ui.Button>
              ) : (
                ve.name
              )}
            </span>
          </>
        ) : null}
        {upper
          ? null
          : names.map((n, i) => [
              <span key={`${n.id}-sep`} data-net-level-sep="" aria-hidden="true">
                ›
              </span>,
              <span key={n.id} data-net-level-step="workflow" aria-current={i === names.length - 1 ? 'location' : undefined}>
                {i === 0 ? (
                  /* The Workflow's name chooses it as such: „Eigenschaften“ shows it (NE1.3). */
                  <ui.Button kind="link" label={t.chooseWorkflow(n.name)} data={{ 'data-net-level-choose': '' }} onClick={() => select({ kind: 'workflow', track: track.id, node })}>
                    {n.name}
                  </ui.Button>
                ) : (
                  n.name
                )}
              </span>,
            ])}
      </nav>
    </Bar>
  );
}

/**
 * The stop marked as the current place: one level up the open Workflow; on a Workflow the Baustein chosen on
 * this level, else the one its page shows.
 */
function useCurrentStop(level: ShownLevel | null): string | null {
  const sel = useSelection();
  const shown = useLvStation();
  const activeNode = useStack((s) => s.activeNode);
  if (!level) return null;
  if (level.upper) return activeNode;
  if (sel?.kind === 'block' && sel.track === level.track.id && sel.reportId === reportId(level.path, sel.id)) return sel.id;
  return shown.workflow?.node === level.path[0] && level.path.length === 1 ? (shown.station?.id ?? null) : null;
}

/** The Fahrplan of the level the Baukasten shows: the open Workflow, or one level up its Vergabeeinheit's Workflows. */
export function NetMapView({ legend = false, whole = false, onWholeEnd }: NetMapProps) {
  const { texts, classes } = useDesign();
  const t = texts.transitMap;
  const level = useShownLevel();
  const current = useCurrentStop(level);
  const line = useMemo(() => (level ? levelLine(level.view) : null), [level]);
  const bounds = useMemo(() => (level && line ? netBounds(line, labelIn(level)) : null), [level, line]);
  const scroller = useRef<HTMLDivElement>(null);
  const stops = line?.stops ?? [];
  const hasStops = stops.length > 0;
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
  // Ctrl + wheel zooms from the fitted scale; a zoom holds only for the room and the level it was made
  // in, so a new room or another level fits the map again. „Einpassen“ drops a zoom; a zoom made while it
  // is on leaves it (`onWholeEnd`) and holds.
  const fitKey = `${room?.width ?? 0}x${room?.height ?? 0}:${level?.track.id ?? ''}/${level?.path.join('/') ?? ''}`;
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
  // IN or OUT pressed: its files stand under it until closed or until another level is shown (NF1).
  const levelKey = `${level?.track.id ?? ''}/${level?.path.join('/') ?? ''}`;
  const [files, setFiles] = useState<{ id: string; key: string } | null>(null);
  const closeFiles = useCallback(() => setFiles(null), []);
  // The stop marked now stays in sight: the map scrolls sideways to it when it lies outside.
  const here = stops.find((s) => s.id === current);
  const hereX = here && bounds ? (x(here.column) - bounds.left) * scale : null;
  useEffect(() => {
    const el = scroller.current;
    if (!el || hereX === null) return;
    if (hereX < el.scrollLeft + 60 || hereX > el.scrollLeft + el.clientWidth - 100) el.scrollLeft = Math.max(0, hereX - el.clientWidth / 2);
  }, [hereX]);
  if (!level || !line) {
    return (
      <p className={classes.quiet} data-net-no-project="">
        {t.noProject}
      </p>
    );
  }
  const where = level.upper ? (veOf(level.track)?.name ?? level.track.name) : (pathNames(useStore.getState().workflow, level.path).at(-1)?.name ?? level.track.name);
  // The files of IN or OUT, under its stop; only while that stop stands on the level shown.
  const filesStop = files && files.key === levelKey ? stops.find((s) => s.id === files.id) : undefined;
  const drawn = bounds ?? netBounds(line, labelIn(level));
  return (
    <div data-transit-map="" data-net-map="" data-net-upper={level.upper ? '' : undefined} role="group" aria-label={t.net.area(where)}>
      {!hasStops ? (
        <p className={classes.quiet}>{level.upper ? t.net.emptyUpper : t.net.empty}</p>
      ) : (
        <div data-net-scroll="" ref={scroller}>
          <Drawing
            level={level}
            line={line}
            bounds={drawn}
            scale={scale}
            current={current}
            onBoundary={(id) => setFiles(files?.id === id && files.key === levelKey ? null : { id, key: levelKey })}
          />
          {filesStop ? (
            <BoundaryFiles
              level={level}
              id={filesStop.id}
              place="fahrplan"
              at={{ left: (x(filesStop.column) - drawn.left) * scale - 12, top: (y(filesStop.row) - drawn.top + 31) * scale }}
              onClose={closeFiles}
            />
          ) : null}
        </div>
      )}
      {legend ? <Legend /> : null}
    </div>
  );
}
