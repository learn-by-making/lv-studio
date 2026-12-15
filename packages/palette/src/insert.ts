/**
 * Into the palette and back out.
 *
 * - **Laying in** copies a workflow (or a phase's workflows) with the own blocks it uses. Nothing of
 *   the project travels: no LV, no files, only blocks, wires, settings and places.
 * - **Putting back** goes through the paths the app already has, never a second one: a workflow
 *   becomes **one Workflow node** in the open Spur, so it runs through `runWorkflow()`
 *   like any nested workflow; a phase becomes new Spuren through `addSpur()` and `setWorkflow()`.
 * - Every wire is laid again through `connectionProblem()`, on the receiver's catalogue: what does
 *   not fit there is left out **and named**. Block ids are given anew, so a file from elsewhere
 *   cannot bring a clash.
 * - **What a workflow gives outward is its `ausgang`**: the node's outer
 *   ports are the kinds its top-level Eingang takes and its Ausgang gives. Without them it is put in
 *   without outer ports — it still runs, and what it produces is collected like any result.
 */
import type { OwnBlock } from '@lv-studio/eigene-bausteine';
import {
  addTrack,
  type Result,
  freeId,
  withLog,
  createPhase,
  isOldLvKind,
  lvTrackOf,
  OLD_LV_KINDS,
  phaseIdOfTrack,
  phaseOf,
  phasesOf,
  type ProjectStack,
  setWorkflow,
  slug,
  trackTitle,
  type When,
  setWorkflowPhase,
} from '@lv-studio/stapel';
import {
  OUTPUT_NODE_ID,
  type BlockDefinition,
  blockById,
  blockRetirement,
  type Connection,
  connectionProblem,
  INPUT_NODE_ID,
  innerWorkflow,
  instanceLabel,
  type NodePosition,
  type BlockInstance,
  nextInstanceId,
  nextInstanceIdIn,
  type PortKind,
  PORT_NAME,
  plugKinds,
  readPlugs,
  readConnections,
  RETIRED_WORD,
  WORKFLOW_IN_WORKFLOW,
  WORKFLOW_NODE_ID,
  type Workflow,
  type WorkflowKind,
  emptyWorkflow,
  nodeRevision,
  withIdsFreeIn,
  workflowAtPath,
  workflowKindOf,
} from '@lv-studio/workflow';
import { definitionsIn, type Palette, type PaletteEntry, type PhaseWorkflow, withoutLvBound } from './format.js';

/* ---------- what a workflow gives outward ---------- */

export interface Interface {
  /** Kinds the workflow takes from outside (its top-level Eingang). */
  eingaenge: PortKind[];
  /** Kinds it gives outward (its top-level Ausgang). */
  ausgaenge: PortKind[];
  /** True when it has an Eingang or an Ausgang at all. */
  hat: boolean;
}


/** The outer ports a workflow has as a node: from its Eingang and Ausgang on the top level. */
export function interfaceOf(w: Workflow): Interface {
  const from = (id: string) => [...new Set(w.blocks.filter((b) => b.definition === id).flatMap((b) => plugKinds(readPlugs(b.config))))];
  const has = w.blocks.some((b) => b.definition === INPUT_NODE_ID || b.definition === OUTPUT_NODE_ID);
  return { eingaenge: from(INPUT_NODE_ID), ausgaenge: from(OUTPUT_NODE_ID), hat: has };
}

/** „Räume hinein, LV heraus“, or that it has no outer ports. */
export function interfaceSentence(s: Interface): string {
  if (s.eingaenge.length === 0 && s.ausgaenge.length === 0) {
    return s.hat
      ? 'Eingang und Ausgang ohne Datenart: ohne äußere Anschlüsse.'
      : 'Ohne Ausgang: wird ohne äußere Anschlüsse eingesetzt, Ergebnisse entstehen innen.';
  }
  const parts: string[] = [];
  if (s.eingaenge.length > 0) parts.push(`${s.eingaenge.map((k) => PORT_NAME[k]).join(', ')} hinein`);
  if (s.ausgaenge.length > 0) parts.push(`${s.ausgaenge.map((k) => PORT_NAME[k]).join(', ')} heraus`);
  return `${parts.join(', ')}.`;
}

/* ---------- own blocks a workflow uses ---------- */

/** The own blocks a workflow uses (inside Workflow nodes too), each once. `finde` is the register. */
export function ownBlocksIn(
  workflows: readonly Workflow[],
  find: (blockId: string) => OwnBlock | undefined,
): OwnBlock[] {
  const from: OwnBlock[] = [];
  for (const d of workflows.flatMap(definitionsIn)) {
    const b = d.startsWith('eigen:') ? find(d) : undefined;
    if (b && !from.some((x) => x.id === b.id && x.version === b.version)) from.push(b);
  }
  return from;
}

/* ---------- laying in ---------- */

export interface InsertDetails {
  name: string;
  beschreibung?: string;
  /** ISO date-time, injected (no clock is read here). */
  datum: string;
  /** The kind of the Workflow node the workflow is the inside of (`kindAt`), kept with the entry. */
  kind?: WorkflowKind;
  /** That node's template revision, when above 1. */
  revision?: number;
}

/**
 * The kind (and template revision above 1) of the Workflow node at the end of `path` in `root`, to
 * lay its inside into the palette with (`InsertDetails`). Empty on the top level and for a node
 * without a kind.
 */
export function kindAt(root: Workflow, path: readonly string[]): { kind?: WorkflowKind; revision?: number } {
  const last = path[path.length - 1];
  if (last === undefined) return {};
  const node = workflowAtPath(root, path.slice(0, -1)).blocks.find((b) => b.id === last);
  const kind = node ? workflowKindOf(node) : null;
  if (!node || !kind) return {};
  const revision = nodeRevision(node);
  return { kind, ...(revision > 1 ? { revision } : {}) };
}

/** A plain copy (JSON values only), so a later edit in the Spur does not change the palette. */
function copy<T>(x: T): T {
  return JSON.parse(JSON.stringify(x)) as T;
}

function entryId(p: Pick<Palette, 'eintraege'>, name: string): string {
  return freeId(slug(name), p.eintraege.map((e) => e.id));
}

/** A workflow as a palette entry. Refused (null with the reason) without a name or without blocks. */
export function workflowEntry(
  p: Pick<Palette, 'eintraege'>,
  workflow: Workflow,
  details: InsertDetails,
  find: (blockId: string) => OwnBlock | undefined,
): { ok: true; eintrag: PaletteEntry; hinweise: string[] } | { ok: false; grund: string } {
  const name = details.name.trim();
  if (!name) return { ok: false, grund: 'Ein Eintrag der Palette braucht einen Namen.' };
  if (workflow.blocks.length === 0) return { ok: false, grund: 'Der Workflow hat keine Bausteine; ein leerer Workflow gehört nicht in die Palette.' };
  // A palette workflow is blank: what points to positions of this LV stays here, and is named.
  const { workflow: w, weggelassen } = withoutLvBound(copy(workflow), `„${name}“`);
  const revision = details.kind && details.revision !== undefined && details.revision > 1 ? details.revision : undefined;
  return {
    ok: true,
    eintrag: {
      id: entryId(p, name),
      name,
      art: 'workflow',
      ...(details.beschreibung?.trim() ? { beschreibung: details.beschreibung.trim() } : {}),
      datum: details.datum,
      inhalt: { workflow: { ...w, name }, ...(details.kind ? { kind: details.kind } : {}), ...(revision !== undefined ? { revision } : {}) },
      bausteine: ownBlocksIn([w], find),
    },
    hinweise: weggelassen,
  };
}

/**
 * A phase as a palette entry: the phase's name and the workflows of its Spuren for one Gewerk (and
 * the project-wide ones). `workflowVon` gives the current workflow of a Spur (the open one lives in
 * the engine). Refused without a name or when the phase is not in the project.
 */
export function phaseEntry(
  p: Pick<Palette, 'eintraege'>,
  stack: ProjectStack,
  phaseId: string,
  trade: string | null,
  details: InsertDetails,
  find: (blockId: string) => OwnBlock | undefined,
  workflowOf: (trackId: string) => Workflow | undefined = () => undefined,
): { ok: true; eintrag: PaletteEntry; hinweise: string[] } | { ok: false; grund: string } {
  const phase = phasesOf(stack).find((x) => x.id === phaseId);
  if (!phase) return { ok: false, grund: 'Diese Phase ist nicht im Projekt.' };
  const name = details.name.trim() || phase.name;
  const tracks = stack.tracks.filter(
    (s) => phaseIdOfTrack(s) === phase.id && (s.trade === null || s.trade === trade),
  );
  const notes: string[] = [];
  const workflows: PhaseWorkflow[] = tracks.map((s) => {
    const r = withoutLvBound(copy(workflowOf(s.id) ?? s.workflow), `„${name}“ › „${s.name}“`);
    notes.push(...r.weggelassen);
    return { art: s.phase, name: s.name, workflow: r.workflow };
  });
  return {
    ok: true,
    eintrag: {
      id: entryId(p, name),
      name,
      art: 'phase',
      ...(details.beschreibung?.trim() ? { beschreibung: details.beschreibung.trim() } : {}),
      datum: details.datum,
      inhalt: { phase: { id: phase.id, name: phase.name }, workflows },
      bausteine: ownBlocksIn(
        workflows.map((w) => w.workflow),
        find,
      ),
    },
    hinweise: notes,
  };
}

/** The palette with one more entry (its id made free once more). */
export function add(p: Palette, e: PaletteEntry): Palette {
  const id = freeId(e.id, p.eintraege.map((x) => x.id));
  return { ...p, eintraege: [...p.eintraege, { ...e, id }] };
}

/** The palette without the entry `id`. */
export function remove(p: Palette, id: string): Palette {
  return { ...p, eintraege: p.eintraege.filter((e) => e.id !== id) };
}

/** Same content, regardless of id and date: a file loaded twice does not double the palette. */
export function sameContent(a: PaletteEntry, b: PaletteEntry): boolean {
  return a.art === b.art && a.name === b.name && JSON.stringify(a.inhalt) === JSON.stringify(b.inhalt);
}

/** Entries from a file into the palette: new ones join (ids made free), equal ones are said. */
export function merge(p: Palette, fresh: readonly PaletteEntry[]): { palette: Palette; dazu: string[]; schonDa: string[] } {
  let out = p;
  const added: string[] = [];
  const alreadyThere: string[] = [];
  for (const e of fresh) {
    if (out.eintraege.some((x) => sameContent(x, e))) alreadyThere.push(e.name);
    else {
      out = add(out, e);
      added.push(e.name);
    }
  }
  return { palette: out, dazu: added, schonDa: alreadyThere };
}

/* ---------- putting back: one workflow, wires through connectionProblem ---------- */

export interface Fitted {
  workflow: Workflow;
  /** What was left out or is worth knowing, in German. */
  meldungen: string[];
}

/**
 * A palette workflow made fit for the receiver: block ids given anew (`raumliste`, `lv-2` …), every
 * wire read with the receiver's catalogue (`verbindungenLesen`) and laid again only where
 * `connectionProblem()` allows it. A block the receiver does not know stays in (it is planned, and
 * `workflowIssues()` says so) and is named. Workflow nodes inside are made fit the same way.
 */
export function fitWorkflow(
  w: Workflow,
  find: (id: string) => BlockDefinition | undefined = blockById,
  where = '',
): Fitted {
  const messages: string[] = [];
  let fresh: Workflow = { id: w.id, name: w.name, blocks: [], connections: [] };
  const newId = new Map<string, string>();
  for (const b of w.blocks) {
    const id = nextInstanceId(fresh, b.definition);
    newId.set(b.id, id);
    let config = copy(b.config);
    const inner = innerWorkflow(b);
    if (inner) {
      const r = fitWorkflow(inner, find, `${where}${instanceLabel(b)} › `);
      config = { ...config, workflow: r.workflow };
      messages.push(...r.meldungen);
    }
    if (!find(b.definition)) messages.push(`${where}„${instanceLabel(b)}“ (${b.definition}) ist hier nicht im Baukasten; er bleibt eingeplant und läuft nicht.`);
    // A retired block that the palette kept: it comes along and runs, and is named.
    const held = find(b.definition);
    const retired = held ? blockRetirement(held) : null;
    if (retired) messages.push(`${where}„${instanceLabel(b)}“ ${RETIRED_WORD}: ${retired.reason} Er kommt mit und läuft wie bisher.`);
    fresh = { ...fresh, blocks: [...fresh.blocks, { ...b, id, config }] };
  }
  const n = (id: string) => newId.get(id) ?? id;
  const name = (id: string) => {
    const b = fresh.blocks.find((x) => x.id === id);
    return b ? instanceLabel(b) : id;
  };
  const readResult = readConnections(
    fresh.blocks,
    w.connections.map((c) => ({ ...c, from: n(c.from), to: n(c.to) })),
    find,
  );
  for (const c of readResult) {
    const problem = c.fromPort === c.toPort ? connectionProblem(fresh, c.from, c.to, c.fromPort) : `Ausgang ${PORT_NAME[c.fromPort]} passt nicht auf Eingang ${PORT_NAME[c.toPort]}.`;
    if (problem === 'Diese Verbindung besteht bereits.') continue;
    if (problem !== null) {
      messages.push(`${where}Kabel „${name(c.from)}“ → „${name(c.to)}“ (${PORT_NAME[c.fromPort]}) nicht gelegt: ${problem}`);
      continue;
    }
    const wires: Connection = { from: c.from, to: c.to, fromPort: c.fromPort, toPort: c.toPort };
    fresh = { ...fresh, connections: [...fresh.connections, wires] };
  }
  if (w.positions) {
    const positions: Record<string, NodePosition> = {};
    for (const [old, p] of Object.entries(w.positions)) {
      const id = newId.get(old);
      if (id && Number.isFinite(p?.x) && Number.isFinite(p?.y)) positions[id] = { x: p.x, y: p.y };
    }
    if (Object.keys(positions).length > 0) fresh = { ...fresh, positions: positions };
  }
  return { workflow: fresh, meldungen: messages };
}

export interface WorkflowInserted {
  workflow: Workflow;
  /** The new Workflow node. */
  knotenId: string;
  schnittstelle: Interface;
  meldungen: string[];
}

/**
 * A palette workflow into `ziel` as one Workflow node named after the entry; an entry that keeps
 * the kind of the node it came from comes back as a node of that kind (and revision). No outer wire
 * is guessed: the planner connects the node like any block (the same rule as for own blocks).
 *
 * Every block id is free on **every** level of `root`, the whole graph `target` is a level of
 * (block files and results are keyed by the plain id); `root` defaults to `target`, which is right
 * only when `target` is the top level.
 */
export function insertWorkflow(
  target: Workflow,
  entry: { id: string; name: string; inhalt: { workflow: Workflow; kind?: WorkflowKind; revision?: number } },
  find: (id: string) => BlockDefinition | undefined = blockById,
  place?: NodePosition,
  root: Workflow = target,
): WorkflowInserted {
  const r = fitWorkflow(entry.inhalt.workflow, find);
  const { kind, revision } = entry.inhalt;
  // `target`'s blocks join in case it is not a level of `root`: free in both, either way.
  const taken: Workflow = { ...emptyWorkflow(''), blocks: [...root.blocks, ...target.blocks] };
  const nodeId = nextInstanceIdIn(taken, kind ? `wf-${kind}` : WORKFLOW_NODE_ID);
  const placeholder: BlockInstance = { id: nodeId, definition: WORKFLOW_NODE_ID, config: {} };
  const fitted = withIdsFreeIn({ ...taken, blocks: [...taken.blocks, placeholder] }, r.workflow).workflow;
  // Q40 (NE16.7): a Workflow contains no Workflows. An entry that holds only Workflows (an LV-Erstellung put in
  // whole) brings them beside the others, never inside one node; the store refuses any other entry with Workflows.
  if (holdsOnlyWorkflows(fitted)) {
    const nodes = fitted.blocks;
    return {
      workflow: { ...target, blocks: [...target.blocks, ...nodes], connections: [...target.connections, ...fitted.connections] },
      knotenId: (nodes[0] as BlockInstance).id,
      schnittstelle: interfaceOf(fitted),
      meldungen: [...r.meldungen, workflowsBesideSentence(entry.name, nodes.length)],
    };
  }
  const inner: Workflow = { ...fitted, id: `palette:${entry.id}`, name: entry.name };
  const config = { ...(kind ? { kind, ...(revision !== undefined && revision > 1 ? { revision } : {}) } : {}), workflow: inner };
  const workflow: Workflow = {
    ...target,
    blocks: [...target.blocks, { id: nodeId, definition: WORKFLOW_NODE_ID, label: entry.name, config }],
    ...(place ? { positions: { ...target.positions, [nodeId]: { x: Math.max(0, Math.round(place.x)), y: Math.max(0, Math.round(place.y)) } } } : {}),
  };
  return { workflow, knotenId: nodeId, schnittstelle: interfaceOf(inner), meldungen: r.meldungen };
}

/** Whether a palette workflow's inside is only Workflow nodes (the level of a Vergabeeinheit, put in whole). */
export function holdsOnlyWorkflows(w: Workflow): boolean {
  return w.blocks.length > 0 && w.blocks.every((b) => b.definition === WORKFLOW_NODE_ID);
}

const workflowsBesideSentence = (name: string, n: number) =>
  `„${name}“: ${n === 1 ? 'ein Workflow steht' : `${n} Workflows stehen`} neben den anderen, nicht in einem Workflow (ein Workflow enthält keine Workflows).`;

/* ---------- putting back: a phase into the project ---------- */

export type PhaseInserted =
  | { ok: true; stack: ProjectStack; spuren: string[]; meldungen: string[] }
  | { ok: false; reason: string };

/**
 * A palette phase into the project: the phase joins the project's list when it is missing (by id;
 * a name already there is reused), and each of its workflows becomes a new Spur — through
 * `addSpur()`, so it is wired by the template's rules like any Spur — whose workflow is the palette's,
 * made fit by `workflowEinpassen()` — and is put into that phase (`setWorkflowPhase`),
 * whatever its kind. A per-Gewerk workflow needs `gewerk`; without one it is left out and named.
 * The project log says what was put in.
 */
export function insertPhase(
  stack: ProjectStack,
  entry: { name: string; inhalt: { phase: { id: string; name: string }; workflows: readonly PhaseWorkflow[] } },
  trade: string | null,
  when: When,
  find: (id: string) => BlockDefinition | undefined = blockById,
): PhaseInserted {
  const { phase, workflows } = entry.inhalt;
  if (trade !== null && !stack.trades.some((g) => g.id === trade)) return { ok: false, reason: 'Dieses Gewerk ist nicht im Projekt.' };
  const messages: string[] = [];
  let out = stack;
  const existing = phasesOf(out);
  const same = existing.find((x) => x.id === phase.id) ?? existing.find((x) => x.name === phase.name);
  let targetId = same?.id ?? '';
  if (!same) {
    // Through the one door for new phases: name checked, id kept when free, logged.
    const r = createPhase(out, { name: phase.name, id: phase.id }, when);
    if (!r.ok) return { ok: false, reason: r.reason };
    out = r.stack;
    targetId = r.id;
    messages.push(`Phase „${phase.name}“ angelegt.`);
  }
  const tracks: string[] = [];
  for (const w of workflows) {
    const def = phaseOf(w.art);
    const g = def.scope === 'gewerk' ? trade : null;
    if (def.scope === 'gewerk' && g === null) {
      messages.push(`„${w.name}“ gehört zu einem Gewerk; ohne gewähltes Gewerk nicht eingesetzt.`);
      continue;
    }
    // A workflow of the LV work (`lvprojekt/4`): a Gewerk has one LV-Erstellung, and the workflow
    // becomes a Workflow node in its graph, whatever phase the palette had it in.
    const lvTrack = (w.art === 'lv-erstellung' || isOldLvKind(w.art)) && g !== null ? lvTrackOf(out, g) : undefined;
    if (lvTrack) {
      const e = fitWorkflow({ ...w.workflow, name: w.name }, find, `${w.name}: `);
      messages.push(...e.meldungen);
      const kind = OLD_LV_KINDS[w.art];
      const id = nextInstanceIdIn(lvTrack.workflow, `wf-${kind ?? 'palette'}`);
      const placeholder: BlockInstance = { id, definition: WORKFLOW_NODE_ID, config: {} };
      const inside = withIdsFreeIn({ ...lvTrack.workflow, blocks: [...lvTrack.workflow.blocks, placeholder] }, e.workflow).workflow;
      // Q40 (NE16.7): Workflows in it go beside the others; a mix of Workflows and Bausteine is not put in.
      if (holdsOnlyWorkflows(inside)) {
        const beside = { ...lvTrack.workflow, blocks: [...lvTrack.workflow.blocks, ...inside.blocks], connections: [...lvTrack.workflow.connections, ...inside.connections] };
        out = setWorkflow(out, lvTrack.id, beside, when);
        messages.push(workflowsBesideSentence(w.name, inside.blocks.length));
        if (!tracks.includes(lvTrack.id)) tracks.push(lvTrack.id);
        continue;
      }
      if (inside.blocks.some((b) => b.definition === WORKFLOW_NODE_ID)) {
        messages.push(`„${w.name}“ nicht eingesetzt: ${WORKFLOW_IN_WORKFLOW}`);
        continue;
      }
      const node: BlockInstance = { id, definition: WORKFLOW_NODE_ID, label: w.name, config: { ...(kind ? { kind } : {}), workflow: inside } };
      out = setWorkflow(out, lvTrack.id, { ...lvTrack.workflow, blocks: [...lvTrack.workflow.blocks, node] }, when);
      messages.push(`„${w.name}“ steht als Workflow in der LV-Erstellung von „${trackTitle(out, lvTrack)}“, nicht verbunden: „Verbindungen vorschlagen“ im Baukasten.`);
      if (!tracks.includes(lvTrack.id)) tracks.push(lvTrack.id);
      continue;
    }
    if (isOldLvKind(w.art)) {
      messages.push(`„${w.name}“ ist ein Workflow der LV-Erstellung; dieses Gewerk hat noch keine. Zuerst die LV-Erstellung anlegen.`);
      continue;
    }
    const before = new Set(out.tracks.map((s) => s.id));
    const r: Result = addTrack(out, { phase: w.art, trade: g, name: w.name }, when);
    if (!r.ok) {
      messages.push(`„${w.name}“ nicht eingesetzt: ${r.reason}`);
      continue;
    }
    const track = r.stack.tracks.find((s) => !before.has(s.id));
    if (!track) continue;
    const e = fitWorkflow({ ...w.workflow, name: w.name }, find, `${w.name}: `);
    messages.push(...e.meldungen);
    // Ids free on every level of the new Spur's graph, not only per level as `fitWorkflow` gives them.
    out = setWorkflow(r.stack, track.id, withIdsFreeIn(emptyWorkflow(''), e.workflow).workflow, when);
    // Into the phase that was put in, not the phase of its kind.
    const z = setWorkflowPhase(out, track.id, targetId, when);
    if (z.ok) out = z.stack;
    else messages.push(`„${trackTitle(out, track)}“ bleibt in der Phase seiner Art: ${z.reason}`);
    tracks.push(track.id);
  }
  out = withLog(
    out,
    when,
    `Aus der Palette eingesetzt: Phase „${entry.name}“ mit ${tracks.length} Workflow${tracks.length === 1 ? '' : 's'}${messages.length > 0 ? ` (${messages.length} Hinweis${messages.length === 1 ? '' : 'e'})` : ''}`,
  );
  return { ok: true, stack: out, spuren: tracks, meldungen: messages };
}
