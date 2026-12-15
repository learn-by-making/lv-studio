/**
 * The files of IN and OUT (NF1): what a click on IN or OUT of a Workflow lists by name, each to open in
 * the preview (`previewOf`). One answer for the Fahrplan's stop and the window „Workflow“.
 *
 * - IN: the files its plugs hold, from the Ablage (`blockFiles` of the IN that loaded each, a file another
 *   IN loaded too), with their own names; a plug that takes a cable from outside on the Workflow node lists
 *   what the Workflow or Baustein at the other end gives on that kind (its result files).
 * - OUT: the result files of the blocks wired into it, on the kinds wired (a Workflow node behind it: what
 *   that node gives, `nodeOutputFiles`).
 *
 * Each name once, in plug or wire order. Empty when nothing is loaded or nothing has run: the list says so,
 * nothing is made up. Pure: the stores' values come in.
 */
import {
  type BlockInstance,
  filePlugs,
  INPUT_NODE_ID,
  innerWorkflow,
  OUTPUT_NODE_ID,
  type PortKind,
  readPlugs,
  reportId,
  type RunReport,
  type Workflow,
  workflowAtPath,
} from '@lv-studio/workflow';
import { ablageFileIn } from './ablage.js';
import { mimeOf, nodeOutputFiles, type ResultContext, type ResultFile, resultFilesOf } from './result-files.js';
import type { BlockFile } from './runners.js';

/** Whether a block is IN or OUT: the two Bausteine whose click lists their files. */
export function isBoundary(block: Pick<BlockInstance, 'definition'> | undefined): boolean {
  return block?.definition === INPUT_NODE_ID || block?.definition === OUTPUT_NODE_ID;
}

/** What `boundaryFilesOf` reads. */
export interface BoundaryFilesInput {
  /** The open Spur's live graph. */
  root: Workflow;
  /** The level IN or OUT stands on (the Workflow node's path). */
  path: readonly string[];
  /** IN's or OUT's plain id on that level. */
  id: string;
  /** The files the INs hold (`useStore.blockFiles`). */
  blockFiles: Readonly<Record<string, readonly BlockFile[]>>;
  /** The last run (`useStore.runReport`); without one OUT lists nothing. */
  report: RunReport | null;
  ctx: ResultContext;
}

/** A file of the Ablage as a file the preview reads: its own name, its kind from its extension. */
function heldAsFile(file: BlockFile, block: string, port: PortKind): ResultFile {
  const ext = /\.([A-Za-z0-9]{1,8})$/.exec(file.name)?.[1]?.toLowerCase() ?? 'dat';
  const bytes = typeof file.inhalt === 'string' ? new TextEncoder().encode(file.inhalt) : file.inhalt;
  return { block, port, name: file.name, kind: ext, mime: mimeOf(ext), bytes };
}

/** What block `from` on the level `path` gives on `port`: a Workflow node's files, else the block's result files. */
function givenBy(input: BoundaryFilesInput, path: readonly string[], from: string, port: PortKind): ResultFile[] {
  const level = workflowAtPath(input.root, path);
  const block = level.blocks.find((b) => b.id === from);
  if (!block) return [];
  const rid = reportId(path, from);
  const files = innerWorkflow(block) ? nodeOutputFiles(input.report, input.root, rid, input.ctx) : resultFilesOf(input.report, rid, input.ctx, block);
  return files.filter((f) => f.port === port);
}

/** The files of IN or OUT `id` on the level `path`, by name, each once; empty for any other block. */
export function boundaryFilesOf(input: BoundaryFilesInput): ResultFile[] {
  const { root, path, id, blockFiles } = input;
  const level = workflowAtPath(root, path);
  const block = level.blocks.find((b) => b.id === id);
  if (!block || !isBoundary(block)) return [];
  const out: ResultFile[] = [];
  const add = (files: readonly ResultFile[]) => {
    for (const f of files) if (!out.some((x) => x.name === f.name)) out.push(f);
  };
  const rid = reportId(path, id);
  if (block.definition === INPUT_NODE_ID) {
    const held = filePlugs(block.config);
    for (const p of held) {
      const file = (blockFiles[id] ?? []).find((f) => f.name === p.file) ?? ablageFileIn(root, blockFiles, p.file);
      if (file) add([heldAsFile(file, rid, p.kind)]);
    }
    // A plug without a file takes a cable from outside on the Workflow node: what arrives there.
    const node = path.at(-1);
    if (node === undefined) return out;
    const above = path.slice(0, -1);
    const cabled = readPlugs(block.config).filter((p) => p.kind && !p.source).map((p) => p.kind as PortKind);
    for (const c of workflowAtPath(root, above).connections) {
      if (c.to !== node || !cabled.includes(c.toPort)) continue;
      add(givenBy(input, above, c.from, c.fromPort));
    }
    return out;
  }
  for (const c of level.connections) {
    if (c.to !== id) continue;
    add(givenBy(input, path, c.from, c.fromPort));
  }
  return out;
}
