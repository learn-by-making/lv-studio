/**
 * The Baukasten graph as a shared part: the workflow on the level shown, as
 * nodes and wires, for a layout without a graph drawing of its own.
 * Stapel and Reiter keep their own drawing (their node cards and wire styles differ) and use the
 * same node parts (`NodeSign`, `NodeParameter`).
 *
 * What it does goes through the one path of each action: wiring and loosening (`connectWire`,
 * `detachWire` — `connectionProblem()` decides), placing from a wire's end (`CreateDialog`),
 * moving (`knotenVerschieben`, saved with the workflow), levels (`WorkflowLevel`, `bkHinein`).
 * A node's state comes from `knotenZustand()`; colours from the layout's CSS through
 * `data-bk-farbe` (`familieFarbe`) and `data-zustand`; the sign of a node's Art (`ArtSign`, `roleOf`) is named by the Art's
 * word from the catalogue (`ROLE_NAME`, the GLOSSARY's). No class names, no colours, no other words here.
 *
 * Pointer: a press on a node and letting go without moving opens its parameters; dragging moves
 * it; Shift-click picks several (shown in „Eigenschaften“ as such, `ChosenBlocksProperties`). A port: click arms it
 * (then the other side), dragging draws a wire (`dragWire`). Keyboard: the node's name is a button, Tab on the empty
 * plane opens „Baustein hinzufügen".
 *
 * The right-click menu (14 Dec 2026, `KitMenu`): on a node — on one not chosen, it is chosen first — or on the
 * chosen ones; the menu key or Umschalt+F10 opens it on the node with the focus or the chosen one; on a cable
 * „Verbindung lösen“. Entf deletes the chosen Bausteine after a question (`KitAsk`), not while the focus is in a text
 * field and not while the graph is locked. The row of the choice at the foot of the plane went.
 */
import { graphLockProblem, nodeBalance, useStack, useStore } from '@lv-studio/app-state';
import {
  outputKinds,
  blockById,
  type Connection,
  connectionKinds,
  definitionOf,
  inputKinds,
  blockCode,
  blockOffered,
  classificationOf,
  familyColour,
  familyInfo,
  INPUT_NODE_ID,
  instanceLabel,
  isBuilt,
  isWorkBlock,
  levelView,
  PLUG_ROLE_NAME,
  plugLabel,
  PORT_NAME,
  type PortKind,
  portFamily,
  readPlugs,
  reportId,
  ROLE_NAME,
  roleOf,
  WORKFLOW_NODE_ID,
  workflowAtPath,
  workflowNode,
} from '@lv-studio/workflow';
import { type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Button } from '../controls/kit.js';
import { ContextMenu, MenuHead, MenuItem } from '../controls/menu.js';
import { BlockPageWays, surfaceTarget, WorkflowLevel } from './level.js';
import { askToRemove, KitAsk, type KitAsking, KitMenu, type KitPoint } from './kit-menu.js';
import { type Pos, startPositions } from './graph-layout.js';
import { planeScale, useGraphZoom } from './graph-zoom.js';
import { BLOCK_DRAG, type Port, CreateDialog, CreateButton, insertFromDialog, useCreateDialogOpeners } from './create.js';
import { useDesign } from '../controls/design.js';
import { showHint } from '../controls/hint.js';
import { type WireStart, wireWasDragged, dragWire } from './wire.js';
import { NodeParameter, NodeRetired, openWorkflowNode, NodeSign, useRunBase, useNodeState, showNodeView } from './node.js';
import { NodeFileLines } from './result-tile.js';
import { ArtSign } from './art-sign.js';
import { NodeRefresh } from './refresh.js';
import { NodeDownload } from './results.js';
import { WithProjectLevel } from './project-graph.js';
import { openBlock, WorkBlockOpen } from './work-block.js';
import { detachWire, connectWire } from '../motor.js';
import { select, selectionNow, useSelection } from './selection.js';
import { BlockPropertiesOf, type BlockSelection } from './properties.js';
import { showKitSidebar, useKitSidebar } from './kit-sidebar.js';

/** A node's width, as the design's Baustein (a long name is cut, the whole in its tooltip). */
const WIDTH = 180;

/** How far (screen pixels) the pointer must travel with the button down before a node is dragged; less is a click. */
export const DRAG_START = 6;

function sameHeights(a: Record<string, number>, b: Record<string, number>): boolean {
  const ka = Object.keys(a);
  return ka.length === Object.keys(b).length && ka.every((k) => a[k] === b[k]);
}

const colour = (k: PortKind) => familyColour(portFamily(k));

interface WirePath {
  c: Connection;
  d: string;
  colour: string;
  port: PortKind | undefined;
  /** The family of the wire's kind: one colour per wire, from the layout's CSS (`data-fam`). */
  fam: string | undefined;
}

interface Ready {
  block: string;
  port: PortKind;
  page: 'aus' | 'ein';
}

/**
 * NE14: the Rolle of each plug of IN that has one, in words under its ports — „13_Angebot….X84: Angebot“;
 * a word, never colour alone. Nothing for an IN whose plugs have none.
 */
function PlugRoles({ config, name }: { config: Record<string, unknown>; name: string }) {
  const { texts, classes } = useDesign();
  const t = texts.node;
  const roles = readPlugs(config).flatMap((p, i) => (p.role ? [{ i, line: t.plugRoleLine(plugLabel(p) ?? t.plugFree, PLUG_ROLE_NAME[p.role]), role: p.role }] : []));
  if (roles.length === 0) return null;
  return (
    <div data-kn-rollen="" className={classes.small} role="group" aria-label={t.plugRolesLabel(name)}>
      {roles.map((r) => (
        <div key={r.i} data-kn-rolle={r.role} title={r.line}>
          {r.line}
        </div>
      ))}
    </div>
  );
}

function GraphNode({
  id,
  pos,
  chosen,
  inSelection,
  ready,
  onPrint,
  onChoose,
  onPort,
  drag,
  onDialog,
  onMenu,
}: {
  id: string;
  pos: Pos;
  chosen: boolean;
  inSelection: boolean;
  ready: Ready | null;
  onPrint: (e: ReactPointerEvent<HTMLDivElement>, id: string, pos: Pos) => void;
  /** A right-click on the node: its menu (`KitMenu`) at the pointer. */
  onMenu: (e: ReactMouseEvent<HTMLDivElement>, id: string) => void;
  /** `offen`: keep it open (the ⊗ opens, never closes). */
  onChoose: (id: string, open?: boolean) => void;
  onPort: (id: string, port: PortKind, page: 'aus' | 'ein') => void;
  drag: (e: ReactPointerEvent<HTMLElement>, start: WireStart) => void;
  onDialog: (a: Port) => void;
}) {
  const { texts, classes, services } = useDesign();
  const t = texts.node;
  const level = useStore((s) => workflowAtPath(s.workflow, s.kitPath));
  const z = useNodeState(id);
  const block = level.blocks.find((b) => b.id === id);
  const def = block ? definitionOf(block) : undefined;
  if (!block || !def) return null;
  const name = instanceLabel(block);
  const family = classificationOf(def.id)?.family ?? null;
  const used = (k: PortKind) => level.connections.some((c) => c.to === id && c.toPort === k);
  const state = [t.tier[z.stage] ?? z.stage, ...z.results.map((e) => t.result(PORT_NAME[e.port] ?? e.port, e.count))].join(' · ');
  const role = roleOf(def);
  // The plaque of the state line: the data the block gives (or, giving nothing on, the data it takes).
  const dataKind = outputKinds(def)[0] ?? inputKinds(def)[0];
  const dataFamily = dataKind ? portFamily(dataKind) : null;
  return (
    <div
      data-node={id}
      data-zustand={z.stage}
      data-frozen={z.frozen ? '' : undefined}
      data-gewaehlt={chosen || inSelection ? '' : undefined}
      data-bk-farbe={family ? familyColour(family) : undefined}
      data-bk-family={family ?? undefined}
      data-workflow-knoten={block.definition === WORKFLOW_NODE_ID ? '' : undefined}
      data-work-block={isWorkBlock(def.id) ? '' : undefined}
      data-geplant={!isBuilt(def) ? '' : undefined}
      data-retired={!blockOffered(def) ? '' : undefined}
      style={{ left: pos.x, top: pos.y, width: WIDTH }}
      onPointerDown={(e) => onPrint(e, id, pos)}
      onContextMenu={(e) => onMenu(e, id)}
      onDoubleClick={(e) => {
        if ((e.target as HTMLElement).closest('[data-port-in], [data-port-out]')) return;
        if (block.definition === WORKFLOW_NODE_ID) openWorkflowNode(id);
        // Every block opens its page (an Arbeitsbaustein its surface), with Shift in a window.
        else openBlock(id, () => onChoose(id, true), services.reportMessage, t, e.shiftKey);
      }}
    >
      {/* The head: the block's code on its plaque in the family colour, the name, the sign of its kind. */}
      <div data-kn-kopf="">
        <span data-node-code="" title={def.name} aria-hidden="true">
          {blockCode(def.id, def.name)}
        </span>
        <button
          type="button"
          data-kn-oeffnen={id}
          aria-pressed={chosen}
          aria-label={`${name}: ${t.tier[z.stage] ?? z.stage}`}
          title={name !== def.name ? `${name} (${def.name})` : name}
          onClick={(e) => {
            // The pointer is handled by the node (press and let go); this is the keyboard's way.
            if (e.detail === 0) onChoose(id);
          }}
        >
          {name}
        </button>
        {/* The sign of its Art (NB5.2): every block has one, IN, OUT and a Workflow node the Strukturbaustein's. */}
        {role ? <ArtSign role={role} label={ROLE_NAME[role]} /> : null}
        <NodeSign id={id} onOpen={() => onChoose(id, true)} />
        <NodeRetired id={id} />
        <NodeDownload id={id} />
        <NodeRefresh id={id} />
      </div>
      <div data-kn-ports="">
        <div data-kn-ein="">
          {inputKinds(def).map((k) => (
            <button
              key={k}
              type="button"
              data-port-in={id}
              data-kind={k}
              data-bk-farbe={colour(k)}
              data-fam={portFamily(k)}
              title={PORT_NAME[k] ?? k}
              data-benutzt={used(k) ? '' : undefined}
              data-bereit={ready?.page === 'ein' && ready.block === id && ready.port === k ? '' : undefined}
              aria-label={t.input(`${PORT_NAME[k] ?? k} (${portFamily(k)})`, name)}
              onPointerDown={(e) => drag(e, { block: id, port: k, page: 'ein' })}
              onClick={() => {
                if (!wireWasDragged()) onPort(id, k, 'ein');
              }}
            >
              <span data-kn-punkt="" aria-hidden="true" />
              {PORT_NAME[k] ?? k}
            </button>
          ))}
        </div>
        <div data-kn-aus="">
          {outputKinds(def).map((k) => (
            <button
              key={k}
              type="button"
              data-port-out={id}
              data-kind={k}
              data-bk-farbe={colour(k)}
              data-fam={portFamily(k)}
              title={PORT_NAME[k] ?? k}
              data-benutzt={level.connections.some((c) => c.from === id && c.fromPort === k) ? '' : undefined}
              data-bereit={ready?.page === 'aus' && ready.block === id && ready.port === k ? '' : undefined}
              aria-label={t.output(`${PORT_NAME[k] ?? k} (${portFamily(k)})`, name)}
              onPointerDown={(e) => drag(e, { block: id, port: k, page: 'aus' })}
              onClick={() => {
                if (!wireWasDragged()) onPort(id, k, 'aus');
              }}
            >
              {PORT_NAME[k] ?? k}
              <span data-kn-punkt="" aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>
      {block.definition === INPUT_NODE_ID ? <PlugRoles config={block.config} name={name} /> : null}
      {/* The files the block made (a click: the preview), then its state with the plaque of its data. */}
      <NodeFileLines id={id} />
      <div data-kn-stand={z.stage} className={classes.small}>
        <span data-kn-stand-text="">{state}</span>
        {dataFamily ? (
          <span data-kit-plaque="" data-fam={dataFamily} title={familyInfo(dataFamily).name}>
            {dataFamily}
          </span>
        ) : null}
      </div>
      <WorkBlockOpen id={id} onKit={() => onChoose(id, true)} />
      {ready?.block === id ? (
        <div data-kn-anhaengen="">
          <CreateButton
            port={ready.page === 'aus' ? { from: id, port: ready.port } : { to: id, port: ready.port }}
            onOpen={onDialog}
          />
        </div>
      ) : null}
    </div>
  );
}

export interface KitGraphProps {
  /** Opens a shared page (`pageForBlock`) from the node's parameters. */
  onPage?: (page: string) => void;
  /**
   * When a layout passes it (the frame does): a node chosen — a click, its sign, its bar — is selected for „Eigenschaften“
   * (`select`, with `view: 'kit'`, by its report id on the level shown) and `onSelect` runs, so the
   * layout shows that window; `NodeParameter` does not open over the graph. Without it:
   * the parameters open over the graph.
   */
  onSelect?: (id: string) => void;
  /** The create dialog in the fixed columns along the work (`CreateDialog flow`). */
  columns?: boolean;
  /**
   * A click on a port (or Enter on it) opens the create dialog filtered on that port —
   * an input on blocks that give its kind („Vor ‚X‘ setzen“), an output on blocks that take it („An ‚X‘
   * anhängen“). Wiring is by dragging only; without it a click arms the port.
   */
  portOpensDialog?: boolean;
  /** A visible „Baustein hinzufügen“ at the top right of the Baukasten's own area (the end of the level's row), the dialog unfiltered. */
  addButton?: boolean;
  /**
   * The bar „Eigenschaften im Baukasten“, docked at the right and switched in the
   * Baukasten's bar (`useKitSidebar`). While it is open a chosen node is shown there only: neither
   * `select` nor `onSelect` runs, so the window „Eigenschaften“ stays with the view.
   */
  sidebar?: boolean;
  /** How a wire runs: a curve (`rund`, the default) or at right angles (`eckig`). */
  cable?: CableShape;
  /**
   * Where the Baukasten's tools stand (`headTools` and the switch of the docked bar): an element in the layout's head of
   * the window (the frame: the middle's head). Without it they stand in a row above the graph.
   */
  headTarget?: HTMLElement | null;
  /** The layout's own tools beside them. */
  headTools?: ReactNode;
}

/** How a wire of the Baukasten runs. The frame draws only `rund` at present (07.12.2026); `eckig` is kept so it can return. */
export type CableShape = 'rund' | 'eckig';

/** How far a square wire runs out of its port before it turns. */
const CABLE_RUN = 20;

/**
 * The path of a wire from an output at (x1, y1) to an input at (x2, y2): a curve, or square — out of
 * the port, up or down, into the port; backwards (the input left of the output) around the middle.
 */
export function cablePath(shape: CableShape, x1: number, y1: number, x2: number, y2: number): string {
  if (shape === 'rund') {
    const dx = Math.max(40, Math.abs(x2 - x1) / 2);
    return `M${x1},${y1} C${x1 + dx},${y1} ${x2 - dx},${y2} ${x2},${y2}`;
  }
  if (x2 - x1 >= 2 * CABLE_RUN) return `M${x1},${y1} H${x1 + CABLE_RUN} V${y2} H${x2}`;
  if (x2 > x1) {
    const xm = (x1 + x2) / 2;
    return `M${x1},${y1} H${xm} V${y2} H${x2}`;
  }
  const ym = (y1 + y2) / 2;
  return `M${x1},${y1} H${x1 + CABLE_RUN} V${ym} H${x2 - CABLE_RUN} V${y2} H${x2}`;
}

/** The Baukasten graph of the open workflow, or the project level above it while that is shown. */
export function KitGraph(props: KitGraphProps = {}) {
  return (
    <WithProjectLevel>
      <TrackGraph {...props} />
    </WithProjectLevel>
  );
}

function TrackGraph({ onPage, onSelect, columns = false, portOpensDialog = false, addButton = false, sidebar = false, cable = 'rund', headTarget, headTools }: KitGraphProps) {
  const { ui, texts, services, classes } = useDesign();
  const t = texts.node;
  const workflow = useStore((s) => s.workflow);
  const path = useStore((s) => s.kitPath);
  const report = useStore((s) => s.runReport);
  const level = workflowAtPath(workflow, path);
  const activeTrack = useStack((s) => s.activeTrack);
  const sideOpen = useKitSidebar();
  const side = sidebar && sideOpen;
  const [chosen, setChosen] = useState<string | null>(null);
  const [selection, setSelection] = useState<string[]>([]);
  const [wire, setWire] = useState<Connection | null>(null);
  const [dragged, setDragged] = useState<Record<string, Pos>>({});
  const [ready, setReady] = useState<Ready | null>(null);
  const [dialog, setDialog] = useState<Port | null>(null);
  const [row, setRow] = useState<string | null>(null);
  const [lots, setLots] = useState<{ x1: number; y1: number; x2: number; y2: number; colour: string; fam: string | undefined } | null>(null);
  const [paths, setPaths] = useState<WirePath[]>([]);
  // The right-click menu: on Bausteine (one, or the chosen ones) or on a cable; and what an entry or Entf asks then.
  const [menu, setMenu] = useState<{ at: KitPoint; ids: readonly string[] } | { at: KitPoint; wire: Connection } | null>(null);
  const [asking, setAsking] = useState<{ asking: KitAsking; at: KitPoint } | null>(null);
  const area = useRef<HTMLDivElement>(null);
  useGraphZoom(area);

  // Nodes nobody moved stand one below the other by their drawn height, measured here.
  const [heights, setHeights] = useState<Record<string, number>>({});
  const measureHeights = () => {
    const el = area.current;
    if (!el) return;
    const next: Record<string, number> = {};
    for (const n of el.querySelectorAll<HTMLElement>(':scope > [data-node]')) {
      const id = n.getAttribute('data-node');
      if (id && n.offsetHeight > 0) next[id] = n.offsetHeight;
    }
    setHeights((h) => (sameHeights(h, next) ? h : next));
  };
  useLayoutEffect(measureHeights);
  // A node also grows without this graph drawing again (its result tiles arrive later).
  const ids = level.blocks.map((b) => b.id).join(' ');
  // biome-ignore lint/correctness/useExhaustiveDependencies: the observer follows the set of nodes drawn
  useEffect(() => {
    const el = area.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measureHeights());
    for (const n of el.querySelectorAll(':scope > [data-node]')) observer.observe(n);
    return () => observer.disconnect();
  }, [ids]);
  const start = startPositions(level, heights);
  const pos = (id: string): Pos => dragged[id] ?? level.positions?.[id] ?? start[id] ?? { x: 24, y: 24 };
  const name = (id: string) => {
    const b = level.blocks.find((x) => x.id === id);
    return b ? instanceLabel(b) : id;
  };
  const visible = chosen && level.blocks.some((b) => b.id === chosen) ? chosen : null;
  // What is chosen on the level shown: the Bausteine picked with Umschalt, else the one chosen.
  const several = selection.filter((id) => level.blocks.some((b) => b.id === id));
  const chosenNow = several.length > 0 ? several : visible ? [visible] : [];
  // „Eigenschaften“ took another choice (a Baustein, a Workflow, nothing): the Bausteine picked here give way.
  const global = useSelection();
  // biome-ignore lint/correctness/useExhaustiveDependencies: follows only the choice of „Eigenschaften“
  useEffect(() => {
    if (onSelect && !side && global?.kind !== 'blocks' && selection.length > 0) setSelection([]);
  }, [global]);
  // An insert or a connection answers later: by then the plane may be gone, and its row with it.
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  const reportMessage = (text: string) => {
    if (!alive.current) return;
    setRow(text);
    services.reportMessage(text);
  };
  const connect = async (from: string, to: string, port?: PortKind) => {
    setReady(null);
    const problem = await connectWire(from, to, port);
    reportMessage(problem ?? t.connected(name(from), name(to)));
  };

  const choose = (id: string, open = false) => {
    setSelection([]);
    setWire(null);
    setReady(null);
    if (side) {
      // The Baukasten's own bar shows it; the window „Eigenschaften“ stays with the view.
      setChosen(id);
      return;
    }
    if (onSelect) {
      // The block is what „Eigenschaften“ shows now; it stays marked here (no toggling off).
      const track = useStack.getState().activeTrack;
      setChosen(id);
      if (track) select({ kind: 'block', track, node: path[0] ?? null, id, reportId: reportId(path, id), view: 'kit' });
      onSelect(id);
      return;
    }
    if (visible !== id) showNodeView('einstellungen');
    setChosen(visible === id && !open ? null : id);
  };

  // Two or more chosen with Umschalt (none: nothing chosen): a layout with „Eigenschaften“ shows them there as such.
  const chooseSeveral = (ids: readonly string[]) => {
    setSelection([...ids]);
    setChosen(null);
    setWire(null);
    setReady(null);
    const track = useStack.getState().activeTrack;
    if (ids.length === 0) {
      if (selectionNow()?.kind === 'blocks') select(null);
      return;
    }
    if (!onSelect || side || !track) return;
    select({ kind: 'blocks', track, node: path[0] ?? null, ids });
    onSelect(ids[0] as string);
  };

  const print = (e: ReactPointerEvent<HTMLDivElement>, id: string, p: Pos) => {
    if (e.button !== undefined && e.button !== 0) return;
    if ((e.target as HTMLElement).closest('[data-port-in], [data-port-out], [data-knoten-zeichen], [data-kn-anhaengen]')) return;
    // The graph may be drawn in a browser window of its own: follow the pointer there.
    const view = e.currentTarget.ownerDocument.defaultView ?? window;
    const add = e.shiftKey;
    const sx = e.clientX;
    const sy = e.clientY;
    // A zoomed plane (graph-zoom.ts) moves less than the pointer does.
    const scale = planeScale(e.currentTarget);
    let moved = false;
    let last = p;
    const move = (ev: PointerEvent) => {
      // A hand that shakes while it clicks moves nothing: only a pull beyond DRAG_START on the screen does.
      if (!moved && Math.hypot(ev.clientX - sx, ev.clientY - sy) < DRAG_START) return;
      const dx = (ev.clientX - sx) / scale;
      const dy = (ev.clientY - sy) / scale;
      moved = true;
      last = { x: Math.max(0, p.x + dx), y: Math.max(0, p.y + dy) };
      setDragged((g) => ({ ...g, [id]: last }));
    };
    const lot = () => {
      view.removeEventListener('pointermove', move);
      view.removeEventListener('pointerup', lot);
      if (moved) {
        useStore.getState().nodeMove(id, last);
        setDragged((g) => {
          const { [id]: _, ...rest } = g;
          return rest;
        });
      } else if (add) {
        const soFar = chosenNow;
        const next = soFar.includes(id) ? soFar.filter((x) => x !== id) : [...soFar, id];
        if (next.length === 1) choose(next[0] as string, true);
        else chooseSeveral(next);
      } else choose(id);
    };
    view.addEventListener('pointermove', move);
    view.addEventListener('pointerup', lot);
  };

  const port = (id: string, k: PortKind, page: 'aus' | 'ein') => {
    setWire(null);
    if (portOpensDialog) {
      // A click on a port always means: the Baukasten, filtered on it; wiring is by dragging.
      setReady(null);
      setRow(null);
      setDialog(page === 'aus' ? { from: id, port: k } : { to: id, port: k });
      return;
    }
    if (ready && ready.page !== page) {
      if (page === 'ein') void connect(ready.block, id, k);
      else void connect(id, ready.block, ready.port);
      return;
    }
    const same = ready?.block === id && ready.port === k && ready.page === page;
    setReady(same ? null : { block: id, port: k, page });
    setRow(same ? null : page === 'aus' ? t.ready(name(id)) : t.readyOn(name(id), PORT_NAME[k] ?? k));
  };

  // A wire drawn out of a port: drawn here, where it ends is `dragWire`'s answer.
  const drag = (e: ReactPointerEvent<HTMLElement>, s: WireStart) => {
    const el = area.current;
    if (!el) return;
    const q = e.currentTarget.getBoundingClientRect();
    const pr = el.getBoundingClientRect();
    const sc = planeScale(el);
    const x1 = ((s.page === 'aus' ? q.right : q.left) - pr.left) / sc;
    const y1 = (q.top + q.height / 2 - pr.top) / sc;
    const f = colour(s.port ?? 'list');
    const fam = s.port ? portFamily(s.port) : undefined;
    dragWire(e, s, {
      move: (x, y) => {
        const r = el.getBoundingClientRect();
        setLots({ x1, y1, x2: (x - r.left) / sc, y2: (y - r.top) / sc, colour: f, fam });
      },
      end: () => setLots(null),
      connect: (from, to, p) => void connect(from, to, p),
      // Both ends free plugs: why, in a hint where the wire was let go (an action that could not do what was asked).
      refuse: (at) => void showHint('baukasten.freie-stecker', at, t.bothFree),
      dialog: (a) => {
        setReady(null);
        setDialog(a);
      },
    });
  };

  // Wires follow the ports where they are drawn (measured after layout).
  useLayoutEffect(() => {
    const el = area.current;
    if (!el) return;
    const pr = el.getBoundingClientRect();
    const sc = planeScale(el);
    const next: WirePath[] = [];
    for (const c of level.connections) {
      const k = connectionKinds(level, c)[0];
      const a = el.querySelector(`[data-node="${c.from}"]`);
      const b = el.querySelector(`[data-node="${c.to}"]`);
      if (!a || !b) continue;
      const pa = (k && a.querySelector(`[data-port-out="${c.from}"][data-kind="${k}"]`)) || a;
      const pb = (k && b.querySelector(`[data-port-in="${c.to}"][data-kind="${k}"]`)) || b;
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const qa = pa.getBoundingClientRect();
      const qb = pb.getBoundingClientRect();
      const x1 = (ra.right - pr.left) / sc;
      const y1 = (qa.top + qa.height / 2 - pr.top) / sc;
      const x2 = (rb.left - pr.left) / sc;
      const y2 = (qb.top + qb.height / 2 - pr.top) / sc;
      next.push({ c, d: cablePath(cable, x1, y1, x2, y2), colour: k ? colour(k) : 'liste', port: k, fam: k ? portFamily(k) : undefined });
    }
    const same = next.length === paths.length && next.every((p, i) => p.d === paths[i]?.d && p.colour === paths[i]?.colour && p.fam === paths[i]?.fam);
    if (!same) setPaths(next);
  });

  const width = Math.max(900, ...level.blocks.map((b) => pos(b.id).x + WIDTH + 60));
  const height = Math.max(420, ...level.blocks.map((b) => pos(b.id).y + Math.max(220, (heights[b.id] ?? 0) + 40)));
  const empty = (z: EventTarget) => z instanceof Element && !z.closest('[data-node], [data-erstelldialog], [data-knoten-parameter]');
  const state = useRunBase();
  const balance = nodeBalance({ workflow: level, report, path: path, state: state });
  const opener = useCreateDialogOpeners(() => !dialog, empty, () => setDialog({}));
  const sideSel: BlockSelection | null =
    side && visible && activeTrack ? { kind: 'block', track: activeTrack, node: path[0] ?? null, id: visible, reportId: reportId(path, visible), view: 'kit' } : null;
  const tp = texts.properties;
  const wireChosen = wire && level.connections.some((c) => c.from === wire.from && c.to === wire.to && c.fromPort === wire.fromPort) ? wire : null;

  // Where a node's menu opens from the keyboard: under the head of the node.
  const pointOf = (id: string): KitPoint => {
    const r = area.current?.querySelector(`:scope > [data-node="${id}"]`)?.getBoundingClientRect();
    return { x: Math.round((r?.left ?? 0) + 24), y: Math.round((r?.top ?? 0) + 28) };
  };
  // The menu of node `id`: on the chosen ones when it is one of two or more, else on it alone, chosen first.
  const openMenu = (id: string, at: KitPoint) => {
    const many = chosenNow.length > 1 && chosenNow.includes(id);
    if (!many && (visible !== id || selection.length > 0)) choose(id, true);
    setAsking(null);
    setMenu({ at, ids: many ? chosenNow : [id] });
  };
  const onMenu = (e: ReactMouseEvent<HTMLDivElement>, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    // The menu key in a browser that fires `contextmenu` for it: at the node, not at the screen's corner.
    openMenu(id, e.clientX === 0 && e.clientY === 0 ? pointOf(id) : { x: e.clientX, y: e.clientY });
  };
  // Back to the node the menu or the question was about (Escape, „Abbrechen“): the keyboard goes on from there.
  const focusNode = (id: string | undefined) => {
    const el = id ? area.current?.querySelector<HTMLElement>(`:scope > [data-node="${id}"] [data-kn-oeffnen]`) : null;
    (el ?? area.current?.parentElement)?.focus();
  };
  const ask = (a: KitAsking, at: KitPoint) => {
    setMenu(null);
    setAsking({ asking: a, at });
  };
  // A question answered: what it made is chosen (the new Workflow), what went is no longer chosen.
  const asked = (made: string | null) => {
    setSelection([]);
    setChosen(null);
    if (made) choose(made, true);
  };

  // „Baustein hinzufügen“ (the dialog unfiltered, NF2): the primary action of the Baukasten, at the top right of its
  // own area, at the end of the level's row (NE1.2, 09.12.2026); never in the window's head.
  const add = addButton ? (
    <Button
      kind="primary"
      small
      label={texts.create.addLabel}
      data={{ 'data-bk-hinzufuegen': '' }}
      pressed={dialog !== null && !dialog.from && !dialog.to}
      onClick={() => {
        setReady(null);
        setDialog(dialog ? null : {});
      }}
    >
      {texts.create.add}
    </Button>
  ) : null;
  // The switch of the docked bar and the layout's own tools: in the layout's head of the window when it
  // gives one, else in a row above the graph.
  const tools =
    sidebar || headTools ? (
      <div data-bk-werkzeuge="">
        {sidebar ? (
          <ui.Button data={{ 'data-bk-leiste-schalter': '' }} label={tp.kitSide} pressed={sideOpen} onClick={() => showKitSidebar(!sideOpen)}>
            {tp.kitSideSwitch}
          </ui.Button>
        ) : null}
        {headTools}
      </div>
    ) : null;
  return (
    <div data-bk-graph="">
      <WorkflowLevel action={add} />
      {headTarget ? createPortal(tools, headTarget) : tools}
      {balance.fehler + balance.warnung > 0 ? (
        <p data-bk-bilanz="" className={`${classes.small} ${balance.fehler > 0 ? classes.warning : ''}`}>
          {t.balance(balance.fehler, balance.warnung)}
        </p>
      ) : null}
      <div data-bk-graph-rahmen="" data-leiste-offen={side ? '' : undefined}>
        <div
          data-bk-flaeche=""
          role="group"
          // biome-ignore lint/a11y/noNoninteractiveTabindex: the plane takes Tab to open the create dialog
          tabIndex={0}
          aria-label={t.area}
          onClick={(e) => {
            // A click on the empty plane only closes what is open or armed; the dialog opens with
            // Tab or the middle button.
            if (!empty(e.target) || (e.target as Element).closest('[data-kabel-treffer]') || wireWasDragged() || dialog) return;
            setChosen(null);
            setSelection([]);
            setReady(null);
            setWire(null);
          }}
          {...opener.props}
          // A block dragged out of „Baustein hinzufügen“ is set where it is let go (NF2); the box stays open for the next.
          onDragOver={(e) => {
            if (!e.dataTransfer.types.includes(BLOCK_DRAG)) return;
            e.preventDefault();
            e.dataTransfer.dropEffect = 'copy';
          }}
          onDrop={(e) => {
            const id = e.dataTransfer.getData(BLOCK_DRAG);
            const el = area.current;
            if (!id || !el) return;
            e.preventDefault();
            const r = el.getBoundingClientRect();
            const sc = planeScale(el);
            const at = { x: Math.max(0, Math.round((e.clientX - r.left) / sc - 24)), y: Math.max(0, Math.round((e.clientY - r.top) / sc - 12)) };
            void insertFromDialog(id, {}, Number.isFinite(at.x) && Number.isFinite(at.y) ? at : undefined).then((problem) => reportMessage(problem ?? texts.create.inserted(blockById(id)?.name ?? workflowNode(id)?.name ?? id)));
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              setReady(null);
              setWire(null);
              return;
            }
            const typing = (e.target as Element).closest('input, textarea, select, [contenteditable="true"]');
            // The menu key or Umschalt+F10: the menu of the node with the focus, else of the chosen one.
            if (!typing && (e.key === 'ContextMenu' || (e.key === 'F10' && e.shiftKey))) {
              const id = (e.target as Element).closest('[data-node]')?.getAttribute('data-node') ?? chosenNow[0];
              if (!id) return;
              e.preventDefault();
              openMenu(id, pointOf(id));
              return;
            }
            // Entf: the chosen Bausteine go, after a question; not while the graph is locked (its reason is said).
            if (!typing && e.key === 'Delete' && chosenNow.length > 0) {
              e.preventDefault();
              const locked = graphLockProblem();
              if (locked) return reportMessage(locked);
              ask(askToRemove(chosenNow), pointOf(chosenNow[0] as string));
              return;
            }
            opener.onPlaneKey(e);
          }}
        >
          <div data-bk-ebene="" ref={area} style={{ width: width, height: height }}>
            <svg aria-hidden="true" width={width} height={height}>
              {lots ? <path d={`M${lots.x1},${lots.y1} L${lots.x2},${lots.y2}`} data-bk-farbe={lots.colour} data-fam={lots.fam} data-loses-kabel="" /> : null}
              {paths.map((p) => {
                const sel = wireChosen?.from === p.c.from && wireChosen.to === p.c.to && wireChosen.fromPort === p.c.fromPort;
                return (
                  <g key={`${p.c.from}-${p.c.to}-${p.c.fromPort}`}>
                    <path d={p.d} data-kabel={`${p.c.from}>${p.c.to}`} data-bk-farbe={p.colour} data-fam={p.fam} data-gewaehlt={sel ? '' : undefined} />
                    <path
                      d={p.d}
                      data-kabel-treffer=""
                      onClick={() => {
                        setWire(sel ? null : p.c);
                        setChosen(null);
                        setReady(null);
                      }}
                      onContextMenu={(e) => {
                        // A cable's menu: „Verbindung lösen“, the cable chosen first (its row says which).
                        e.preventDefault();
                        setWire(p.c);
                        setChosen(null);
                        setReady(null);
                        setAsking(null);
                        setMenu({ at: { x: e.clientX, y: e.clientY }, wire: p.c });
                      }}
                    />
                  </g>
                );
              })}
            </svg>
            {/* In the order of the run (`levelView`): the order the Fahrplan and the window „Workflow“ have (NE3). */}
            {levelView(workflow, path).blocks.map((b) => (
              <GraphNode
                key={b.id}
                id={b.id}
                pos={pos(b.id)}
                chosen={visible === b.id}
                inSelection={selection.includes(b.id)}
                ready={ready}
                onPrint={print}
                onChoose={choose}
                onPort={port}
                drag={drag}
                onDialog={(a) => {
                  setReady(null);
                  setDialog(a);
                }}
                onMenu={onMenu}
              />
            ))}
          </div>
        </div>
        {visible && !onSelect && !side ? (
          <NodeParameter id={visible} onClose={() => setChosen(null)} {...(onPage ? { onPage } : {})} {...(surfaceTarget(visible) ? { pageWays: <BlockPageWays id={visible} /> } : {})} />
        ) : null}
        {side ? (
          <aside data-bk-leiste="" aria-label={tp.kitSide}>
            <ui.Subheading>{tp.kitSide}</ui.Subheading>
            {sideSel ? <BlockPropertiesOf sel={sideSel} /> : <p className={classes.quiet}>{tp.kitSideNothing}</p>}
          </aside>
        ) : null}
      </div>
      {level.blocks.length === 0 ? (
        <p className={classes.quiet} title={t.emptyTip}>
          {t.empty}
        </p>
      ) : null}
      <div data-bk-zeile-graph="" className={classes.small}>
        {wireChosen ? (
          <ui.Row kind="aktionen">
            <span>{t.wire(name(wireChosen.from), name(wireChosen.to), PORT_NAME[wireChosen.fromPort] ?? wireChosen.fromPort)}</span>
            <ui.Button
              data={{ 'data-kabel-loesen': '' }}
              onClick={() => {
                const c = wireChosen;
                setWire(null);
                void detachWire(c.from, c.to, c.fromPort);
              }}
            >
              {t.detach}
            </ui.Button>
          </ui.Row>
        ) : (
          row ? <span>{row}</span> : null
        )}
      </div>
      {dialog ? <CreateDialog port={dialog} flow={columns} onClose={() => setDialog(null)} /> : null}
      {menu && 'ids' in menu ? (
        <KitMenu
          key={`${menu.at.x},${menu.at.y},${menu.ids.join(' ')}`}
          at={menu.at}
          ids={menu.ids}
          onClose={(how) => {
            setMenu(null);
            if (how === 'escape') focusNode(menu.ids[0]);
          }}
          onAsk={(a) => ask(a, menu.at)}
        />
      ) : null}
      {menu && 'wire' in menu ? (
        <ContextMenu key={`${menu.at.x},${menu.at.y}`} at={menu.at} label={t.wire(name(menu.wire.from), name(menu.wire.to), PORT_NAME[menu.wire.fromPort] ?? menu.wire.fromPort)} data={{ 'data-kit-menu': 'kabel' }} onClose={() => setMenu(null)}>
          <MenuHead>{t.wire(name(menu.wire.from), name(menu.wire.to), PORT_NAME[menu.wire.fromPort] ?? menu.wire.fromPort)}</MenuHead>
          <MenuItem
            id="detach"
            label={t.detach}
            refused={graphLockProblem()}
            onClick={() => {
              const locked = graphLockProblem();
              if (locked) return reportMessage(locked);
              const c = menu.wire;
              setMenu(null);
              setWire(null);
              void detachWire(c.from, c.to, c.fromPort);
            }}
          />
        </ContextMenu>
      ) : null}
      {asking ? (
        <KitAsk
          key={`${asking.asking.kind},${asking.at.x},${asking.at.y}`}
          asking={asking.asking}
          at={asking.at}
          onClose={() => {
            const first = 'ids' in asking.asking ? asking.asking.ids[0] : 'id' in asking.asking ? asking.asking.id : asking.asking.node;
            setAsking(null);
            // After the answer acted: a node that went gives the focus to the plane.
            setTimeout(() => alive.current && focusNode(first), 0);
          }}
          onDone={asked}
        />
      ) : null}
    </div>
  );
}
