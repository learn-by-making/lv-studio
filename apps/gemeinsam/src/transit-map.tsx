/**
 * The Fahrplan: a plain
 * overview to find one's way, drawn like the station rail at the top of a Spur in Stapel and Reiter —
 * small rings on a thin line, the name under each. A click goes straight to the station's page in the
 * layout (`navigiere`), where one sees what it is about; a block without a page of its own opens in
 * the Baukasten instead (`onStation`).
 *
 * Horizontal, a run of workflows stays on one line; a line steps down only where work really runs in
 * parallel — a second workflow fed at the same time, or a fork inside a workflow. Vertical, the same
 * as an outline: phase › workflow › Spur (a parallel branch) › station.
 *
 * Like every shared part it writes no class and no colour: points carry `data-state`,
 * `data-work-block` (▢), `data-checkpoint` (◇, open or confirmed) and `data-frozen` (grey), the
 * layout's CSS draws them (⊗ and ! in their colours). The state is the ring's look and a word in
 * its label, never colour alone.
 *
 * The LV-Erstellung shows each Workflow node as a line (`RouteWorkflow.key`); a station there
 * leads to itself at its node: its page, or without one the general station view (never the
 * Baukasten). The open Spur's ◇ and grey come from its live marks (`runMarksOf` via `useRunMarks`).
 */
import { type NavTarget, type RunMarks, useStack, useStore, withLiveGraph } from '@lv-studio/app-state';
import { type TradeRoute, tradeRoute, type RouteStation, type RouteWorkflow } from '@lv-studio/stapel';
import { blockAt, type Workflow } from '@lv-studio/workflow';
import { useState } from 'react';
import { stationForBlock } from './level.js';
import { useDesign } from './design.js';
import { navigate } from './frame.js';
import { useRunMarks } from './refresh.js';
import { KIT_WINDOW_ID, minimizeWindow, TRANSIT_WINDOW_ID } from './window-frame.js';

export interface TransitMapProps {
  /** A block without a page of its own: the layout opens the workflow and shows it in the Baukasten. */
  onStation: (track: string, block: string) => void;
  /** Open a workflow (its name). */
  onLine: (track: string) => void;
  /**
   * Whether the legend is drawn. Without it the legend stands under the map, as every layout had it;
   * the new frame opens it by a button „Legende“ in the window's title line.
   */
  legend?: boolean;
}

type Direction = 'horizontal' | 'vertical';
type Open = (wf: RouteWorkflow, s: RouteStation) => void;
type OpenLine = (wf: RouteWorkflow) => void;

/** ◇ and grey of a station: the open Spur's live marks, else what its saved graph says. */
interface Marks {
  checkpoint: (wf: RouteWorkflow, s: RouteStation) => 'open' | 'confirmed' | 'set' | undefined;
  frozen: (wf: RouteWorkflow, s: RouteStation) => boolean;
}

function marksFor(active: string | null, live: Workflow, run: RunMarks): Marks {
  const rid = (s: RouteStation) => (s.node ? `${s.node}/${s.block}` : s.block);
  return {
    checkpoint: (wf, s) => (wf.track === active ? run.checkpoints.get(rid(s)) : s.checkpoint ? 'set' : undefined),
    frozen: (wf, s) => (wf.track === active ? blockAt(live, rid(s))?.frozen === true : s.frozen),
  };
}

/** The `data-*` of a station's marks. */
const markData = (marks: Marks, wf: RouteWorkflow, s: RouteStation) => ({
  'data-checkpoint': marks.checkpoint(wf, s),
  'data-frozen': marks.frozen(wf, s) ? '' : undefined,
});

/** A station where the way splits or where several ways join: drawn as an interchange (Knoten). */
const junction = (wf: RouteWorkflow, s: RouteStation) => s.from.length > 1 || wf.edges.filter((e) => e.from === s.block).length > 1;

/** A workflow's name without the Gewerk in front: the head already says which Gewerk this is. */
const shortName = (label: string, trade: string) => (label.startsWith(`${trade} · `) ? label.slice(trade.length + 3) : label);

/* ---------- Horizontal ---------- */

const STEP = 104;
const ROW = 74;
const FORK = 40;
const TOP = 30;
// A station's name is centred under it and may be 96px wide (the layouts' max-width): the first
// column keeps half of that free to the left, or the names of first stations are clipped.
const LEFT = 56;
const GAP = 84;

interface Laid {
  wf: RouteWorkflow;
  x0: number;
  x1: number;
  row: number;
}

/**
 * Columns follow the hand-overs; rows are found as on a transit map: a workflow continues on the row
 * of the one that feeds it when that row is free there, and only otherwise steps down to a free row.
 */
function lay(route: TradeRoute, trade: string): { laid: Laid[]; width: number; rowY: number[] } {
  const span = (wf: RouteWorkflow) => Math.max(0, wf.depths - 1) * STEP;
  // Room for the last station's name too (it hangs half a step past the line's end).
  const room = (wf: RouteWorkflow) => Math.max(span(wf) + STEP / 2, shortName(wf.label, trade).length * 6.8);
  const columns = Math.max(0, ...route.workflows.map((w) => w.column)) + 1;
  const colX: number[] = [];
  let x = LEFT;
  for (let c = 0; c < columns; c++) {
    colX.push(x);
    x += Math.max(STEP / 2, ...route.workflows.filter((w) => w.column === c).map(room)) + GAP;
  }
  const order = [...route.workflows].sort((p, q) => p.column - q.column || p.slot - q.slot);
  const rowEnd: number[] = [];
  const placed = new Map<string, Laid>();
  for (const wf of order) {
    const x0 = colX[wf.column] ?? LEFT;
    const x1 = x0 + span(wf);
    const free = (r: number) => (rowEnd[r] ?? Number.NEGATIVE_INFINITY) < x0 - GAP / 3;
    const own = route.transfers
      .filter((t) => t.to === wf.key)
      .map((t) => placed.get(t.from)?.row)
      .find((r): r is number => r !== undefined && free(r));
    let row = own ?? 0;
    if (own === undefined) while (!free(row)) row++;
    rowEnd[row] = x0 + room(wf);
    placed.set(wf.key, { wf, x0, x1, row });
  }
  const laid = [...placed.values()];
  const rowY: number[] = [];
  let y = TOP;
  for (let r = 0; r < Math.max(1, rowEnd.length); r++) {
    rowY.push(y);
    const lanes = Math.max(1, ...laid.filter((l) => l.row === r).map((l) => l.wf.lanes));
    y += ROW + (lanes - 1) * FORK;
  }
  rowY.push(y);
  return { laid, width: x, rowY };
}

function Horizontal({ route, trade, open, onLine, marks }: { route: TradeRoute; trade: string; open: Open; onLine: OpenLine; marks: Marks }) {
  const { texts } = useDesign();
  const t = texts.transitMap;
  const word = (s: string) => texts.node.tier[s] ?? s;
  const { laid, width, rowY } = lay(route, trade);
  const at = new Map(laid.map((l) => [l.wf.key, l]));
  const y = (l: Laid) => rowY[l.row] ?? TOP;
  const sx = (l: Laid, s: RouteStation) => l.x0 + s.depth * STEP;
  const sy = (l: Laid, s: RouteStation) => y(l) + s.lane * FORK;
  const height = rowY[rowY.length - 1] ?? TOP;
  return (
    <div data-transit-area="" role="group" aria-label={t.area(route.trade ?? t.noTrade)}>
      <div data-transit-plane="" style={{ width, height }}>
        <svg aria-hidden="true" width={width} height={height}>
          <defs>
            <marker id="transit-in" viewBox="0 0 8 8" refX="8" refY="4" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M0,0 L8,4 L0,8" data-arrow="" />
            </marker>
          </defs>
          {laid.map((l) => {
            // An end station: nothing comes in from another workflow, or nothing goes on — a short bar across.
            const bar = (x: number) => <line key={x} x1={x} y1={y(l) - 6} x2={x} y2={y(l) + 6} data-end="" />;
            const ins = route.transfers.some((e) => e.to === l.wf.key);
            const outs = route.transfers.some((e) => e.from === l.wf.key);
            return (
              <g key={`end-${l.wf.key}`}>
                {ins ? null : bar(l.x0 - 12)}
                {outs ? null : bar(l.x1 + 12)}
              </g>
            );
          })}
          {route.transfers.map((e) => {
            const a = at.get(e.from);
            const b = at.get(e.to);
            if (!a || !b) return null;
            // Leaves after the last station, arrives (with its arrowhead) just before the line it feeds.
            const x1 = a.x1 + 12;
            const x2 = b.x0 - 18;
            const y1 = y(a);
            const y2 = y(b);
            // On one row the line simply runs on; to another row it steps once, just before the next.
            const k = Math.min(18, Math.abs(y2 - y1) / 2);
            const d =
              y1 === y2
                ? `M${x1},${y1} L${x2},${y2}`
                : `M${x1},${y1} L${x2 - 26 - k},${y1} Q${x2 - 26},${y1} ${x2 - 26},${y1 + Math.sign(y2 - y1) * k} L${x2 - 26},${y2 - Math.sign(y2 - y1) * k} Q${x2 - 26},${y2} ${x2 - 26 + k},${y2} L${x2},${y2}`;
            return (
              <path key={`${e.from}>${e.to}>${e.output}`} d={d} data-transfer={e.output} markerEnd="url(#transit-in)">
                <title>{t.transfer(e.label, shortName(a.wf.label, trade), shortName(b.wf.label, trade))}</title>
              </path>
            );
          })}
          {laid.map((l) => {
            const inLine = new Map(l.wf.stations.map((s) => [s.block, s]));
            return (
              <g key={l.wf.key}>
                <line x1={l.x0 - 12} y1={y(l)} x2={l.x1 + 12} y2={y(l)} data-line="" />
                {l.wf.edges.map((e) => {
                  const p = inLine.get(e.from);
                  const q = inLine.get(e.to);
                  if (!p || !q || (p.lane === 0 && q.lane === 0)) return null;
                  const xm = sx(l, q) - STEP / 2;
                  return <path key={`${e.from}>${e.to}`} d={`M${sx(l, p)},${sy(l, p)} L${xm},${sy(l, p)} L${xm},${sy(l, q)} L${sx(l, q)},${sy(l, q)}`} data-branch="" />;
                })}
              </g>
            );
          })}
        </svg>
        {laid.map((l) => (
          <div key={l.wf.key} data-route-workflow={l.wf.key} data-state={l.wf.state}>
            <button
              type="button"
              data-route-name=""
              style={{ left: l.x0 - 4, top: y(l) - 26 }}
              aria-label={t.line(shortName(l.wf.label, trade), word(l.wf.state))}
              onClick={() => onLine(l.wf)}
            >
              {shortName(l.wf.label, trade)}
            </button>
            {l.wf.stations.length === 0 ? <span data-station-dot="" data-empty="" style={{ left: l.x0, top: y(l) }} aria-hidden="true" /> : null}
            {l.wf.stations.map((s) => (
              <button
                key={s.block}
                type="button"
                data-station={s.block}
                data-state={s.state}
                data-work-block={s.workBlock ? '' : undefined}
                data-junction={junction(l.wf, s) ? '' : undefined}
                {...markData(marks, l.wf, s)}
                style={{ left: sx(l, s), top: sy(l, s) }}
                aria-label={t.station(s.label, word(s.state), s.workBlock, junction(l.wf, s))}
                title={`${s.label} · ${word(s.state)}`}
                onClick={() => open(l.wf, s)}
              >
                <span data-station-dot="" aria-hidden="true" />
                <span data-station-name="">{s.label}</span>
              </button>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/* ---------- Vertical: phase › workflow › Spur › station ---------- */

function Vertical({ route, trade, open, onLine, marks }: { route: TradeRoute; trade: string; open: Open; onLine: OpenLine; marks: Marks }) {
  const { texts } = useDesign();
  const t = texts.transitMap;
  const word = (s: string) => texts.node.tier[s] ?? s;
  const phases = [...new Set(route.workflows.map((w) => w.phaseName))];
  return (
    <div data-transit-tree="" role="group" aria-label={t.area(route.trade ?? t.noTrade)}>
      {phases.map((ph) => (
        <section key={ph} data-tree-phase="">
          <div data-tree-phase-name="">{ph}</div>
          {route.workflows
            .filter((w) => w.phaseName === ph)
            .map((wf) => (
              <div key={wf.key} data-route-workflow={wf.key} data-state={wf.state}>
                <button type="button" data-tree-name="" aria-label={t.line(shortName(wf.label, trade), word(wf.state))} onClick={() => onLine(wf)}>
                  {shortName(wf.label, trade)}
                </button>
                {[...wf.stations]
                  .sort((a, b) => a.lane - b.lane || a.depth - b.depth)
                  .map((s) => (
                    <button
                      key={s.block}
                      type="button"
                      data-tree-station={s.block}
                      data-state={s.state}
                      data-work-block={s.workBlock ? '' : undefined}
                      data-tree-lane={s.lane > 0 ? '' : undefined}
                      data-junction={junction(wf, s) ? '' : undefined}
                      {...markData(marks, wf, s)}
                      aria-label={t.station(s.label, word(s.state), s.workBlock, junction(wf, s))}
                      title={word(s.state)}
                      onClick={() => open(wf, s)}
                    >
                      <span data-station-dot="" aria-hidden="true" />
                      {s.label}
                    </button>
                  ))}
              </div>
            ))}
        </section>
      ))}
    </div>
  );
}

/* ---------- The window's content ---------- */

export function TransitMapView({ onStation, onLine, legend = true }: TransitMapProps) {
  const { texts, classes } = useDesign();
  const t = texts.transitMap;
  const word = (s: string) => texts.node.tier[s] ?? s;
  const stack = useStack((s) => s.stack);
  const active = useStack((s) => s.activeTrack);
  const live = useStore((s) => s.workflow);
  const run = useRunMarks();
  const [direction, setDirection] = useState<Direction>('horizontal');
  if (!stack) return <p className={classes.quiet}>{t.noProject}</p>;
  // The open Gewerk; from a project-wide workflow the first Gewerk.
  const trade = stack.tracks.find((s) => s.id === active)?.trade ?? stack.trades[0]?.id ?? null;
  const tradeName = stack.trades.find((g) => g.id === trade)?.name ?? t.noTrade;
  // The open Spur's graph as the engine holds it: a block added in the Baukasten is a stop at once.
  const route = tradeRoute(withLiveGraph(stack, active, live), trade);
  const marks = marksFor(active, live, run);
  // A click goes to the station. In the LV-Erstellung the station is the block at its node: its page,
  // or without one the general station view — never the Baukasten (610 reversed, 18 Nov 2026).
  // Outside the LV-Erstellung a block without a page still goes to the layout (`onStation`).
  // What opens lies in the main view or the Baukasten: the Fahrplan's frame goes small (its bar at
  // the foot), or it would cover that and nothing seems to happen.
  const away = () => minimizeWindow(TRANSIT_WINDOW_ID);
  // A stop with a page or a station view brings that page to the front: an open Baukasten window goes
  // small too, it does not take over. Only `onStation` leads into the Baukasten.
  const toPage = (target: NavTarget) => {
    navigate(target);
    minimizeWindow(KIT_WINDOW_ID);
  };
  const open: Open = (wf, s) => {
    away();
    if (wf.node) {
      toPage({ kind: 'workflow', phase: wf.kind, track: wf.track, trade, node: wf.node, station: s.block });
      return;
    }
    const station = stationForBlock(s.definition, wf.kind);
    if (station) toPage({ kind: 'workflow', phase: wf.kind, track: wf.track, trade: trade, station });
    else onStation(wf.track, s.block);
  };
  // A node line opens its tab; any other line its Spur.
  const line: OpenLine = (wf) => {
    away();
    if (wf.node) toPage({ kind: 'workflow', phase: wf.kind, track: wf.track, trade, node: wf.node, station: null });
    else onLine(wf.track);
  };
  return (
    <div data-transit-map="" data-direction={direction}>
      <div data-transit-head="">
        <span role="group" aria-label={t.views} data-transit-views="">
          <button type="button" aria-pressed={direction === 'horizontal'} aria-label={t.horizontal} title={t.horizontal} onClick={() => setDirection('horizontal')}>
            {t.horizontalSign}
          </button>
          <button type="button" aria-pressed={direction === 'vertical'} aria-label={t.vertical} title={t.vertical} onClick={() => setDirection('vertical')}>
            {t.verticalSign}
          </button>
        </span>
        <b>{tradeName}</b>
        {route.projectWide.length > 0 ? (
          <span data-project-wide="">
            {route.projectWide.map((p) => (
              <button key={p.track} type="button" data-state={p.state} aria-label={t.line(p.label, word(p.state))} onClick={() => {
                  away();
                  onLine(p.track);
                }}
              >
                {p.label}
              </button>
            ))}
          </span>
        ) : null}
      </div>
      {route.workflows.length === 0 ? <p className={classes.quiet}>{t.noWorkflows}</p> : null}
      {direction === 'horizontal' ? (
        <Horizontal route={route} trade={tradeName} open={open} onLine={line} marks={marks} />
      ) : (
        <Vertical route={route} trade={tradeName} open={open} onLine={line} marks={marks} />
      )}
      {legend ? (
        <div data-transit-legend="" role="group" aria-label={t.legend} className={`${classes.small} ${classes.quiet}`}>
          {(['station', 'work', 'junction', 'check', 'transfer', 'end'] as const).map((k) => (
            <span key={k} data-key={k}>
              <span data-key-sign="" aria-hidden="true" /> {t.keys[k]}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}
