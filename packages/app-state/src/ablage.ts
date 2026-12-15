import {
  allBlocks,
  type BlockInstance,
  changeWorkflowAtPath,
  definitionOf,
  filePlugs,
  holdsOneFile,
  INPUT_NODE_ID,
  inputKinds,
  kindOfFile,
  nextInstanceIdIn,
  type PortKind,
  plugFileSet,
  readPlugs,
  roleOf,
  type Workflow,
  workflowAtPath,
} from '@lv-studio/workflow';
import type { BlockFile } from './runners.js';

/**
 * The Ablage (KA3): the one store of the files of a Vergabeeinheit. Every file is loaded at an IN
 * and held there (`blockFiles` of the IN); a plug of an IN names the file it hands on. A file one IN
 * loaded can be the source of a plug of another IN.
 */

/** One file of the Ablage: its name, the IN that loaded it, and where that IN sits. */
export interface AblageEntry {
  name: string;
  /** The IN that holds the file (its plain id) and the path of the Workflow nodes it sits in. */
  inId: string;
  path: readonly string[];
  /** The plugs that hand the file on, as `path/inId#plug`; empty: in the Ablage, read by no plug. */
  plugs: string[];
}

function inBlocks(root: Workflow): { path: string[]; block: BlockInstance }[] {
  return allBlocks(root).filter((f) => f.block.definition === INPUT_NODE_ID);
}

/** Every file of the Ablage of `root`, each name once (the first IN that loaded it). */
export function ablageOf(root: Workflow, blockFiles: Readonly<Record<string, readonly BlockFile[]>>): AblageEntry[] {
  const out: AblageEntry[] = [];
  const ins = inBlocks(root);
  for (const { path, block } of ins) {
    for (const f of blockFiles[block.id] ?? []) {
      if (out.some((e) => e.name === f.name)) continue;
      out.push({ name: f.name, inId: block.id, path, plugs: [] });
    }
  }
  for (const { path, block } of ins) {
    for (const p of filePlugs(block.config)) {
      const entry = out.find((e) => e.name === p.file);
      if (entry) entry.plugs.push(`${[...path, block.id].join('/')}#${p.index}`);
    }
  }
  return out;
}

/**
 * The Datenart of a file of the Ablage by its name and the start of its text (`kindOfFile`): what a plug
 * that reads it would carry. Null when no IN holds it or IN cannot read it.
 */
export function ablageFileKind(
  root: Workflow,
  blockFiles: Readonly<Record<string, readonly BlockFile[]>>,
  name: string,
): PortKind | null {
  const held = ablageFileIn(root, blockFiles, name);
  if (!held) return null;
  const head = typeof held.inhalt === 'string' ? held.inhalt.slice(0, 600) : new TextDecoder().decode(held.inhalt.slice(0, 600));
  return kindOfFile(name, head);
}

/** A file of the Ablage by its name: held by any IN of `root`. */
export function ablageFileIn(
  root: Workflow,
  blockFiles: Readonly<Record<string, readonly BlockFile[]>>,
  name: string,
): BlockFile | undefined {
  for (const { block } of inBlocks(root)) {
    const found = (blockFiles[block.id] ?? []).find((f) => f.name === name);
    if (found) return found;
  }
  return undefined;
}

/** The IN on the level the block `instanceId` sits on, with that level's path; null without one. */
export function inOfBlock(root: Workflow, instanceId: string): { inId: string; path: string[] } | null {
  const found = allBlocks(root).find((f) => f.block.id === instanceId);
  if (!found) return null;
  const level = workflowAtPath(root, found.path);
  const input = level.blocks.find((b) => b.definition === INPUT_NODE_ID);
  return input ? { inId: input.id, path: found.path } : null;
}

/**
 * The IN on the level of `instanceId`, put there first when the level is inside a Workflow node and
 * has none (a node drawn from a template without one). Null on the top level without an IN.
 */
export function inEnsure(root: Workflow, instanceId: string): { workflow: Workflow; inId: string; path: string[] } | null {
  const have = inOfBlock(root, instanceId);
  if (have) return { workflow: root, ...have };
  const found = allBlocks(root).find((f) => f.block.id === instanceId);
  if (!found || found.path.length === 0) return null;
  const id = nextInstanceIdIn(root, INPUT_NODE_ID);
  const input: BlockInstance = { id, definition: INPUT_NODE_ID, config: { plugs: [] } };
  const workflow = changeWorkflowAtPath(root, found.path, (w) => ({ ...w, blocks: [input, ...w.blocks] }));
  return { workflow, inId: id, path: found.path };
}

/** Can the block `instance` take `kind` on a wire (an input or a connectable file port)? */
export function takesKind(instance: BlockInstance, kind: PortKind): boolean {
  const def = definitionOf(instance);
  return def ? inputKinds(def).includes(kind) : false;
}

/**
 * The file `file` (of `kind`) as the source of a plug of the IN on the level of `targetId`, wired
 * from that plug into the block: the plug that holds the file already, else a free one, else a new
 * one. A wire of that kind from IN into the block is replaced (it carried something else). Null when
 * the block has no IN on its level or does not take the kind; the caller then says so.
 */
export function inFileWire(
  root: Workflow,
  targetId: string,
  file: string,
  kind: PortKind,
): { workflow: Workflow; inId: string; path: string[]; plug: number } | null {
  const found = allBlocks(root).find((f) => f.block.id === targetId);
  if (!found || !takesKind(found.block, kind)) return null;
  const at = inEnsure(root, targetId);
  if (!at) return null;
  const set = plugFileSet(at.workflow, at.path, at.inId, file, kind);
  if (!set.ok) return null;
  const one = holdsOneFile(found.block.definition);
  // A wire from this IN without a plug carries every plug of its kind: so that a file loaded for one block
  // does not reach the others (NE14: an offer for the Preisspiegel is no LV for the AVA-Rückimport), such a
  // wire into another block keeps to the plug that takes the cable from outside, what it carried before.
  const inBlock = workflowAtPath(set.workflow, at.path).blocks.find((b) => b.id === at.inId);
  const cable = inBlock ? readPlugs(inBlock.config).findIndex((p) => p.kind === kind && !p.source) : -1;
  const pinned = (c: Workflow['connections'][number]) =>
    cable >= 0 && c.from === at.inId && c.to !== targetId && c.fromPort === kind && c.plug === undefined ? { ...c, plug: cable } : c;
  const workflow = changeWorkflowAtPath(set.workflow, at.path, (w) => ({
    ...w,
    connections: [
      // A block that holds one file reads only the new one; one that reads several (LV-Vergleich) keeps the others.
      ...w.connections.filter((c) => !(c.from === at.inId && c.to === targetId && c.fromPort === kind && (one || c.plug === set.plug))).map(pinned),
      { from: at.inId, to: targetId, fromPort: kind, toPort: kind, plug: set.plug },
    ],
  }));
  return { workflow, inId: at.inId, path: at.path, plug: set.plug };
}

/** The file names the plugs of an IN hand on, by plug place. */
export function plugFiles(instance: BlockInstance): Map<number, string> {
  return new Map(readPlugs(instance.config).flatMap((p, i) => (p.source ? [[i, p.source.file] as [number, string]] : [])));
}

/** The files of the Ablage that plugs of IN hand into the block `instanceId` (on its level). */
export function inFilesInto(root: Workflow, instanceId: string): string[] {
  const found = allBlocks(root).find((f) => f.block.id === instanceId);
  if (!found) return [];
  const level = workflowAtPath(root, found.path);
  const out: string[] = [];
  for (const c of level.connections) {
    if (c.to !== instanceId) continue;
    const input = level.blocks.find((b) => b.id === c.from && b.definition === INPUT_NODE_ID);
    if (!input) continue;
    for (const p of filePlugs(input.config)) {
      if (p.kind === c.fromPort && (c.plug === undefined || c.plug === p.index) && !out.includes(p.file)) out.push(p.file);
    }
  }
  return out;
}

/**
 * The wires `after` has beyond `before` that leave an IN on a kind some of its plugs hold files of:
 * each takes the first such plug no wire leaves from yet (the Baukasten draws one port per kind), so
 * a cable drawn from IN carries one file; with every such plug wired already it carries them all.
 */
export function plugOfNewWires(before: Workflow, after: Workflow): Workflow {
  if (after === before) return after;
  let connections = [...after.connections];
  for (let i = 0; i < connections.length; i += 1) {
    const c = connections[i] as Workflow['connections'][number];
    if (before.connections.includes(c) || c.plug !== undefined) continue;
    const input = after.blocks.find((b) => b.id === c.from && b.definition === INPUT_NODE_ID);
    if (!input) continue;
    const free = filePlugs(input.config).find((p) => p.kind === c.fromPort && !connections.some((x) => x.from === input.id && x.plug === p.index));
    if (free) connections = connections.map((x, j) => (j === i ? { ...x, plug: free.index } : x));
  }
  return { ...after, connections };
}

/**
 * The IN of the level `path` (a Workflow node), put there first when it has none: the page of a
 * Workflow loads its inputs there (KA3). Null for the top level or a path that is no node.
 */
export function inAt(root: Workflow, path: readonly string[]): { workflow: Workflow; inId: string } | null {
  if (path.length === 0) return null;
  const level = workflowAtPath(root, path);
  if (level === root) return null;
  const have = level.blocks.find((b) => b.definition === INPUT_NODE_ID);
  if (have) return { workflow: root, inId: have.id };
  const id = nextInstanceIdIn(root, INPUT_NODE_ID);
  const input: BlockInstance = { id, definition: INPUT_NODE_ID, config: { plugs: [] } };
  return { workflow: changeWorkflowAtPath(root, path, (w) => ({ ...w, blocks: [input, ...w.blocks] })), inId: id };
}

/**
 * Plug `plug` of the IN `inId` on the level `path` holds a file of `kind`: when no wire leaves the
 * plug yet, it is wired into the first block of the level that takes `kind` and gets nothing of it
 * yet — the same wire the Baukasten draws (KA3: the inputs chosen on a Workflow's page).
 */
export function plugWireFirst(root: Workflow, path: readonly string[], inId: string, plug: number, kind: PortKind): Workflow {
  const level = workflowAtPath(root, path);
  if (level.connections.some((c) => c.from === inId && c.plug === plug)) return root;
  const free = (b: BlockInstance) =>
    b.definition !== INPUT_NODE_ID && takesKind(b, kind) && !level.connections.some((c) => c.to === b.id && c.toPort === kind);
  const target = level.blocks.find(free);
  if (!target) return root;
  // NE8.7: an Ansicht on the level that takes the same Datenart and has nothing at it shows the file too
  // (the model of „Modell → Positionen“ in its IFC-Ansicht); it only shows, it changes nothing downstream.
  const views = level.blocks.filter((b) => b !== target && free(b) && roleOf(b.definition) === 'ansicht');
  return changeWorkflowAtPath(root, path, (w) => ({
    ...w,
    connections: [
      ...w.connections,
      ...[target, ...views].map((b) => ({ from: inId, to: b.id, fromPort: kind, toPort: kind, plug })),
    ],
  }));
}
