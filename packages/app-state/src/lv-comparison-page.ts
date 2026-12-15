/**
 * What the page of „LV-Vergleich“ reads (NE8.4): the LVs the block can compare, under the keys its config
 * names them by (`links`, `rechts`: a file's name, or `lv` for the project's own LV), and the comparison of
 * the last run. Pure; the runner (`blocks/lv-vergleich.ts`) takes the same keys.
 */
import type { LvComparison } from '@lv-studio/lv-vergleich';
import {
  blockAt,
  INPUT_NODE_ID,
  readPlugs,
  type RunReport,
  valuesOf,
  type Workflow,
  workflowAtPath,
} from '@lv-studio/workflow';
import { arrivedAt } from './arrived.js';
import type { LvComparisonPayload } from './module-results.js';
import type { BlockFile } from './runners.js';
import { tagged } from './areas/typen.js';

export interface ComparisonSources {
  workflow: Workflow;
  blockFiles: Readonly<Record<string, readonly BlockFile[]>>;
  runReport: RunReport | null;
}

/** An LV the block can compare: its key in the config and where it comes from. */
export interface ComparisonCandidate {
  key: string;
  /** `eigen`: the project's own LV on the wire (key `lv`); `datei`: a file's LV, at IN or held by the block. */
  from: 'eigen' | 'datei';
}

/** The LVs the block at `rid` can compare, each once, in the order the runner takes them. */
export function lvComparisonCandidatesOf(s: ComparisonSources, rid: string): ComparisonCandidate[] {
  const block = blockAt(s.workflow, rid);
  if (!block) return [];
  const out: ComparisonCandidate[] = [];
  const add = (c: ComparisonCandidate) => {
    if (!out.some((x) => x.key === c.key)) out.push(c);
  };
  const arrived = valuesOf<{ datei?: unknown; positions?: unknown }>(
    arrivedAt(s.workflow, s.runReport?.outputs, rid),
    'lv',
  );
  if (arrived.some((v) => typeof v.datei !== 'string')) add({ key: 'lv', from: 'eigen' });
  for (const v of arrived) if (typeof v.datei === 'string') add({ key: v.datei, from: 'datei' });
  // Before a run: the GAEB files IN hands into the lv port.
  const level = workflowAtPath(s.workflow, rid.split('/').slice(0, -1));
  for (const c of level.connections) {
    if (c.to !== block.id || c.toPort !== 'lv') continue;
    const from = level.blocks.find((b) => b.id === c.from);
    if (from?.definition !== INPUT_NODE_ID) continue;
    const plugs = readPlugs(from.config);
    const held =
      c.plug === undefined ? plugs.filter((p) => p.kind === 'lv' && p.source) : [plugs[c.plug]];
    for (const p of held) if (p?.source?.file) add({ key: p.source.file, from: 'datei' });
  }
  for (const f of s.blockFiles[block.id] ?? []) add({ key: f.name, from: 'datei' });
  return out;
}

/** The comparison of the block's last run, or null when it did not compare. */
export function lvComparisonOf(report: RunReport | null, rid: string): LvComparison | null {
  return (
    tagged<LvComparisonPayload>(valuesOf(report?.outputs.get(rid), 'findings'), 'lv-vergleich')[0]
      ?.vergleich ?? null
  );
}
