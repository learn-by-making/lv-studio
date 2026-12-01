import { type BlockDefinition, blockById } from './catalogue.js';
import { classificationOf, isSource, isWorkBlock } from './families.js';
import { INPUT_NODE_ID, OUTPUT_NODE_ID, WORKFLOW_NODE_ID } from './nodes.js';

/**
 * The station group of a block: which of four kinds of stop a block is in the
 * row of stations and in the Fahrplan.
 *
 * - `eingang`: a file or outside data comes in.
 * - `uebersetzt`: computed; nobody edits it by hand.
 * - `arbeit`: a person works here.
 * - `ausgabe`: a file goes out.
 *
 * The row of stations groups by it, in the fixed order of `STATION_GROUPS`; the Fahrplan draws the
 * shape of a stop from it. Eingang, Ausgang and Workflow nodes are not stations and have no group.
 *
 * The group is derived from what the catalogue already says (`families.ts`), in this order:
 * an Arbeitsbaustein (`WORK_BLOCKS`) is `arbeit`; a block of role `ausgabe` is `ausgabe`; a
 * source (`isSource`) is `eingang`; everything else is `uebersetzt`. Where that rule gives the wrong
 * answer, `STATION_GROUP_OVERRIDES` says otherwise, each entry with its reason. Which groups are only
 * proposals still to be decided by the maintainer is listed in `STATION_GROUP_OPEN`.
 *
 * Pure, derived on reading: nothing of it is stored.
 */

export type StationGroup = 'eingang' | 'uebersetzt' | 'arbeit' | 'ausgabe';

/** The four groups in their fixed order: what comes in, what is computed, where one works, what goes out. */
export const STATION_GROUPS: readonly StationGroup[] = ['eingang', 'uebersetzt', 'arbeit', 'ausgabe'];

/** The German label of each group, as the row of stations and the Fahrplan show it. */
export const STATION_GROUP_LABEL: Readonly<Record<StationGroup, string>> = {
  eingang: 'Eingang',
  uebersetzt: 'übersetzt',
  arbeit: 'Arbeit',
  ausgabe: 'Ausgabe',
};

/** An override of the rule: the group (or `null`: not a station) and why the rule is wrong here. */
export interface StationGroupOverride {
  group: StationGroup | null;
  reason: string;
}

/**
 * Where the rule gives the wrong group. Every entry changes the rule's answer (a test keeps it so),
 * and every id is a block of the catalogue. Entries also listed in `STATION_GROUP_OPEN` are
 * proposals, not decisions; the others are decided (the maintainer, 17 Nov 2026).
 */
export const STATION_GROUP_OVERRIDES: Readonly<Record<string, StationGroupOverride>> = {
  // Sources by `isSource` (role erzeuger, family POS), but nothing is loaded.
  baustelleneinrichtung: {
    group: 'uebersetzt',
    reason: 'No file comes in: the positions are generated from the block settings and the schedule.',
  },
  stundenlohn: {
    group: 'uebersetzt',
    reason: 'No file comes in: the positions are generated from the block settings, hours start empty.',
  },
  // Read a file, but `isSource` does not count them.
  'termine-lesen': {
    group: 'eingang',
    reason: 'Reads a schedule file; isSource leaves out TRM only because the Vergabeterminplan is computed.',
  },
  'preise-lesen': {
    group: 'eingang',
    reason: 'Reads a price file (X84 or own price database); the LV on its wire only names the positions.',
  },
  'eigene-regeln': {
    group: 'eingang',
    reason: 'Brings the rule values of the own settings, or a rule file, into the project.',
  },
  // Viewers (role ansicht): they read a file and hand nothing on.
  'plan-ansicht-pdf': {
    group: 'eingang',
    reason: 'A viewer that reads a PDF plan and hands nothing on; the rule would call it computed.',
  },
  'ifc-ansicht': {
    group: 'eingang',
    reason: 'A viewer that reads the IFC model and hands nothing on; the rule would call it computed.',
  },
  // A file goes out.
  aufmassvorlage: {
    group: 'ausgabe',
    reason: 'Writes a template file for someone to fill in and send back; it has no ports.',
  },
  // A person works here, though the block is not an Arbeitsbaustein.
  'mengen-aus-pdf': {
    group: 'arbeit',
    reason: 'A person calibrates and measures in the plan; without that there is no quantity.',
  },
  bauteilvorgaben: {
    group: 'arbeit',
    reason: 'A catalogue the planner maintains by hand; it has no ports.',
  },
  vorbemerkungen: {
    group: 'arbeit',
    reason: 'The planner writes and assigns the text blocks; only a few blocks are generated.',
  },
  projektbeschreibung: {
    group: 'arbeit',
    reason: 'The planner enters the project data by hand.',
  },
  einarbeiten: {
    group: 'arbeit',
    reason: 'The planner works through the notes and marks them done; the rule would call it computed.',
  },
  schaetzpreise: {
    group: 'arbeit',
    reason: 'A proposed price reaches the LV only when the planner confirms it; taking prices into the LV is work.',
  },
  // Not a link of the chain (0038): no ports, never runs, it switches the chat on.
  'ki-winzig': { group: null, reason: 'An AI block is not a link of the chain (0038), so not a station.' },
  'ki-lokal': { group: null, reason: 'An AI block is not a link of the chain (0038), so not a station.' },
  'claude-mcp': { group: null, reason: 'An AI block is not a link of the chain (0038), so not a station.' },
  langdock: { group: null, reason: 'An AI block is not a link of the chain (0038), so not a station.' },
};

/**
 * The blocks whose group is a proposal the maintainer still has to decide, with the question to
 * answer. The proposal is what `stationGroupOf` returns today (from the rule or from an override).
 *
 * Empty since 17 Nov 2026: the maintainer decided the thirteen that were open. Her rule: a block
 * where a person works by hand is `arbeit`, not only the Arbeitsbausteine of 577; a block that only
 * brings data in is `eingang`, and working on that data belongs in a separate, optional block behind
 * it. `vorbemerkungen` is `arbeit` for now and comes up again when that block is reworked.
 */
export const STATION_GROUP_OPEN: Readonly<Record<string, string>> = {};

/** What `stationGroupOf` reads of a definition: its id, ports and successor. */
export type StationGroupSubject = Pick<BlockDefinition, 'id' | 'inputs' | 'outputs'> &
  Partial<Pick<BlockDefinition, 'files' | 'replacedBy'>>;

const NOT_STATIONS: ReadonlySet<string> = new Set([WORKFLOW_NODE_ID, INPUT_NODE_ID, OUTPUT_NODE_ID]);

/**
 * The group the rule gives a catalogue block, without the override table; `null` for an id the
 * catalogue does not classify. Exported for the test that keeps every override meaningful.
 */
export function stationGroupByRule(def: StationGroupSubject): StationGroup | null {
  const c = classificationOf(def.id);
  if (!c) return null;
  if (isWorkBlock(def.id)) return 'arbeit';
  if (c.role === 'ausgabe') return 'ausgabe';
  if (isSource({ id: def.id, files: def.files ? { inputs: def.files.inputs ?? [] } : undefined })) return 'eingang';
  return 'uebersetzt';
}

/** An own or unknown block, from its ports: nothing in → Eingang; nothing out on a wire → Ausgabe. */
function groupFromPorts(def: StationGroupSubject): StationGroup {
  if ((def.inputs?.length ?? 0) === 0) return 'eingang';
  if ((def.outputs?.length ?? 0) === 0) return 'ausgabe';
  return 'uebersetzt';
}

function groupOf(def: StationGroupSubject, depth: number): StationGroup | null {
  if (NOT_STATIONS.has(def.id)) return null;
  const override = STATION_GROUP_OVERRIDES[def.id];
  if (override) return override.group;
  // A placeholder kept for saved workflows (0040) stands where its successor would.
  if (def.replacedBy && depth < 4) {
    const successor = blockById(def.replacedBy);
    if (successor) return groupOf(successor, depth + 1);
  }
  return stationGroupByRule(def) ?? groupFromPorts(def);
}

/**
 * The station group of a block, by its definition or its type id (`BlockInstance.definition`).
 *
 * `null` for Eingang, Ausgang and the Workflow node (with or without a kind): they are not stations.
 * A catalogue block gets the rule or its override. An own block (`eigen:<id>@<version>`) or another
 * unknown type is judged by its ports when a definition is at hand (given, or found by `blockById`),
 * else `null`. Never throws.
 */
export function stationGroupOf(definitionOrType: StationGroupSubject | string | null | undefined): StationGroup | null {
  try {
    if (definitionOrType === null || definitionOrType === undefined) return null;
    if (typeof definitionOrType === 'string') {
      if (NOT_STATIONS.has(definitionOrType)) return null;
      const found = blockById(definitionOrType);
      return found ? groupOf(found, 0) : null;
    }
    if (typeof definitionOrType.id !== 'string') return null;
    // A catalogue id is judged by the catalogue's entry, whatever ports the caller's copy has.
    const known = classificationOf(definitionOrType.id) ? (blockById(definitionOrType.id) ?? definitionOrType) : definitionOrType;
    return groupOf(known, 0);
  } catch {
    return null;
  }
}
