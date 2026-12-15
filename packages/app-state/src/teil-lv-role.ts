/**
 * Which LV an LV block is, in the planner's words (NE10): the main LV (`mainLvBlock`, the one
 * authority) with the Teil-LVs joined in it, or a Teil-LV with its own manual layer and where it
 * stands in the main LV. And where a position of the main LV came from. Read from the last run (the
 * main LV's output names its Teil-LVs, `teilLvs`), never re-derived from the outline.
 */
import { type JoinedTeilLv, teilLvOfPosition } from '@lv-studio/core';
import type { Project } from '@lv-studio/lv-model';
import {
  blockAt,
  instanceLabel,
  type RunReport,
  valuesOf,
  type Workflow,
} from '@lv-studio/workflow';
import type { LvWithFills } from './price-fill.js';
import { mainLvRid } from './source-loaded.js';

type Reading = { workflow: Workflow; runReport: RunReport | null; project: Project | null };

/** The LV an LV block gave in the last run (not a price fill behind it), or null. */
function lvOut(report: RunReport | null, rid: string): LvWithFills | null {
  return (
    valuesOf<LvWithFills & { kind?: unknown }>(report?.outputs.get(rid), 'lv').find(
      (x) => x.kind === undefined,
    ) ?? null
  );
}

/** What an LV block is: the main LV with the Teil-LVs in it, or a Teil-LV. */
export type LvRole =
  | { kind: 'haupt'; name: string; teile: JoinedTeilLv[] }
  | {
      kind: 'teil';
      name: string;
      /** The main LV's report id and name; null without one. */
      main: { block: string; name: string } | null;
      /** The key of its Gliederungspunkt in the main LV, when the last run joined it there. */
      joinedAs: string | null;
    };

/** The role of the LV block at report id `block` (`mainLvBlock` answers which is the main LV). */
export function lvRoleOf(s: Reading, block: string): LvRole {
  const mainRid = mainLvRid(s.workflow);
  const nameOf = (rid: string) => {
    const found = blockAt(s.workflow, rid);
    return found ? instanceLabel(found) : rid;
  };
  if (mainRid === null || block === mainRid) {
    return {
      kind: 'haupt',
      name: nameOf(block),
      teile: mainRid ? (lvOut(s.runReport, mainRid)?.teilLvs ?? []) : [],
    };
  }
  const joined = lvOut(s.runReport, mainRid)?.teilLvs?.find((j) => j.block === block) ?? null;
  return {
    kind: 'teil',
    name: nameOf(block),
    main: { block: mainRid, name: nameOf(mainRid) },
    joinedAs: joined?.key ?? null,
  };
}

/**
 * The Teil-LV a position of the main LV came from, by its key; null for one of the main LV's own, and
 * while a Teil-LV is held in the LV fields (there the position is the Teil-LV's own).
 */
export function teilLvForPosition(s: Reading, key: string): JoinedTeilLv | null {
  if (!s.project || s.project.lvHeld) return null;
  const mainRid = mainLvRid(s.workflow);
  return mainRid ? teilLvOfPosition(lvOut(s.runReport, mainRid)?.teilLvs, key) : null;
}
