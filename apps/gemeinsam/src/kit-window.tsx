/**
 * The Baukasten window of Stapel and Reiter: what both layouts did twice —
 * the window and its close, the level shown, where a node stands, pressing, dragging and
 * double-clicking a node, arming and wiring ports, drawing a loose wire, measuring the wires, the
 * empty canvas, the message line and the rows of the list view — lives here once. The layouts keep
 * only their drawing (node card, wire shape, catalogue, module panel, toolbar) and the arrangement.
 *
 * The state is the layout's own UI store (`KitUiStore`: the fields both stores share), the actions
 * are the layout's (`KitActions`: they log and recalculate in the layout's words), the words of the
 * messages come from the layout (`KitWords`). Everything goes through `KitWindow`'s context, so a
 * part inside the window asks `useKit()`.
 *
 * The node marks and result parts (↻ ❄ ◆ „ungeprüft“, ⤓, the tiles) look the same in both layouts:
 * their rules are in `kit-window.css`, scoped to `[data-kit-window]`.
 */
import { useGraphLock, useStack, useStore } from '@lv-studio/app-state';
import {
  type BlockDefinition,
  type BlockInstance,
  type Connection,
  connectionKinds,
  definitionOf,
  executionOrder,
  instanceLabel,
  outputKinds,
  type PlugEnd,
  type PortKind,
  type PortSlot,
  portSlots,
  reportId,
  WORKFLOW_NODE_ID,
  type Workflow,
  workflowAtPath,
} from '@lv-studio/workflow';
import { createContext, type ReactNode, type RefObject, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { planeScale, useGraphZoom } from './graph-zoom.js';
import { CreateDialog, type Port, useCreateDialogOpeners } from './create.js';
import { type KitGrid, type KitPos, kitStartPositions } from './kit-layout.js';
import { WorkflowLevel } from './level.js';
import { NodeParameter, showNodeView, useNodeState } from './node.js';
import { useDesign } from './design.js';
import { openBlock } from './work-block.js';
import { select } from './selection.js';
import { WithProjectLevel } from './project-graph.js';
import { KIT_WINDOW_ID, restoreWindow, WindowFrame } from './window-frame.js';
import { dragWire, type WireStart, wireWasDragged } from './wire.js';
import './kit-window.css';

/* ---------- what a layout hands in ---------- */

/** The fields of a layout's UI store the kit window reads and writes (both stores have them). */
export interface KitUiState {
  bkWindow: boolean;
  selNode: string | null;
  /** Shift-click picks several, to collapse them into a Workflow node (0058). */
  selection: string[];
  selEdge: Connection | null;
  /** An output armed by a click: an input clicked next wires from it. */
  arm: string | null;
  /** An input armed by a click (0058): an output clicked next wires into it. */
  armIn: { block: string; port: PortKind } | null;
  dialog: Port | null;
  msg: string;
  refuse: boolean;
  /** Places while a node is dragged; dropped, they go into the workflow (0058). */
  nodePos: Record<string, KitPos>;
}

export type KitUiPatch = Partial<KitUiState>;

/** The layout's UI store, as far as the kit window needs it (a zustand hook fits). */
export interface KitUiStore {
  <T>(select: (u: KitUiState) => T): T;
  getState(): KitUiState & { set: (patch: KitUiPatch | ((u: KitUiState) => KitUiPatch)) => void };
  subscribe(listener: (now: KitUiState, before: KitUiState) => void): () => void;
}

/** The layout's actions on the level shown: they check, log in its words and recalculate. */
export interface KitActions {
  /** `null` when wired, else the reason (`connectionProblem`). */
  connect: (from: string, to: string, port?: PortKind) => Promise<string | null>;
  disconnect: (from: string, to: string, port?: PortKind) => Promise<void>;
  remove: (id: string) => Promise<void>;
}

/** The words of the layout's messages. */
export interface KitWords {
  /** A port's kind as the layout names it. */
  port: (k: PortKind) => string;
  connected: (from: string, to: string) => string;
  arm: (name: string) => string;
  armIn: (name: string, port: string) => string;
}

export interface KitSetup {
  ui: KitUiStore;
  actions: KitActions;
  words: KitWords;
  /** Places saved in this browser before 0058 D2 (`NODE_POS_OLD`). */
  oldPositions: Readonly<Record<string, KitPos>>;
}

const KitContext = createContext<KitSetup | null>(null);

/** The setup of the kit window around this part. */
export function useKit(): KitSetup {
  const k = useContext(KitContext);
  if (!k) throw new Error('useKit() outside a KitWindow');
  return k;
}

/**
 * Wire `from` → `to` of `port`: with `plug`, the free plug at one end takes the kind and the
 * name of the other end first (`kitPlugTake`), then the layout's connect action makes the wire. A
 * refused wire leaves the plug free.
 */
export async function connectWithPlug(actions: KitActions, from: string, to: string, port: PortKind, plug?: PlugEnd): Promise<string | null> {
  if (plug) {
    const store = useStore.getState();
    const before = store.workflow;
    const refused = store.kitPlugTake(from, to, port, plug);
    if (refused) return refused;
    const problem = await actions.connect(from, to, port);
    if (problem) useStore.setState({ workflow: before });
    return problem;
  }
  return actions.connect(from, to, port);
}

/** Say something in the window's message line (refused: shown as a refusal). */
export function kitMessage(ui: KitUiStore, text: string, refuse: boolean): void {
  ui.getState().set({ msg: text, refuse });
}

/* ---------- the window ---------- */

/**
 * The Baukasten as a window of its own, never inside the page: — □ ⧉ ✕ in its
 * bar; the project level above it while that is shown. ✕ clears what is chosen and armed, and
 * `closePatch` says where the layout goes back to (Stapel's layer, Reiter's view).
 */
export function KitWindow({
  setup,
  title,
  closePatch,
  children,
}: {
  setup: KitSetup;
  title: string;
  closePatch: Record<string, unknown>;
  children: ReactNode;
}) {
  const open = setup.ui((u) => u.bkWindow);
  // Made small when a page opened from it: the layout going to its Baukasten place again
  // (Stapel's layer, Reiter's view — the keys `closePatch` sets back) brings it back.
  useEffect(
    () =>
      setup.ui.subscribe((now, before) => {
        const at = now as unknown as Record<string, unknown>;
        const was = before as unknown as Record<string, unknown>;
        if (Object.entries(closePatch).some(([k, v]) => at[k] !== was[k] && at[k] !== v)) restoreWindow(KIT_WINDOW_ID);
      }),
    [setup, closePatch],
  );
  // A node chosen in the Baukasten is what „Eigenschaften“ shows now (3b-1): by its report id on the
  // level the Baukasten stands on. It does not replace `selNode`.
  useEffect(
    () =>
      setup.ui.subscribe((now, before) => {
        if (!now.selNode || now.selNode === before.selNode) return;
        const track = useStack.getState().activeTrack;
        if (!track) return;
        const path = useStore.getState().kitPath;
        select({ kind: 'block', track, node: path[0] ?? null, id: now.selNode, reportId: reportId(path, now.selNode) });
      }),
    [setup],
  );
  if (!open) return null;
  const close = () =>
    setup.ui.getState().set({ bkWindow: false, ...closePatch, selNode: null, selection: [], arm: null, armIn: null, dialog: null } as KitUiPatch);
  return (
    <KitContext.Provider value={setup}>
      <WindowFrame id={KIT_WINDOW_ID} title={title} onClose={close}>
        {/* Only the scope of the shared rules (kit-window.css); it draws nothing itself. */}
        <div data-kit-window="" style={{ display: 'contents' }}>
          <WithProjectLevel>{children}</WithProjectLevel>
        </div>
      </WindowFrame>
    </KitContext.Provider>
  );
}

/** The level line (WorkflowLevel) with the window's selection; a search jump selects the block. */
export function KitLevel() {
  const { ui } = useKit();
  const selNode = ui((u) => u.selNode);
  const selection = ui((u) => u.selection);
  const set = ui.getState().set;
  return (
    <WorkflowLevel
      selection={selection.length > 0 ? selection : selNode ? [selNode] : []}
      onSelectionClear={() => set({ selection: [], selNode: null })}
      onChoose={(id) => set({ selNode: id })}
    />
  );
}

/** The parameter window of the chosen node, while the graph is shown. */
export function KitNodeWindow({ graph }: { graph: boolean }) {
  const { ui } = useKit();
  const selNode = ui((u) => u.selNode);
  if (!graph || !selNode) return null;
  return <NodeParameter id={selNode} onClose={() => ui.getState().set({ selNode: null })} />;
}

/* ---------- the level and where its nodes stand ---------- */

/** The workflow on the level the Baukasten shows (0058): the top, or inside Workflow nodes. */
export function useKitLevel(): Workflow {
  return useStore((s) => workflowAtPath(s.workflow, s.kitPath));
}

/** A dragged node is dropped: its place goes into the workflow (0058). */
function file(ui: KitUiStore, id: string): void {
  const p = ui.getState().nodePos[id];
  if (p) useStore.getState().nodeMove(id, p);
  ui.getState().set((u) => {
    const { [id]: _, ...rest } = u.nodePos;
    return { nodePos: rest };
  });
}

/* ---------- a node ---------- */

export interface KitNode {
  block: BlockInstance;
  def: BlockDefinition;
  /** Chosen alone or in the Shift selection. */
  chosen: boolean;
  /** Its output is armed. */
  armed: boolean;
  /** The `data-*` and handlers of the node's frame (the layout adds class, style and its drawing). */
  frame: {
    'data-node': string;
    'data-workflow-knoten': '' | undefined;
    'data-gewaehlt': '' | undefined;
    'data-zustand': string;
    'data-frozen': '' | undefined;
    /** Wired in, wired nowhere on: the layout draws a small end mark after it (display only). */
    'data-chain-end': '' | undefined;
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
    onDoubleClick: (e: React.MouseEvent<HTMLElement>) => void;
  };
  /**
   * The ports as drawn, in order: for an Eingang, an Ausgang and a Workflow node its plugs —
   * free ones too, `kind: null` —, for any other block its kinds; each with its name and handlers.
   */
  ins: KitPort[];
  outs: KitPort[];
  /** An input port's handlers (`data-port-in`, `data-kind`, pressing draws a wire, a click arms or wires). */
  input: (k: PortKind) => {
    'data-port-in': string;
    'data-kind': PortKind;
    disabled?: boolean;
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
    onClick: () => Promise<void>;
  };
  output: (k: PortKind) => {
    'data-port-out': string;
    'data-kind': PortKind;
    disabled?: boolean;
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
    onClick: () => Promise<void>;
  };
  /** The port the create button under an armed port starts from, or null (no button). */
  createPort: Port | null;
  /** The create dialog, opened from that button. */
  openDialog: (port: Port) => void;
  /** Choose the node (its ⊗/! sign opens the parameter window). */
  choose: () => void;
}

/** A port of a node for the layout's drawing. */
export interface KitPort extends PortSlot {
  /** Stable key for the list. */
  key: string;
  /** A wire reaches it. */
  used: boolean;
  props: {
    'data-port-in'?: string;
    'data-port-out'?: string;
    'data-kind'?: PortKind;
    'data-plug'?: number;
    'data-plug-free'?: '';
    disabled?: boolean;
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => void;
    onClick: () => Promise<void>;
  };
}

/** Elements inside a node whose press is not a press on the node (they handle their own). */
const OWN_PRESS = '.port, .anhaengen, [data-knoten-zeichen]';

/**
 * Everything a node of the kit graph does, for the layout's drawing: press and let go chooses it
 * (on „Einstellungen“), Shift-click adds it to the selection, dragging moves it; a double-click goes
 * into a Workflow node and opens any other block's page (`openBlock`), with Shift in a window
 * of its own. Ports: a click arms, the other side wires (`KitActions.connect`), pressing draws a wire
 * (`drag`). While the graph is locked nothing moves and the ports are off.
 */
export function useKitNode(
  id: string,
  pos: KitPos,
  drag: (e: React.PointerEvent<HTMLElement>, start: WireStart) => void,
  readOnly = false,
): KitNode | null {
  const { ui, actions, words } = useKit();
  const { texts } = useDesign();
  const workflow = useKitLevel();
  // „Graph gesperrt“: no moving, no wiring; choosing and the double-click stay.
  const locked = useGraphLock((g) => g.locked);
  const fixed = readOnly || locked;
  const selNode = ui((u) => u.selNode);
  const selection = ui((u) => u.selection);
  const arm = ui((u) => u.arm);
  const armIn = ui((u) => u.armIn);
  // The state on the node: ⊗ and red border, ! and ochre border — from `knotenZustand`.
  const nodeState = useNodeState(id);
  const block = workflow.blocks.find((b) => b.id === id);
  const def = block ? definitionOf(block) : undefined;
  if (!block || !def) return null;
  const set = ui.getState().set;
  const message = (text: string, refuse: boolean) => kitMessage(ui, text, refuse);
  const chosen = selNode === id || selection.includes(id);
  const name = instanceLabel(block);

  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    // A port draws a wire; the create button under an armed port is no node click either — the
    // pointer-up below would clear the arming and unmount it before its click arrives.
    if ((e.target as HTMLElement).closest(OWN_PRESS)) return;
    // The graph may be drawn in a browser window of its own: follow the pointer there.
    const view = e.currentTarget.ownerDocument.defaultView ?? window;
    // Shift-click adds to the selection that can be collapsed into a Workflow node (0058).
    const add = e.shiftKey;
    const sx = e.clientX;
    const sy = e.clientY;
    // A zoomed plane (graph-zoom.ts) moves less than the pointer does.
    const scale = planeScale(e.currentTarget);
    let moved = false;
    const move = (ev: PointerEvent) => {
      const dx = (ev.clientX - sx) / scale;
      const dy = (ev.clientY - sy) / scale;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      if (!moved || locked) return;
      ui.getState().set((u) => ({ nodePos: { ...u.nodePos, [id]: { x: Math.max(0, pos.x + dx), y: Math.max(0, pos.y + dy) } } }));
    };
    const up = () => {
      view.removeEventListener('pointermove', move);
      view.removeEventListener('pointerup', up);
      if (moved) {
        if (locked) kitMessage(ui, texts.node.lockedNote, true);
        else file(ui, id);
      } else if (add) {
        const soFar = selection.length > 0 ? selection : selNode ? [selNode] : [];
        set({ selection: soFar.includes(id) ? soFar.filter((x) => x !== id) : [...soFar, id], selNode: null, selEdge: null, msg: '', refuse: false, arm: null });
      } else {
        // A click opens the node's parameters, on „Einstellungen".
        if (selNode !== id) showNodeView('einstellungen');
        set({ selNode: selNode === id ? null : id, selection: [], selEdge: null, msg: '', refuse: false, arm: null });
      }
    };
    view.addEventListener('pointermove', move);
    view.addEventListener('pointerup', up);
  };

  const choose = () => set({ selNode: id, selection: [], selEdge: null, arm: null, msg: '', refuse: false });
  const onDoubleClick = (e: React.MouseEvent<HTMLElement>) => {
    if ((e.target as HTMLElement).closest(OWN_PRESS)) return;
    if (block.definition === WORKFLOW_NODE_ID) {
      set({ selNode: null, selection: [] });
      useStore.getState().kitIn(id);
      return;
    }
    // Every block opens its page (an Arbeitsbaustein its surface), with Shift in a
    // window of its own; without a page its node window, on „Einstellungen“.
    openBlock(id, choose, (text) => kitMessage(ui, text, false), texts.node, e.shiftKey);
  };

  const input = (k: PortKind) => ({
    'data-port-in': id,
    'data-kind': k,
    ...(fixed ? { disabled: true } : {}),
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => drag(e, { block: id, port: k, page: 'ein' }),
    onClick: async () => {
      if (wireWasDragged()) return;
      if (!arm) {
        // No output armed: this input is (0058) — an output clicked next wires into it.
        const off = armIn?.block === id && armIn.port === k;
        set({ armIn: off ? null : { block: id, port: k }, selNode: null, selEdge: null });
        message(off ? '' : words.armIn(name, words.port(k)), false);
        return;
      }
      const from = arm;
      set({ arm: null });
      const problem = await actions.connect(from, id, k);
      if (problem) message(problem, true);
      else {
        const a = workflow.blocks.find((b) => b.id === from);
        message(words.connected(a ? instanceLabel(a) : from, name), false);
      }
    },
  });

  const output = (k: PortKind) => ({
    'data-port-out': id,
    'data-kind': k,
    ...(fixed ? { disabled: true } : {}),
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => drag(e, { block: id, port: k, page: 'aus' }),
    onClick: async () => {
      if (wireWasDragged()) return;
      if (armIn) {
        const destination = armIn;
        set({ armIn: null });
        const problem = await actions.connect(id, destination.block, destination.port);
        const b = workflow.blocks.find((x) => x.id === destination.block);
        message(problem ?? words.connected(name, b ? instanceLabel(b) : destination.block), problem !== null);
        return;
      }
      set({ arm: arm === id ? null : id, selNode: null, selEdge: null });
      message(arm === id ? '' : words.arm(name), false);
    },
  });

  // A free plug: a wire drawn out of it takes the kind of the port it reaches; a click while an
  // output is armed plugs that output's first kind the block has no plug for yet.
  const freePort = (slot: PortSlot, side: 'in' | 'out'): KitPort['props'] => {
    const plug = slot.plug as number;
    const page = side === 'in' ? 'ein' : 'aus';
    return {
      ...(side === 'in' ? { 'data-port-in': id } : { 'data-port-out': id }),
      'data-plug': plug,
      'data-plug-free': '',
      ...(fixed ? { disabled: true } : {}),
      onPointerDown: (e: React.PointerEvent<HTMLElement>) => drag(e, { block: id, plug, page }),
      onClick: async () => {
        if (wireWasDragged()) return;
        const source = side === 'in' && arm ? workflow.blocks.find((b) => b.id === arm) : undefined;
        const taken = new Set(portSlots(block, side).flatMap((s) => (s.kind ? [s.kind] : [])));
        const kind = source ? portSlots(source, 'out').find((s) => s.kind && !taken.has(s.kind))?.kind : undefined;
        if (!source || !kind) {
          message(texts.node.plugFreeHint, false);
          return;
        }
        set({ arm: null });
        const problem = await connectWithPlug(actions, source.id, id, kind, { block: id, side: 'in', plug });
        message(problem ?? words.connected(instanceLabel(source), name), problem !== null);
      },
    };
  };
  const slotsOf = (side: 'in' | 'out'): KitPort[] =>
    portSlots(block, side).map((slot, i) => ({
      ...slot,
      key: slot.kind ?? `frei-${slot.plug ?? i}`,
      used: slot.kind !== null && workflow.connections.some((c) => (side === 'in' ? c.to === id && c.toPort === slot.kind : c.from === id && c.fromPort === slot.kind)),
      props: slot.kind === null ? freePort(slot, side) : { ...(side === 'in' ? input(slot.kind) : output(slot.kind)), ...(slot.plug !== null ? { 'data-plug': slot.plug } : {}) },
    }));

  const createPort: Port | null = fixed
    ? null
    : arm === id && outputKinds(def).length > 0
      ? { from: id }
      : armIn?.block === id
        ? { to: id, port: armIn.port }
        : null;

  return {
    block,
    def,
    chosen,
    armed: arm === id,
    frame: {
      'data-node': id,
      'data-workflow-knoten': block.definition === WORKFLOW_NODE_ID ? '' : undefined,
      'data-gewaehlt': chosen ? '' : undefined,
      'data-zustand': nodeState.stage,
      'data-frozen': nodeState.frozen ? '' : undefined,
      'data-chain-end': workflow.connections.some((c) => c.to === id) && !workflow.connections.some((c) => c.from === id) ? '' : undefined,
      onPointerDown,
      onDoubleClick,
    },
    ins: slotsOf('in'),
    outs: slotsOf('out'),
    input,
    output,
    createPort,
    // The create dialog opens through the store, the same path as a wire let go on the canvas.
    openDialog: (port: Port) => set({ dialog: port, arm: null, armIn: null }),
    choose,
  };
}

/* ---------- the graph ---------- */

/** What the layout's wire shape gets for one wire, measured after layout, relative to the plane. */
export interface KitWireGeometry {
  c: Connection;
  /** The kind the wire carries (its first), if known. */
  kind: PortKind | undefined;
  /** Right edge of the source node, middle of its output port. */
  x1: number;
  y1: number;
  /** Left edge of the target node, middle of its input port. */
  x2: number;
  y2: number;
}

export interface KitGraphBehaviour<W> {
  workflow: Workflow;
  /** Where a node stands: dragged now, else saved with the workflow, else saved in this browser before, else laid out. */
  pos: (id: string) => KitPos;
  name: (id: string) => string;
  plane: RefObject<HTMLDivElement | null>;
  /** The wires, in the layout's shape. */
  paths: W[];
  /** A wire being drawn out of a port, from (x1, y1) to the pointer. */
  loose: { x1: number; y1: number; x2: number; y2: number; port: PortKind | undefined } | null;
  drag: (e: React.PointerEvent<HTMLElement>, start: WireStart) => void;
  /** The canvas's handlers: a click on empty space clears; Tab or the middle button opens the create dialog. */
  canvas: {
    onClick: (e: React.MouseEvent<HTMLElement>) => void;
    onKeyDown: (e: React.KeyboardEvent<HTMLElement>) => void;
  } & ReturnType<typeof useCreateDialogOpeners>['props'];
  /** Choose a wire (or let go of it). */
  chooseWire: (c: Connection, chosen: boolean) => void;
  /** The create dialog while it is open. */
  dialog: ReactNode;
}

/**
 * The graph's behaviour, for the layout's drawing: positions, wiring by dragging (`dragWire`), the
 * wires measured after layout in the layout's `shape`, the empty canvas. `labels` is the selector
 * of the layout's wire labels (a click on one is no click on the empty canvas).
 */
export function useKitGraph<W extends { d: string }>({
  grid,
  readOnly = false,
  labels,
  shape,
}: {
  /** The layout's grid and node measure (`kit-layout.ts`). */
  grid: KitGrid;
  readOnly?: boolean;
  labels: string;
  shape: (g: KitWireGeometry, before: readonly W[]) => W;
}): KitGraphBehaviour<W> {
  const { ui, actions, words, oldPositions } = useKit();
  const workflow = useKitLevel();
  const locked = useGraphLock((g) => g.locked);
  const nodePos = ui((u) => u.nodePos);
  const dialog = ui((u) => u.dialog);
  const set = ui.getState().set;
  const plane = useRef<HTMLDivElement>(null);
  useGraphZoom(plane);
  const [paths, setPaths] = useState<W[]>([]);
  const [loose, setLoose] = useState<KitGraphBehaviour<W>['loose']>(null);
  // Measured node heights (after layout), so a node never starts inside the one above it.
  const [heights, setHeights] = useState<Record<string, number>>({});
  const defaults = kitStartPositions(workflow, grid, heights);
  const pos = (id: string) => nodePos[id] ?? workflow.positions?.[id] ?? oldPositions[id] ?? defaults[id] ?? { x: 40, y: 40 };
  const name = (id: string) => {
    const b = workflow.blocks.find((x) => x.id === id);
    return b ? instanceLabel(b) : id;
  };

  // A wire drawn out of a port (0058): the layout draws it, `dragWire` decides where it ends.
  const drag = (e: React.PointerEvent<HTMLElement>, start: WireStart) => {
    const el = plane.current;
    if (!el || readOnly || locked) return;
    const q = e.currentTarget.getBoundingClientRect();
    const pr = el.getBoundingClientRect();
    const s = planeScale(el);
    const x1 = ((start.page === 'aus' ? q.right : q.left) - pr.left) / s;
    const y1 = (q.top + q.height / 2 - pr.top) / s;
    dragWire(e, start, {
      move: (x, y) => {
        const r = el.getBoundingClientRect();
        setLoose({ x1, y1, x2: (x - r.left) / s, y2: (y - r.top) / s, port: start.port });
      },
      end: () => setLoose(null),
      connect: async (from, to, port, plug) => {
        set({ arm: null, armIn: null });
        const problem = await connectWithPlug(actions, from, to, port, plug);
        kitMessage(ui, problem ?? words.connected(name(from), name(to)), problem !== null);
      },
      refuse: (reason) => kitMessage(ui, reason, true),
      dialog: (port) => set({ dialog: port, arm: null, armIn: null }),
    });
  };
  // Double-click on the empty canvas, or Tab on the canvas itself: the create dialog from nowhere.
  const empty = (t: EventTarget) => t instanceof Element && !t.closest(`[data-node], [data-erstelldialog], ${labels}`);

  useLayoutEffect(() => {
    const el = plane.current;
    if (!el) return;
    const pr = el.getBoundingClientRect();
    const s = planeScale(el);
    const next: W[] = [];
    for (const c of workflow.connections) {
      const kind = connectionKinds(workflow, c)[0];
      const a = el.querySelector(`[data-node="${c.from}"]`);
      const b = el.querySelector(`[data-node="${c.to}"]`);
      if (!a || !b) continue;
      const pa = (kind && a.querySelector(`[data-port-out="${c.from}"][data-kind="${kind}"]`)) || a;
      const pb = (kind && b.querySelector(`[data-port-in="${c.to}"][data-kind="${kind}"]`)) || b;
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      const qa = pa.getBoundingClientRect();
      const qb = pb.getBoundingClientRect();
      next.push(
        shape(
          {
            c,
            kind,
            x1: (ra.right - pr.left) / s,
            y1: (qa.top + qa.height / 2 - pr.top) / s,
            x2: (rb.left - pr.left) / s,
            y2: (qb.top + qb.height / 2 - pr.top) / s,
          },
          next,
        ),
      );
    }
    const same = next.length === paths.length && next.every((p, i) => p.d === paths[i]?.d);
    if (!same) setPaths(next);
    const measured: Record<string, number> = {};
    for (const n of el.querySelectorAll<HTMLElement>('[data-node]')) {
      const id = n.getAttribute('data-node');
      if (id && n.offsetHeight > 0) measured[id] = n.offsetHeight;
    }
    const keys = Object.keys(measured);
    const moved = keys.length !== Object.keys(heights).length || keys.some((k) => Math.abs((heights[k] ?? 0) - (measured[k] ?? 0)) > 1);
    if (moved) setHeights(measured);
  });

  const opener = useCreateDialogOpeners(() => !readOnly && !useGraphLock.getState().locked && !ui.getState().dialog, empty, () => set({ dialog: {}, arm: null, armIn: null }));
  return {
    workflow,
    pos,
    name,
    plane,
    paths,
    loose,
    drag,
    canvas: {
      onClick: (e) => {
        if (readOnly) return;
        // A click on the empty canvas only closes what is open or armed; the dialog opens with Tab or
        // the middle button.
        if (!empty(e.target) || (e.target as Element).closest('.hit') || wireWasDragged()) return;
        if (ui.getState().dialog) return;
        set({ selNode: null, selection: [], arm: null, armIn: null, selEdge: null });
      },
      ...opener.props,
      onKeyDown: opener.onPlaneKey,
    },
    chooseWire: (c, chosen) => {
      if (!readOnly) set({ selEdge: chosen ? null : c, selNode: null, msg: '', refuse: false });
    },
    dialog: dialog ? <CreateDialog port={dialog} onClose={() => set({ dialog: null })} /> : null,
  };
}

/* ---------- the message line ---------- */

export type KitMessage =
  | { kind: 'message'; text: string; refuse: boolean }
  | { kind: 'node'; id: string; name: string; description: string; remove: (() => void) | null }
  | { kind: 'wire'; from: string; to: string; kinds: string; loosen: (() => void) | null }
  | { kind: 'hint' };

/**
 * What the message line says: a message, the chosen node (with „entfernen“), the chosen wire (with
 * „lösen“), or the hint. While the graph is locked there is no „entfernen“ and no „lösen“.
 */
export function useKitMessage(): KitMessage {
  const { ui, actions, words } = useKit();
  const workflow = useKitLevel();
  const locked = useGraphLock((g) => g.locked);
  const msg = ui((u) => u.msg);
  const refuse = ui((u) => u.refuse);
  const selNode = ui((u) => u.selNode);
  const selEdge = ui((u) => u.selEdge);
  const set = ui.getState().set;
  const label = (id: string) => {
    const b = workflow.blocks.find((x) => x.id === id);
    return b ? instanceLabel(b) : id;
  };
  if (msg) return { kind: 'message', text: msg, refuse };
  const block = selNode ? workflow.blocks.find((b) => b.id === selNode) : undefined;
  if (selNode && block) {
    const def = definitionOf(block);
    return {
      kind: 'node',
      id: selNode,
      name: label(selNode),
      description: def?.description ?? '',
      remove: locked
        ? null
        : () => {
            set({ selNode: null });
            void actions.remove(selNode);
          },
    };
  }
  if (selEdge) {
    return {
      kind: 'wire',
      from: label(selEdge.from),
      to: label(selEdge.to),
      kinds: connectionKinds(workflow, selEdge).map(words.port).join(', '),
      loosen: locked
        ? null
        : () => {
            set({ selEdge: null });
            void actions.disconnect(selEdge.from, selEdge.to, selEdge.fromPort);
          },
    };
  }
  return { kind: 'hint' };
}

/* ---------- the list view ---------- */

export interface KitListRow {
  block: BlockInstance;
  name: string;
  ins: Connection[];
  outs: Connection[];
  /** The other blocks of the level, to wire to. */
  others: BlockInstance[];
  choose: () => void;
  chooseWire: (c: Connection) => void;
  connect: (to: string) => Promise<void>;
}

/** The chain in run order as rows (null order: the chain has a loop, the rows stand as placed). */
export function useKitList(): { cyclic: boolean; rows: KitListRow[]; label: (id: string) => string } {
  const { ui, actions, words } = useKit();
  const workflow = useKitLevel();
  const set = ui.getState().set;
  const order = executionOrder(workflow);
  const label = (id: string) => {
    const b = workflow.blocks.find((x) => x.id === id);
    return b ? instanceLabel(b) : id;
  };
  return {
    cyclic: order === null,
    label,
    rows: (order ?? workflow.blocks).map((b) => ({
      block: b,
      name: instanceLabel(b),
      ins: workflow.connections.filter((c) => c.to === b.id),
      outs: workflow.connections.filter((c) => c.from === b.id),
      others: workflow.blocks.filter((x) => x.id !== b.id),
      choose: () => set({ selNode: b.id, selEdge: null, msg: '', refuse: false }),
      chooseWire: (c) => set({ selEdge: c, selNode: null, msg: '', refuse: false }),
      connect: async (to) => {
        if (!to) return;
        const problem = await actions.connect(b.id, to);
        kitMessage(ui, problem ?? words.connected(instanceLabel(b), label(to)), problem !== null);
      },
    })),
  };
}
