/**
 * Das Navigationsmodell: welche Seiten es gibt — Projekt → Gewerk →
 * Phase → Workflow → Station —, was gesperrt ist, was Arbeit braucht und wohin ein Sprung führt.
 * Einmal, für jedes Layout. Ein Layout entscheidet nur, wie es das zeigt: Stapel als Schalter mit
 * Zeilen und Fahrplan, Reiter als Reiter je Workflow mit Stationen, ein neues Layout als Baum.
 *
 * Gebaut auf dem, was `@lv-studio/stapel` schon gemeinsam ableitet (`schalter()`, `phasenVon`,
 * `brauchtArbeit`): hier kommt dazu, was sonst jedes Layout für sich wüsste — die
 * Stationen eines Workflows, die Liste offener Arbeit und das Ziel eines
 * Sprungs. Rein: kein React, keine Wörter (ein Zustand ist eine Art, das Wort sagt das Layout).
 */
import {
  needsWork,
  type PhaseKey,
  phasesOf,
  type ProjectStack,
  type Step,
  type StepState,
  type TrackState,
  switches,
  isLvKind,
  lvTrackOf,
  type NodeState,
  type Track,
  workflowNodesOf,
  type LvWorkflowNode,
  ALL_PHASES,
} from '@lv-studio/stapel';
import { definitionOf, executionOrder, innerWorkflow, INPUT_NODE_ID, instanceLabel, isBuilt, mainLvBlock, OUTPUT_NODE_ID, WORKFLOW_NODE_ID } from '@lv-studio/workflow';
import { behaviourOf } from './blocks/index.js';

/* ---------- wohin ein Sprung führt ---------- */

export type NavTarget =
  /** Ein Workflow eines Gewerks (oder projektweit); `spur: null` = noch nicht angelegt, der Sprung legt ihn an. */
  | {
      kind: 'workflow';
      phase: PhaseKey;
      track: string | null;
      trade: string | null;
      station: string | null;
      /**
       * A workflow of the LV track (`lvprojekt/4`): the id of its Workflow node (the tab). Its
       * stations are the node's inner blocks, `station` is a block id then. Missing or null: the
       * track itself (every other track).
       */
      node?: string | null;
      /** Open the block `station` of `node` in the Baukasten instead of a page (a block without a page). */
      kit?: boolean;
    }
  /** Eine Position im LV, aufgeklappt. */
  | { kind: 'position'; key: string }
  /** Ein Werkzeug (Termine, Wandler, Ablage …). */
  | { kind: 'werkzeug'; id: string };

/* ---------- das Modell ---------- */

export interface NavStation {
  id: string;
  label: string;
  state: StepState;
  /** „2 von 3“, „1 Konflikt“ — wie der Fahrplan des Motors es sagt. */
  count?: string;
  /** Offen oder fehlt: hier ist Arbeit. */
  needsWork: boolean;
  target: NavTarget;
  /** Eine Station der LV-Spur ist ein Baustein: seine Katalog-Id (welche Seite er hat, `pageForBlock`). */
  definition?: string;
}

export interface NavWorkflow {
  /** Eindeutig: `phaseId:Art` (eine Art kann in zwei Phasen stehen); ein Workflow der LV-Spur `${spur}#${knoten}`. */
  key: string;
  phase: PhaseKey;
  /** Der Workflow-Knoten in der LV-Spur, den dieser Reiter zeigt (`lvprojekt/4`); sonst `null`. */
  node: string | null;
  /** Leer für die Workflows der LV-Spur: ihre Reihenfolge ist die der Knoten, nicht eine Nummer. */
  nr: string;
  label: string;
  /** Die Phase des Ablaufs, zu der der Workflow gehört, mit dem Namen des Projekts. */
  ablaufphase: string;
  ablaufphaseId: string;
  /** Der erste Workflow einer anderen Phase als der davor: das Layout setzt ihn ab. */
  groupStart: boolean;
  projektweit: boolean;
  /** Der Workflow (Spur), den ein Klick öffnet; `null` = noch nicht angelegt. */
  track: string | null;
  angelegt: boolean;
  active: boolean;
  state: TrackState;
  needsWork: boolean;
  stations: NavStation[];
  /** Wohin ein Klick führt: der Workflow, ohne Station (das Layout öffnet seine Startseite, `startStation`). */
  target: NavTarget;
  /** Die Station, auf die die Arbeit dieses Workflows wartet (`ersteStation`), oder `null`. */
  arbeitsStation: string | null;
  /**
   * Only when this LV (or the project) has two or more Workflows of this kind in this phase (a second
   * Vergabe): each of them, this one included, in the project's order, each as its own workflow. This
   * row still stands for the open one, else the first (as Stapel's row does); the top bar of the frame
   * gives each its own tab (`workflowTabsOf`).
   */
  sameKind?: NavWorkflow[];
}

export interface NavPhase {
  id: string;
  name: string;
  workflows: NavWorkflow[];
  /** Wie viele Workflows dieser Phase Arbeit brauchen. */
  open: number;
  /** Keine Workflows in diesem Gewerk: das Layout zeigt die Phase trotzdem, „leer“. */
  empty: boolean;
  /** Wohin ein Klick auf die Phase führt: ihr Mengen-&-Preise-Workflow, sonst ihr erster angelegter, sonst ihr erster; leer: `null`. */
  target: NavTarget | null;
  /** Der offene Workflow gehört zu dieser Phase. */
  active: boolean;
}

export interface NavTrade {
  id: string;
  name: string;
  active: boolean;
  /** Workflows des Gewerks, die Arbeit brauchen. */
  open: number;
}

export interface NavModel {
  project: string;
  trade: NavTrade | null;
  trades: NavTrade[];
  phases: NavPhase[];
  /** Alle Workflows des Gewerks in Reihenfolge (die Reiter). */
  workflows: NavWorkflow[];
  active: NavWorkflow | null;
  /** Wie viele andere Workflows Arbeit brauchen (der Punkt am Schalter). */
  otherOpen: number;
  /** Wo Arbeit wartet, in Reihenfolge: je Workflow die Stationen mit Arbeit, sonst der Workflow. */
  work: { workflow: NavWorkflow; station: NavStation | null }[];
  /**
   * The blocks on the top level of the open LV track beside its Workflow nodes („Außerhalb der
   * Workflows“, `outsideStations`); empty when there are none or no LV track is open.
   */
  outside: NavStation[];
}

/**
 * Wo ein Workflow aufgeht, wenn kein Ziel eine Station nennt: die Seite, für die man ihn öffnet
 * (das LV in Mengen & Preise, der Versand im Export …), sonst seine erste Station.
 */
export const START_STATION: Readonly<Partial<Record<PhaseKey, string>>> = {
  'lv-erstellung': 'mengen',
  mengen: 'mengen',
  export: 'x83',
  offen: 'sammeln',
  grundlagen: 'raumliste',
  uebergeordnet: 'titel',
  vergabe: 'angebote',
  bau: 'auftrag',
};

export function startStation(phase: PhaseKey, steps: readonly Pick<Step, 'id'>[]): string {
  return START_STATION[phase] ?? steps[0]?.id ?? 'mengen';
}

/** Die erste Station mit Arbeit, sonst die erste: wohin „was ist zu tun“ führt. */
export function firstStation(stations: readonly NavStation[]): string | null {
  return stations.find((s) => s.needsWork)?.id ?? stations[0]?.id ?? null;
}

function stations(phase: PhaseKey, track: string, trade: string | null, steps: readonly Step[]): NavStation[] {
  return steps.map((s) => ({
    id: s.id,
    label: s.label,
    state: s.state,
    ...(s.count ? { count: s.count } : {}),
    needsWork: s.state === 'offen' || s.state === 'fehlt',
    target: { kind: 'workflow', phase, track: track, trade: trade, station: s.id },
  }));
}

/** Ein Knotenzustand des gemerkten Laufs als Zustand einer Station. */
const STATE_OF_NODE: Readonly<Record<NodeState, StepState>> = {
  gut: 'erledigt',
  warnung: 'offen',
  veraltet: 'offen',
  offen: 'offen',
  fehler: 'fehlt',
  wartet: 'wartet',
  geplant: 'wartet',
};

/**
 * Die Stationen eines Workflows der LV-Spur: die Bausteine im Knoten in Laufreihenfolge, ohne
 * Eingang und Ausgang. Ihr Zustand kommt aus dem gemerkten Lauf der Spur (`lastRun`, je Baustein
 * `knoten/baustein`); ein Baustein, dessen Aufgabe ein Schritt des Fahrplans zählt
 * (`step` in seinem Verhalten, `blocks/`), nimmt dessen Zustand und Zahl — nur im Knoten des Haupt-LV (`mainLvBlock`),
 * denn die Schritte zählen das LV des Gewerks. Ein Teil-LV zählt seine eigenen Positionen aus dem
 * gemerkten Lauf. Ohne gemerkten Lauf wartet eine Station.
 */
export function nodeStations(track: Track, node: LvWorkflowNode, trade: string | null): NavStation[] {
  const inside = innerWorkflow(node.block);
  if (!inside) return [];
  const blocks = (executionOrder(inside) ?? inside.blocks).filter((b) => b.definition !== INPUT_NODE_ID && b.definition !== OUTPUT_NODE_ID);
  // The steps count the Gewerk's LV: only the node of the main LV takes them over.
  const mainNode = mainLvBlock(track.workflow)?.path[0];
  const ownLv = mainNode === undefined || mainNode === node.id;
  return blocks.map((b): NavStation => {
    const stepId = ownLv ? behaviourOf(b.definition)?.step : undefined;
    const step = stepId ? track.steps.find((x) => x.id === stepId) : undefined;
    const memory = track.lastRun?.nodes[`${node.id}/${b.id}`];
    const remembered = memory?.state;
    const def = definitionOf(b);
    // Planned, or a block without ports that only holds settings: it waits, it is no work.
    const planned = (!!def && !isBuilt(def)) || (!!def && def.inputs.length === 0 && def.outputs.length === 0);
    const state: StepState = planned ? 'wartet' : step ? step.state : remembered ? STATE_OF_NODE[remembered] : 'wartet';
    const own = b.definition === 'lv' && memory?.positions !== undefined ? `${memory.positions} Pos.` : undefined;
    const count = planned ? undefined : step ? step.count : own;
    return {
      id: b.id,
      label: instanceLabel(b),
      definition: b.definition,
      state,
      ...(count ? { count } : {}),
      needsWork: state === 'offen' || state === 'fehlt',
      target: { kind: 'workflow', phase: track.phase, track: track.id, trade, station: b.id, node: node.id },
    };
  });
}

/**
 * The blocks on the top level of an LV track that stand in no Workflow node (NB1.2): a block
 * „Baustein einfügen“ put there. In run order, without Workflow nodes, Eingang and Ausgang. A click
 * opens the Baukasten on the top level with the block chosen (`kit`, `node: null`); its state comes
 * from the remembered run of the track (`lastRun`, keyed by the plain block id on the top level).
 */
export function outsideStations(track: Track, trade: string | null): NavStation[] {
  const w = track.workflow;
  const blocks = (executionOrder(w) ?? w.blocks).filter(
    (b) => b.definition !== WORKFLOW_NODE_ID && b.definition !== INPUT_NODE_ID && b.definition !== OUTPUT_NODE_ID,
  );
  return blocks.map((b): NavStation => {
    const def = definitionOf(b);
    const planned = !!def && !isBuilt(def);
    const remembered = track.lastRun?.nodes[b.id]?.state;
    const state: StepState = planned ? 'wartet' : remembered ? STATE_OF_NODE[remembered] : 'wartet';
    return {
      id: b.id,
      label: instanceLabel(b),
      definition: b.definition,
      state,
      needsWork: state === 'offen' || state === 'fehlt',
      target: { kind: 'workflow', phase: track.phase, track: track.id, trade, station: b.id, node: null, kit: true },
    };
  });
}

/** Der Zustand eines Workflows der LV-Spur aus seinen Stationen; Nachziehen gilt für die ganze Spur. */
function nodeTrackState(trackState: TrackState, stations: readonly NavStation[]): TrackState {
  if (trackState === 'nachziehen' || trackState === 'nicht angelegt') return trackState;
  if (stations.some((s) => s.state === 'fehlt')) return 'fehlt';
  if (stations.some((s) => s.state === 'offen')) return 'zu tun';
  if (stations.length > 0 && stations.every((s) => s.state === 'erledigt')) return 'fertig';
  return 'wartet';
}

/**
 * Das ganze Navigationsbild eines Projekts für ein Gewerk. Das Gewerk ist das des offenen
 * Workflows; bei einem projektweiten das zuletzt angesehene (`gewerkId`), sonst das erste.
 */
export function navigationModel(stack: ProjectStack, activeTrack: string | null, tradeId?: string | null, activeNode?: string | null): NavModel {
  const m = switches(stack, activeTrack, tradeId);
  const trade = m.trade?.id ?? null;
  const process = phasesOf(stack);
  const workflows: NavWorkflow[] = m.tracks.flatMap((z, i): NavWorkflow[] => {
    const tab = m.tabs[i];
    const track = z.opened ? (activeTrack ?? z.track) : z.track;
    const steps = track ? (stack.tracks.find((s) => s.id === track)?.steps ?? []) : [];
    const wfTrade = z.projectWide ? null : trade;
    // The LV track (`lvprojekt/4`): one workflow per Workflow node, in block order, the node open in
    // the Baukasten (`activeNode`) active, else the first; its stations are the node's blocks.
    const lvTrack = track && isLvKind(z.phase) ? stack.tracks.find((s) => s.id === track) : undefined;
    const nodes = lvTrack ? workflowNodesOf(lvTrack) : [];
    if (lvTrack && nodes.length > 0) {
      const open = nodes.find((n) => n.id === activeNode)?.id ?? nodes[0]?.id;
      return nodes.map((n, k): NavWorkflow => {
        const st = nodeStations(lvTrack, n, wfTrade);
        const state = nodeTrackState(z.state, st);
        return {
          key: `${lvTrack.id}#${n.id}`,
          phase: z.phase,
          node: n.id,
          nr: '',
          label: n.label,
          ablaufphase: z.processPhase,
          ablaufphaseId: z.processPhaseId,
          groupStart: k === 0 ? (tab?.groupStart ?? false) : false,
          projektweit: false,
          track: lvTrack.id,
          angelegt: true,
          active: z.opened && n.id === open,
          state,
          needsWork: needsWork(state),
          stations: st,
          target: { kind: 'workflow', phase: z.phase, track: lvTrack.id, trade: wfTrade, station: null, node: n.id },
          arbeitsStation: st.some((x) => x.needsWork) ? firstStation(st) : null,
        };
      });
    }
    const one = (id: string | null, state: TrackState, active: boolean, key: string): NavWorkflow => {
      const st = id ? stations(z.phase, id, wfTrade, id === track ? steps : (stack.tracks.find((s) => s.id === id)?.steps ?? [])) : [];
      return {
        key,
        phase: z.phase,
        node: null,
        nr: z.nr,
        label: z.label,
        ablaufphase: z.processPhase,
        ablaufphaseId: z.processPhaseId,
        groupStart: tab?.groupStart ?? false,
        projektweit: z.projectWide,
        track: id,
        angelegt: id !== null,
        active,
        state,
        needsWork: id !== null && needsWork(state),
        stations: st,
        target: { kind: 'workflow', phase: z.phase, track: id, trade: wfTrade, station: null },
        arbeitsStation: st.some((x) => x.needsWork) ? firstStation(st) : null,
      };
    };
    const w = one(track, z.state, z.opened, z.key);
    // Two or more Workflows of this kind in this phase (a second Vergabe): each one, for the tabs.
    if (z.tracks.length > 1) w.sameKind = z.tracks.map((t) => one(t.id, t.state, z.opened && t.id === track, `${z.key}#${t.id}`));
    return [w];
  });
  // The phases of the project in their order (LV-Erstellung, Vergabe, Bau, projektweit), each with
  // its workflows. A phase without one stays, marked `leer`, so a workflow can be put into it.
  const phases: NavPhase[] = process.map((a) => {
    const wf = workflows.filter((w) => w.ablaufphaseId === a.id);
    const there = wf.find((w) => isLvKind(w.phase)) ?? wf.find((w) => w.angelegt) ?? wf[0];
    return {
      id: a.id,
      name: a.name,
      workflows: wf,
      open: wf.filter((w) => w.needsWork).length,
      empty: wf.length === 0,
      target: there ? there.target : null,
      active: wf.some((w) => w.active),
    };
  });
  const trades = m.trades.map((g) => ({ id: g.id, name: g.name, active: g.active, open: g.open }));
  const active = workflows.find((w) => w.active) ?? null;
  const openLv = active?.node && active.track ? stack.tracks.find((s) => s.id === active.track) : undefined;
  const outside = openLv ? outsideStations(openLv, active?.projektweit ? null : trade) : [];
  return {
    project: stack.name,
    trade: trades.find((g) => g.active) ?? null,
    trades,
    phases,
    workflows,
    active,
    otherOpen: m.tracks.flatMap((z) => z.tracks).filter((x) => x.id !== activeTrack && needsWork(x.state)).length,
    work: workflows
      .filter((w) => w.needsWork)
      .flatMap((w): { workflow: NavWorkflow; station: NavStation | null }[] => {
        const open = w.stations.filter((s) => s.needsWork);
        return open.length > 0 ? open.map((s) => ({ workflow: w, station: s })) : [{ workflow: w, station: null }];
      }),
    outside,
  };
}

/**
 * Wohin der Wechsel zu einem anderen Gewerk führt: derselbe Workflow dort, sonst seine Mengen &
 * Preise; ohne beides der Workflow, noch nicht angelegt.
 */
export function targetForTrade(stack: ProjectStack, trade: string, phase: PhaseKey): NavTarget {
  const equal = stack.tracks.find((s) => s.trade === trade && s.phase === phase);
  const quantities = lvTrackOf(stack, trade);
  const track = equal ?? quantities;
  return { kind: 'workflow', phase: track?.phase ?? phase, track: track?.id ?? null, trade, station: null, node: null };
}

/* ---------- the top bar of the frame: one tab per Workflow (track), the LV switch that keeps it ---------- */

/**
 * One tab of the top bar: one Workflow of the open LV or of the project — each Workflow node of the
 * LV-Erstellung a tab of its own (NF1: „Planung auswerten“, „Positionen“ …, a Workflow put in by „+“ too),
 * every other Workflow (track) one tab.
 */
export interface NavTab {
  /** Unique: the track's id, for a Workflow node of the LV-Erstellung `track#node`. */
  key: string;
  track: string;
  /** The Workflow node this tab shows (LV-Erstellung); null: the track itself. */
  node: string | null;
  phase: PhaseKey;
  /** The Workflow's name: a node's own name, else the track's name („Grundlagen“), else the kind's label. */
  label: string;
  /** The track's name (or the kind's label): what „Hinweise“ names when it counts a whole track's work. */
  trackLabel: string;
  projektweit: boolean;
  ablaufphaseId: string;
  /** The first tab of another phase than the tab before it: the layout sets it apart. */
  groupStart: boolean;
  active: boolean;
  /** One of its workflows (a Station of the LV-Erstellung, or the track itself) needs work. */
  needsWork: boolean;
  /** The state of the workflow that needs work, else of the open one, else of the first. */
  state: TrackState;
  /** The model's workflows of this tab: its Workflow node, else the track's one (or a second Vergabe's). */
  workflows: NavWorkflow[];
  /** Where a click leads: the Workflow node, else the track. */
  target: NavTarget;
}

/** The label of a kind (`PHASES`), for a Workflow that has no track yet. */
export function phaseLabel(phase: PhaseKey): string {
  return ALL_PHASES.find((p) => p.key === phase)?.label ?? phase;
}

/**
 * The tabs of the top bar (frame): one per Workflow of the model, in the model's order (the phases): each
 * Workflow node of the LV-Erstellung a tab named by the node (NF1), every other created track one tab named
 * by the track. A Workflow not created yet is no tab (`missingWorkflowsOf` lists those). `groupStart` is
 * counted among the tabs, so the gap stands where the phase changes between two tabs that are shown.
 * `stack` only gives the tracks' names.
 */
export function workflowTabsOf(nav: NavModel, stack?: Pick<ProjectStack, 'tracks'> | null): NavTab[] {
  const tabs: NavTab[] = [];
  for (const w of nav.workflows.flatMap((x) => x.sameKind ?? [x])) {
    if (!w.angelegt || !w.track) continue;
    const key = w.node ? `${w.track}#${w.node}` : w.track;
    const there = tabs.find((t) => t.key === key);
    if (there) {
      there.workflows.push(w);
      continue;
    }
    const trackLabel = stack?.tracks.find((t) => t.id === w.track)?.name ?? phaseLabel(w.phase);
    tabs.push({
      key,
      track: w.track,
      node: w.node,
      phase: w.phase,
      label: w.node ? w.label : trackLabel,
      trackLabel,
      projektweit: w.projektweit,
      ablaufphaseId: w.ablaufphaseId,
      groupStart: false,
      active: false,
      needsWork: false,
      state: w.state,
      workflows: [w],
      target: w.target,
    });
  }
  // A name twice (two Vergaben both called „Vergabe“): the second gets „2“ behind it, on screen only.
  const seen = new Map<string, number>();
  for (const t of tabs) {
    const n = (seen.get(t.label) ?? 0) + 1;
    seen.set(t.label, n);
    if (n > 1) t.label = `${t.label} ${n}`;
  }
  return tabs.map((t, i) => {
    const open = t.workflows.find((w) => w.active);
    const work = t.workflows.find((w) => w.needsWork);
    const first = t.workflows[0] as NavWorkflow;
    const to = open ?? first;
    return {
      ...t,
      groupStart: i > 0 && t.ablaufphaseId !== tabs[i - 1]?.ablaufphaseId,
      active: open !== undefined,
      needsWork: work !== undefined,
      state: (work ?? open ?? first).state,
      target: to.target,
    };
  });
}

/**
 * The entries of the open Workflow that are steps, not Workflow nodes (every
 * Workflow kind alike): Vergabe, Abrechnung, Grundlagen and Offene Punkte list the steps the model
 * already has for them (`NavWorkflow.stations`, from the track's Fahrplan steps) until they have a graph
 * of their own. The LV-Erstellung's entries are its Workflow nodes (`workflows`), so it has none here.
 * No open Workflow: none.
 */
export function stepsOfOpen(nav: NavModel | null): NavStation[] {
  const open = nav?.active;
  return open && open.node === null ? open.stations : [];
}

/** Work waiting in a Workflow that is not open: one line per Workflow in „Hinweise“. */
export interface OtherWork {
  track: string;
  /** The tab's name („LV-Erstellung“, „Vergabe 2“). */
  label: string;
  /** How many of its entries need work (the Workflow itself counts as one when it has none that do). */
  count: number;
  /** Where a click leads: the Workflow, as its tab opens it. */
  target: NavTarget;
}

/**
 * The Workflows (tracks) of the tabs that are not open and need work, in the tabs' order, each with how
 * many of its entries need work — the model's own judgement (`needsWork`), never the open Workflow's
 * notices. The Workflow nodes of one LV-Erstellung are one line under the track's name (its run is the open
 * one's when one of its tabs is open); a click leads to its first tab with work.
 */
export function otherWorkOf(tabs: readonly NavTab[]): OtherWork[] {
  const tracks = [...new Set(tabs.map((t) => t.track))];
  return tracks
    .map((track) => tabs.filter((t) => t.track === track))
    .filter((group) => !group.some((t) => t.active))
    .map((group) => {
      const first = group[0] as NavTab;
      return {
        track: first.track,
        label: first.trackLabel,
        count: group.flatMap((t) => t.workflows).reduce((n, w) => n + (w.stations.filter((s) => s.needsWork).length || (w.needsWork ? 1 : 0)), 0),
        target: (group.find((t) => t.needsWork) ?? first).target,
      };
    })
    .filter((o) => o.count > 0);
}

/** The Workflows the open LV (and the project) does not have yet, in the model's order: what the plus offers. */
export function missingWorkflowsOf(nav: NavModel): NavWorkflow[] {
  return nav.workflows.filter((w) => !w.angelegt);
}

/** Where a change of the LV leads (`tradeSwitch`). */
export type TradeSwitch =
  /** The same Workflow in the other LV (or the project-wide one, unchanged): open it. */
  | { kind: 'open'; target: NavTarget }
  /** The other LV has no Workflow of this kind: nothing is opened; `target` creates it (`track: null`). */
  | { kind: 'missing'; phase: PhaseKey; label: string; target: NavTarget };

/**
 * Change the LV and keep the Workflow: Abrechnung of Bodenbelag → Abrechnung of
 * Maler. The LV-Erstellung keeps its node by kind (Mengen → Mengen), else its first node. A project-wide
 * Workflow stays as it is, only the LV changes. When the other LV has no Workflow of this kind, the
 * answer is `missing` — never a silent fall back to its LV-Erstellung (that is `targetForTrade`, which
 * Stapel and Reiter keep). Without an open Workflow: `targetForTrade`.
 */
export function tradeSwitch(stack: ProjectStack, trade: string, from: { track: string | null; node?: string | null }): TradeSwitch {
  const open = from.track ? stack.tracks.find((s) => s.id === from.track) : undefined;
  if (!open) return { kind: 'open', target: targetForTrade(stack, trade, 'lv-erstellung') };
  if (!open.trade) return { kind: 'open', target: { kind: 'workflow', phase: open.phase, track: open.id, trade, station: null, node: null } };
  const same = stack.tracks.find((s) => s.trade === trade && s.phase === open.phase);
  if (!same) {
    return { kind: 'missing', phase: open.phase, label: phaseLabel(open.phase), target: { kind: 'workflow', phase: open.phase, track: null, trade, station: null, node: null } };
  }
  const nodes = isLvKind(same.phase) ? workflowNodesOf(same) : [];
  const kind = from.node ? workflowNodesOf(open).find((n) => n.id === from.node)?.kind : undefined;
  const node = (kind ? nodes.find((n) => n.kind === kind)?.id : undefined) ?? nodes[0]?.id ?? null;
  return { kind: 'open', target: { kind: 'workflow', phase: same.phase, track: same.id, trade, station: null, node } };
}
