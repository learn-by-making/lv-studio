import { reportId } from './nesting.js';
import { INPUT_NODE_ID, OUTPUT_NODE_ID } from './nodes.js';
import { plugKinds, readPlugs } from './plug.js';
import { type BlockInstance, innerWorkflow, type Workflow } from './workflow.js';

/**
 * Has a block changed since the run?
 *
 * A run keeps one short fingerprint per block; a block whose fingerprint differs now is out of
 * date (↻ aktualisieren), and so is everything behind it. Pure and cheap, because the graph asks
 * on every draw and the Fahrplan asks for every Spur of the project.
 */

/**
 * A file a block holds, as far as the fingerprint needs it. `stamp`, when given, stands
 * for the content (a checksum, say) and replaces the length: same name and size with another stamp
 * is a change, the same stamp with another size is none.
 */
export type FingerprintFile = { name: string; inhalt: string | Uint8Array; stamp?: string };

/**
 * One file as the fingerprint sees it. Without a stamp exactly the string from before stamps
 * existed (`name:length`), so a fingerprint stored then stays valid; a stamp is marked with `#`,
 * which a length never contains.
 */
function fileSeen(d: FingerprintFile): string {
  if (d.stamp !== undefined) return `${d.name}:#${d.stamp}`;
  return `${d.name}:${typeof d.inhalt === 'string' ? d.inhalt.length : d.inhalt.byteLength}`;
}

/** A short, stable hash (FNV-1a, 32 bit): enough to see that something changed, not a checksum. */
export function fnv(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** Fields of a block that are no setting: the fingerprint leaves them out, on every level. */
export const NOT_FINGERPRINTED: ReadonlySet<string> = new Set(['resultFormats', 'frozen', 'frozenOutput', 'checkpoint', 'priceConfirmations', 'estimateFills', 'estimateProposals', 'lockedSettings']);

/**
 * An Eingang's or Ausgang's settings as the fingerprint sees them: the kinds of its plugs, as `kinds`
 * held them before `lvstudio/5`. A plug's name or a free plug changes no run, and a file read
 * from `lvprojekt/4` keeps its confirmed Prüfpunkte.
 */
function asSeen(block: Pick<BlockInstance, 'definition' | 'config'>): Record<string, unknown> {
  const c = block.config;
  if ((block.definition !== INPUT_NODE_ID && block.definition !== OUTPUT_NODE_ID) || typeof c !== 'object' || c === null || !Array.isArray(c.plugs)) return c;
  const { plugs: _, ...rest } = c;
  return { ...rest, kinds: plugKinds(readPlugs(c)) };
}

function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'undefined';
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`;
  const raw = value as Record<string, unknown>;
  // A block on an inner level (a Workflow node's config holds them): its Eingang and Ausgang by kinds.
  const o = typeof raw.definition === 'string' && typeof raw.config === 'object' && raw.config !== null ? { ...raw, config: asSeen(raw as unknown as BlockInstance) } : raw;
  // A block's result formats (inside a Workflow node's config too) change the download, not the run;
  // freezing and a Prüfpunkt change neither, at any depth.
  return `{${Object.keys(o)
    .filter((k) => !NOT_FINGERPRINTED.has(k))
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stable(o[k])}`)
    .join(',')}}`;
}

/**
 * What a block looks like for „has it changed since the run": its kind, its settings, the wires
 * into it and the names and sizes (or stamps) of the files it holds. Contents are not hashed — an
 * IFC would cost a frame on every draw; a caller that knows a checksum passes it as the stamp.
 */
export function blockFingerprint(workflow: Workflow, id: string, files?: readonly FingerprintFile[]): string {
  const block = workflow.blocks.find((b) => b.id === id);
  if (!block) return '';
  const wireList = workflow.connections
    .filter((c) => c.to === id)
    .map((c) => `${c.from}.${c.fromPort}>${c.toPort}`)
    .sort();
  const file = (files ?? []).map(fileSeen);
  return fnv(stable({ d: block.definition, c: asSeen(block), k: wireList, f: file }));
}

/** Every block on every level, by report id (`reportId`): kept with a run to compare against. */
export function blockFingerprints(
  workflow: Workflow,
  files?: (id: string) => readonly FingerprintFile[],
  path: readonly string[] = [],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const b of workflow.blocks) {
    out[reportId(path, b.id)] = blockFingerprint(workflow, b.id, files?.(b.id));
    const inside = innerWorkflow(b);
    if (inside) Object.assign(out, blockFingerprints(inside, files, [...path, b.id]));
  }
  return out;
}
