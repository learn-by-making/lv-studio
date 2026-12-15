import { allBlocks, INPUT_NODE_ID, type PlugRole, PLUG_ROLE_NAME, PLUG_ROLE_NONE, PLUG_ROLE_WHERE, plugRoleOf, plugsOfWire, readPlugs, type Workflow, workflowAtPath } from '@lv-studio/workflow';
import { ablageFileIn } from './ablage.js';
import type { BlockFile, ReadLv } from './runners.js';

/**
 * The LVs on an `lv` wire sorted by the Rolle of the plug of IN they came from (NE14): the tendered LV
 * (Ausschreibung), the offers (Angebot), and what cannot be used here. Nothing is guessed: a GAEB file
 * without a Rolle is an LV without a Rolle, named with where to set one. An LV a block of this project made
 * (no file behind it) is the project's own LV, the one that goes out to tender; it needs no Rolle.
 */

type LvValue = Partial<ReadLv> & { titles: ReadLv['titles']; positions: ReadLv['positions'] };

export interface LvsByRole {
  /** Rolle Ausschreibung, and the LVs this project's blocks made (no file behind them). */
  tendered: LvValue[];
  /** Rolle Angebot, each with its file (a GAEB file read at IN). */
  offers: (LvValue & { datei: string; file: BlockFile })[];
  /** Files without a Rolle: named, never read as an offer or as the tendered LV. */
  withoutRole: string[];
  /** Files whose Rolle this block does not take (an older wire): the file and its Rolle. */
  otherRole: { name: string; role: PlugRole }[];
}

const isLv = (v: unknown): v is LvValue =>
  typeof v === 'object' && v !== null && Array.isArray((v as LvValue).positions) && Array.isArray((v as LvValue).titles);

/** The LVs of `values` by their Rolle. */
export function lvsByRole(values: readonly unknown[]): LvsByRole {
  const out: LvsByRole = { tendered: [], offers: [], withoutRole: [], otherRole: [] };
  for (const v of values) {
    if (!isLv(v)) continue;
    const role = plugRoleOf(v);
    const name = typeof v.datei === 'string' ? v.datei : null;
    if (role === 'ausschreibung') out.tendered.push(v);
    else if (role === 'angebot' && name && v.file) out.offers.push({ ...v, datei: name, file: v.file });
    else if (role === null && name === null) out.tendered.push(v);
    else if (role === null && name) out.withoutRole.push(name);
    else if (role && name) out.otherRole.push({ name, role });
  }
  return out;
}

/**
 * The files of the Ablage that plugs of IN with the Rolle `role` hand into the block `instanceId` on its
 * level (NE14: the offers of a Preisspiegel, for „In Preisdatenbank übernehmen“), in plug order, each once.
 */
export function roleFilesInto(
  root: Workflow,
  blockFiles: Readonly<Record<string, readonly BlockFile[]>>,
  instanceId: string,
  role: PlugRole,
): BlockFile[] {
  const found = allBlocks(root).find((f) => f.block.id === instanceId);
  if (!found) return [];
  const level = workflowAtPath(root, found.path);
  const out: BlockFile[] = [];
  for (const c of level.connections) {
    if (c.to !== instanceId) continue;
    const input = level.blocks.find((b) => b.id === c.from && b.definition === INPUT_NODE_ID);
    if (!input) continue;
    const plugs = readPlugs(input.config);
    for (const i of plugsOfWire(level, c)) {
      const p = plugs[i];
      if (p?.role !== role || !p.source || out.some((f) => f.name === p.source?.file)) continue;
      const file = ablageFileIn(root, blockFiles, p.source.file);
      if (file) out.push(file);
    }
  }
  return out;
}

/** What `lvsByRole` could not use, in German, one sentence each. */
export function unusedLvs(sorted: Pick<LvsByRole, 'withoutRole' | 'otherRole'>): string[] {
  return [
    ...sorted.withoutRole.map((name) => `„${name}“ kam mit der Verwendung ${PLUG_ROLE_NONE} an und wird nicht gelesen. ${PLUG_ROLE_WHERE}`),
    ...sorted.otherRole.map((x) => `„${x.name}“ hat die Verwendung ${PLUG_ROLE_NAME[x.role]} und wird hier nicht gelesen.`),
  ];
}
