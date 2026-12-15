/**
 * The project level of the Baukasten as a
 * shared part: every workflow (Spur) of the project as one large node with the list of its inputs
 * on the left and its outputs on the right, phases as columns, Gewerke as rows, Zuflüsse as wires.
 * An output clicked, then an input of the same name, wires them; a wired input can be unwired;
 * a double-click opens the workflow. Before a run the ports are words; the files they carry come
 * with the result files (section C). The data is `projectGraph()` in `@lv-studio/stapel` — the
 * Fahrplan reads the same. Drawn with the layout's Gestaltung: no class names of its own, no
 * colours, no words. An LV-Erstellung lists its Workflow nodes under its ports
 * (`ProjectNode.nested`); one opens that workflow's tab.
 */
import { useStack, useStore, withLiveGraph } from '@lv-studio/app-state';
import { type OutputName, connectTracks, disconnectTracks, type ProjectNode, projectGraph } from '@lv-studio/stapel';
import { type ReactNode, useRef, useState, useSyncExternalStore } from 'react';
import { useDesign } from '../controls/design.js';
import { useGraphZoom } from './graph-zoom.js';
import { navigate } from './frame.js';

/* ---------- whether the project level is shown (one switch for every layout) ---------- */

let shown = false;
const listeners = new Set<() => void>();

/** Show or leave the project level. */
export function showProjectLevel(on: boolean): void {
  if (shown === on) return;
  shown = on;
  for (const l of listeners) l();
}

/** Whether the project level is shown, outside React. */
export function projectLevelNow(): boolean {
  return shown;
}

export function useProjectLevel(): boolean {
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => shown,
    () => false,
  );
}

/** A layout wraps its Baukasten graph in this: the project level replaces it while it is shown. */
export function WithProjectLevel({ children }: { children: ReactNode }): ReactNode {
  return useProjectLevel() ? <ProjectGraphView /> : children;
}

/** The crumb „Projekt" before the workflow's own level line: steps up to the project level. */
export function ProjectCrumb() {
  const { ui, texts } = useDesign();
  const stack = useStack((s) => s.stack);
  if (!stack) return null;
  return (
    <ui.Button label={texts.projectGraph.crumbLabel} data={{ 'data-project-crumb': '' }} onClick={() => showProjectLevel(true)}>
      {texts.projectGraph.crumb}
    </ui.Button>
  );
}

/* ---------- geometry: computed, not measured, so wires and nodes always agree ---------- */

const WIDTH = 250;
const GAP_X = 70;
const HEAD = 58;
const ROW = 20;
const GAP_Y = 18;
const LEFT = 120;
const TOP = 34;

const portRows = (n: ProjectNode) => Math.max(n.inputs.length, n.outputs.length, 1);
/** The Workflow nodes of an LV track, one row each under the ports. */
const nestedRows = (n: ProjectNode) => (n.nested.length > 0 ? n.nested.length + 1 : 0);
const nodeHeight = (n: ProjectNode) => HEAD + (portRows(n) + nestedRows(n)) * ROW + 8;

interface Placed {
  node: ProjectNode;
  x: number;
  y: number;
}

function place(nodes: readonly ProjectNode[], rowCount: number): { placed: Placed[]; bandTops: number[]; width: number; height: number } {
  const columns = Math.max(1, ...nodes.map((n) => n.column + 1));
  // Within a cell the workflows stack; a band (Gewerk) is as tall as its tallest cell.
  const cellHeight = (col: number, row: number) =>
    nodes.filter((n) => n.column === col && n.row === row).reduce((h, n) => h + nodeHeight(n) + GAP_Y, 0);
  const bandHeights = Array.from({ length: rowCount }, (_, row) => Math.max(0, ...Array.from({ length: columns }, (_, c) => cellHeight(c, row))));
  const bandTops: number[] = [];
  let y = TOP;
  for (const h of bandHeights) {
    bandTops.push(y);
    y += h > 0 ? h + GAP_Y : 0;
  }
  const placed = nodes.map((node) => {
    const before = nodes.filter((n) => n.column === node.column && n.row === node.row && n.slot < node.slot);
    return { node, x: LEFT + node.column * (WIDTH + GAP_X), y: (bandTops[node.row] ?? TOP) + before.reduce((h, n) => h + nodeHeight(n) + GAP_Y, 0) };
  });
  return { placed, bandTops, width: LEFT + columns * (WIDTH + GAP_X), height: y + GAP_Y };
}

interface Armed {
  track: string;
  name: OutputName;
  label: string;
}

export function ProjectGraphView() {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.projectGraph;
  const k = texts.node;
  const stack = useStack((s) => s.stack);
  const active = useStack((s) => s.activeTrack);
  const live = useStore((s) => s.workflow);
  const [armed, setArmed] = useState<Armed | null>(null);
  const [chosen, setChosen] = useState<string | null>(null);
  const [quietShown, setQuietShown] = useState(false);
  const plane = useRef<HTMLDivElement>(null);
  useGraphZoom(plane);
  if (!stack) return <p className={classes.quiet}>{t.noProject}</p>;
  // The open Spur's graph as the engine holds it, so a Baukasten edit shows before a save.
  const graph = projectGraph(withLiveGraph(stack, active, live));
  const { placed, bandTops, width, height } = place(graph.nodes, graph.rows.length);
  const at = new Map(placed.map((p) => [p.node.track, p]));
  const title = (track: string) => graph.nodes.find((n) => n.track === track)?.label ?? track;
  const activeTitle = active ? title(active) : null;

  const change = (fn: Parameters<ReturnType<typeof useStack.getState>['aendere']>[0]) => useStack.getState().aendere(fn);
  const wire = (to: ProjectNode, input: OutputName, inputLabel: string) => {
    if (!armed) return;
    if (armed.name !== input) return services.reportMessage(t.wrongInput(armed.label, inputLabel));
    const refused = change((s, w) => connectTracks(s, armed.track, armed.name, to.track, w));
    setArmed(null);
    services.reportMessage(refused ?? t.connected(armed.label, title(armed.track), to.label));
  };
  const unwire = (from: string, name: OutputName, label: string, to: ProjectNode) => {
    const refused = change((s, w) => disconnectTracks(s, from, name, to.track, w));
    services.reportMessage(refused ?? t.unwired(label, title(from), to.label));
  };
  const open = (track: string) => {
    if (useStack.getState().openTrack(track)) showProjectLevel(false);
  };
  /** A workflow of the LV-Erstellung: its tab, the way a station is reached (`navigate`). */
  const openNested = (node: ProjectNode, id: string) => {
    const track = stack.tracks.find((x) => x.id === node.track);
    if (!track) return;
    showProjectLevel(false);
    navigate({ kind: 'workflow', phase: track.phase, track: track.id, trade: track.trade, node: id, station: null });
  };
  const when = (iso: string) => new Date(iso).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  const wires = graph.edges.filter((e) => quietShown || !e.quiet).flatMap((e) => {
    const a = at.get(e.from);
    const b = at.get(e.to);
    if (!a || !b) return [];
    const oi = a.node.outputs.findIndex((o) => o.name === e.output);
    const ii = b.node.inputs.findIndex((i) => i.name === e.output);
    const x1 = a.x + WIDTH;
    const y1 = a.y + HEAD + oi * ROW + ROW / 2;
    const x2 = b.x;
    const y2 = b.y + HEAD + ii * ROW + ROW / 2;
    const dx = Math.max(40, Math.abs(x2 - x1) / 2);
    const lit = chosen === e.from || chosen === e.to;
    return [{ key: `${e.from}>${e.to}>${e.output}`, d: `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`, output: e.output, lit }];
  });

  return (
    // `data-bk-graph` too: the layouts set the node colours (--kn-*) there.
    <div data-project-graph="" data-bk-graph="">
      <div data-project-head="">
        <span className={classes.strong}>{t.title}</span>
        {activeTitle ? (
          <ui.Button data={{ 'data-project-back': '' }} onClick={() => showProjectLevel(false)}>
            {t.backToTrack(activeTitle)}
          </ui.Button>
        ) : null}
        <ui.Button pressed={quietShown} data={{ 'data-project-quiet': '' }} onClick={() => setQuietShown(!quietShown)}>
          {t.showHints}
        </ui.Button>
        {armed ? <span className={`${classes.small} ${classes.quiet}`}>{t.armed(armed.label, title(armed.track))}</span> : null}
      </div>
      <div
        data-project-area=""
        role="group"
        aria-label={t.area}
        onKeyDown={(e) => {
          if (e.key === 'Escape') setArmed(null);
        }}
      >
        <div data-project-plane="" ref={plane} style={{ width, height }}>
          {graph.rows.map((r, i) =>
            graph.nodes.some((n) => n.row === i) ? (
              <div key={r.id ?? '-'} data-project-row="" style={{ left: 4, top: bandTops[i], width: LEFT - 16 }}>
                {r.id === null ? t.projectWide : r.name}
              </div>
            ) : null,
          )}
          <svg aria-hidden="true" width={width} height={height}>
            {wires.map((w) => (
              <path key={w.key} d={w.d} data-project-wire={w.output} data-lit={w.lit ? '' : undefined} />
            ))}
          </svg>
          {placed.map(({ node, x, y }) => (
            <div
              key={node.track}
              data-project-node={node.track}
              data-zustand={node.state}
              data-aktiv={node.track === active ? '' : undefined}
              data-gewaehlt={chosen === node.track ? '' : undefined}
              style={{ left: x, top: y, width: WIDTH, height: nodeHeight(node) }}
              onDoubleClick={() => open(node.track)}
            >
              <div data-project-node-head="">
                <button type="button" aria-label={t.open(node.label)} aria-pressed={chosen === node.track} onClick={() => setChosen(chosen === node.track ? null : node.track)}>
                  {node.label}
                </button>
                <span data-project-state={node.state} className={classes.small}>
                  {k.sign[node.state] ? `${k.sign[node.state]} ` : ''}
                  {k.tier[node.state] ?? node.state}
                </span>
              </div>
              <div className={`${classes.small} ${classes.quiet}`}>
                {node.phaseName} · {node.ranAt ? t.ranAt(when(node.ranAt)) : t.noRun}
              </div>
              <div data-project-ports="">
                <div data-project-inputs="" role="group" aria-label={t.inputs}>
                  {node.inputs.length === 0 ? <span className={classes.quiet}>{t.none}</span> : null}
                  {node.inputs.map((p) => (
                    <div key={p.name} data-project-port-row="">
                      <button
                        type="button"
                        data-project-in={p.name}
                        data-benutzt={p.wired.length > 0 ? '' : undefined}
                        data-bereit={armed && armed.name === p.name && armed.track !== node.track ? '' : undefined}
                        aria-label={t.portIn(p.label, node.label)}
                        title={p.wired.length > 0 ? p.wired.map((w) => t.from(w.label)).join(', ') : t.notWired}
                        onClick={() => wire(node, p.name, p.label)}
                      >
                        <span data-kn-punkt="" aria-hidden="true" />
                        {p.label}
                      </button>
                      {p.wired.length > 0 && !armed ? (
                        <ui.Button label={t.unwire(p.label, p.wired[0]?.label ?? '')} data={{ 'data-project-unwire': p.name }} onClick={() => unwire(p.wired[0]?.track ?? '', p.name, p.label, node)}>
                          ×
                        </ui.Button>
                      ) : null}
                    </div>
                  ))}
                </div>
                <div data-project-outputs="" role="group" aria-label={t.outputs}>
                  {node.outputs.map((p) => (
                    <button
                      key={p.name}
                      type="button"
                      data-project-out={p.name}
                      data-benutzt={p.wired.length > 0 ? '' : undefined}
                      data-bereit={armed?.track === node.track && armed.name === p.name ? '' : undefined}
                      aria-label={t.portOut(p.label, node.label)}
                      title={p.wired.length > 0 ? t.to(p.wired.length) : t.notWired}
                      onClick={() => setArmed(armed?.track === node.track && armed.name === p.name ? null : { track: node.track, name: p.name, label: p.label })}
                    >
                      {p.label}
                      <span data-kn-punkt="" aria-hidden="true" />
                    </button>
                  ))}
                </div>
              </div>
              {node.nested.length > 0 ? (
                <div data-project-nested="" role="group" aria-label={t.nested} style={{ top: HEAD + portRows(node) * ROW }}>
                  <span className={`${classes.small} ${classes.quiet}`}>{t.nested}</span>
                  {node.nested.map((n) => (
                    <ui.Button key={n.id} kind="link" label={t.openNested(n.label, k.tier[n.state] ?? n.state)} data={{ 'data-project-nested-node': n.id, 'data-zustand': n.state }} onClick={() => openNested(node, n.id)}>
                      {n.label}
                    </ui.Button>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
