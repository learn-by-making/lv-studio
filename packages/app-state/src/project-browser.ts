/**
 * The Projekt-Browser's tree: every Workflow of the project, ordered by phase („nach AVA“:
 * Ausschreibung, Vergabe, Abrechnung, and the project-wide ones) or by VE („nach VE“). Pure: it reads
 * the stack and says what stands where; the layout draws it and calls the actions (open a Workflow,
 * open a VE, put a Workflow into another phase).
 *
 * - By phase: the phase „projektweit“ first (its project-wide Workflows), then the other phases in the
 *   project's order; in each, the project-wide Workflows put into it (`all`, „alle VEs“), then each VE
 *   that has a Workflow there, with its Workflows. A phase without a Workflow stays, empty.
 * - By VE: the project-wide Workflows first (`wide`), then each VE in the project's order, with the
 *   phases it has Workflows in and those Workflows. A VE without a Workflow stays, empty.
 *
 * The phase of a Workflow is the one authority's (`phaseIdOfTrack`, `phasesOf`), never derived anew.
 */
import { phaseIdOfTrack, phasesOf, type ProjectStack, type Track } from '@lv-studio/stapel';

export type BrowserOrder = 'ava' | 've';

export interface BrowserWorkflow {
  kind: 'workflow';
  track: string;
  name: string;
  /** Its phase (id). */
  phase: string;
  trade: string | null;
}

export interface BrowserVe {
  kind: 've';
  trade: string;
  name: string;
  /** Its cost group (DIN 276), where the project knows it: „VE 352“. */
  costGroup: string | null;
  children: (BrowserPhase | BrowserWorkflow)[];
}

export interface BrowserPhase {
  kind: 'phase';
  phase: string;
  name: string;
  children: (BrowserAll | BrowserVe | BrowserWorkflow)[];
}

/** The project-wide Workflows put into a phase („alle VEs“). */
export interface BrowserAll {
  kind: 'all';
  children: BrowserWorkflow[];
}

/** The project-wide Workflows, first in the order by VE. */
export interface BrowserWide {
  kind: 'wide';
  children: BrowserWorkflow[];
}

export type BrowserNode = BrowserPhase | BrowserVe | BrowserAll | BrowserWide | BrowserWorkflow;

/** The id of the phase that holds the project-wide Workflows by default. */
export const WIDE_PHASE = 'projekt';

type BrowserStack = Pick<ProjectStack, 'phases' | 'trades' | 'tracks'>;

const workflowOf = (t: Track): BrowserWorkflow => ({ kind: 'workflow', track: t.id, name: t.name, phase: phaseIdOfTrack(t), trade: t.trade });

/** The tree of the Projekt-Browser in `order`. */
export function projectBrowser(stack: BrowserStack, order: BrowserOrder): (BrowserPhase | BrowserVe | BrowserWide)[] {
  const phases = phasesOf(stack);
  const tracks = stack.tracks;
  if (order === 'ava') {
    const ordered = [...phases.filter((p) => p.id === WIDE_PHASE), ...phases.filter((p) => p.id !== WIDE_PHASE)];
    return ordered.map((p): BrowserPhase => {
      const here = tracks.filter((t) => phaseIdOfTrack(t) === p.id);
      const wide = here.filter((t) => t.trade === null).map(workflowOf);
      if (p.id === WIDE_PHASE) return { kind: 'phase', phase: p.id, name: p.name, children: [...wide, ...veNodes(stack, here.filter((t) => t.trade !== null))] };
      const all: BrowserAll[] = wide.length > 0 ? [{ kind: 'all', children: wide }] : [];
      return { kind: 'phase', phase: p.id, name: p.name, children: [...all, ...veNodes(stack, here.filter((t) => t.trade !== null))] };
    });
  }
  const wide: BrowserWide = { kind: 'wide', children: tracks.filter((t) => t.trade === null).map(workflowOf) };
  const ves = stack.trades.map((g): BrowserVe => {
    const own = tracks.filter((t) => t.trade === g.id);
    const children = phases
      .map((p): BrowserPhase => ({ kind: 'phase', phase: p.id, name: p.name, children: own.filter((t) => phaseIdOfTrack(t) === p.id).map(workflowOf) }))
      .filter((p) => p.children.length > 0);
    return { kind: 've', trade: g.id, name: g.name, costGroup: g.costGroup ?? null, children };
  });
  return [wide, ...ves];
}

/** The VEs (in the project's order) that have one of `tracks`, each with its Workflows among them. */
function veNodes(stack: BrowserStack, tracks: readonly Track[]): BrowserVe[] {
  return stack.trades.flatMap((g): BrowserVe[] => {
    const own = tracks.filter((t) => t.trade === g.id).map(workflowOf);
    return own.length > 0 ? [{ kind: 've', trade: g.id, name: g.name, costGroup: g.costGroup ?? null, children: own }] : [];
  });
}

/** The phases a Workflow may be put into (the field „Phase“ in „Eigenschaften“): all of the project's, in order, with the one it is in marked. */
export function phaseChoices(stack: BrowserStack, track: string): { id: string; name: string; current: boolean }[] {
  const t = stack.tracks.find((x) => x.id === track);
  const now = t ? phaseIdOfTrack(t) : null;
  return phasesOf(stack).map((p) => ({ id: p.id, name: p.name, current: p.id === now }));
}
