import { BLOCKS, type BlockDefinition, type PortKind } from './catalogue.js';
import { type BlockRole, classificationOf, FAMILY_PORTS, FAMILIES, type Family, type FamilyInfo } from './families.js';
import { isAiBlock, AI_PROFILES } from './ai-blocks.js';
import { outputKinds, inputKinds, familyFormat, type PortFormat, portFamily } from './ports.js';
import { blockOffered } from './retired.js';
import { inPreparation } from './beta.js';

/**
 * The colour of a family in the overview: the colour of the data it outputs (`familyFormat`), except
 * BEF. Seven families output lists and share the green; Befunde are what a check reports, read
 * apart from the data they speak about, so they get a colour of their own (`befund`, plan
 * 05.11.2026 P4 — assumed). Always shown with the three letters, never alone.
 */
export type FamilyColour = PortFormat | 'befund';

export function familyColour(f: Family): FamilyColour {
  return f === 'BEF' ? 'befund' : familyFormat(f);
}

/**
 * The Baukasten-Übersicht: the whole kit at one glance, family by family (like
 * TouchDesigner's OP-Create dialog). Pure: which blocks there are, their family and kind, what
 * they take and give, and one status each. The screen (`apps/gemeinsam`) only draws this.
 *
 * Nothing is left out: a planned block is in its family with `geplant` — never hidden („Do not hide planned blocks"). Only entries that
 * stay for saved workflows (`ersetztDurch`) and retired ones (`blockOffered`) are not
 * part of the kit's shape and are left out.
 */

/** One status per tile; the screen writes it as a word, never as colour alone. */
export type OverviewStatus = 'verfuegbar' | 'geplant' | 'imWorkflow';

export interface OverviewBlock {
  id: string;
  name: string;
  description: string;
  family: Family;
  /** The tile's colour: its family's (`familyColour`). */
  colour: FamilyColour;
  role: BlockRole;
  status: OverviewStatus;
  /** An own block of the office (0043), placed in the family of what it outputs. */
  own: boolean;
  /** An AI block whose chat can be tried (0038): placed like a block, it never runs in the chain. */
  preview: boolean;
  /** „In Vorbereitung“ (`inPreparation`): italic and grey, not placed. An AI preview is not. */
  preparing: boolean;
  inputs: PortKind[];
  outputs: PortKind[];
}

export interface OverviewFamily {
  info: FamilyInfo;
  /** The display colour of the family (`familyColour`). */
  colour: FamilyColour;
  /** What the family hands on (`FAMILY_PORTS`). */
  outputs: readonly PortKind[];
  blocks: OverviewBlock[];
}

export interface OverviewOptions {
  /** Block definitions already in the workflow (any level). */
  inWorkflow?: readonly string[];
  /** The office's own blocks (`extraBlocks()`). */
  ownBlocks?: readonly BlockDefinition[];
  /** Free text over name, description, contents and family code; empty shows everything. */
  search?: string;
  /** Only families that have a block (after the search). Default `false`: every family is a row. */
  onlyFilled?: boolean;
}

/** The kind of an own block, from its ports (it has no entry in `CLASSIFICATION`). */
function ownRole(b: BlockDefinition): BlockRole {
  const inbound = inputKinds(b);
  const outbound = outputKinds(b);
  if (outbound.length === 0) return 'ausgabe';
  if (inbound.length === 0) return 'erzeuger';
  return outbound.some((k) => inbound.includes(k)) ? 'filter' : 'umwandler';
}

function matches(b: BlockDefinition, family: Family, needle: string): boolean {
  if (needle === '') return true;
  return [b.name, b.description, family, ...(b.contains ?? [])].some((s) => s.toLowerCase().includes(needle));
}

/**
 * Every family in `FAMILIES` order with its blocks in catalogue order (own blocks last). WFL shows
 * only the `ausgang` (settable on every level since 0058); the Workflow node itself is made by
 * collapsing, not picked, and `eingang` only lives inside one.
 */
export function kitOverview(o: OverviewOptions): OverviewFamily[] {
  const inWorkflow = new Set(o.inWorkflow ?? []);
  const needle = (o.search ?? '').trim().toLowerCase();
  const entries: OverviewBlock[] = [];
  const status = (b: BlockDefinition, preview: boolean): OverviewStatus => {
    if (!b.available && !preview) return 'geplant';
    return inWorkflow.has(b.id) ? 'imWorkflow' : 'verfuegbar';
  };
  for (const b of BLOCKS) {
    // A retired block is not offered; a project that has it keeps it in its graph.
    if (b.replacedBy || !blockOffered(b)) continue;
    const e = classificationOf(b.id);
    if (!e || !matches(b, e.family, needle)) continue;
    const preview = isAiBlock(b.id) && AI_PROFILES[b.id].stage === 'vorschau';
    entries.push({
      id: b.id,
      name: b.name,
      description: b.description,
      family: e.family,
      colour: familyColour(e.family),
      role: e.role,
      status: status(b, preview),
      own: false,
      preview: preview,
      preparing: !preview && inPreparation(b),
      inputs: inputKinds(b),
      outputs: outputKinds(b),
    });
  }
  for (const b of o.ownBlocks ?? []) {
    if (BLOCKS.some((x) => x.id === b.id) || !blockOffered(b)) continue;
    const outbound = outputKinds(b);
    const family = outbound[0] ? portFamily(outbound[0]) : 'BEF';
    if (!matches(b, family, needle)) continue;
    entries.push({
      id: b.id,
      name: b.name,
      description: b.description,
      family: family,
      colour: familyColour(family),
      role: ownRole(b),
      status: status(b, false),
      own: true,
      preview: false,
      preparing: inPreparation(b),
      inputs: inputKinds(b),
      outputs: outbound,
    });
  }
  return FAMILIES.map((info) => ({
    info,
    colour: familyColour(info.code),
    outputs: FAMILY_PORTS[info.code],
    blocks: entries.filter((x) => x.family === info.code),
  })).filter((f) => !o.onlyFilled || f.blocks.length > 0);
}

/** How many tiles of each status, for the line above the overview. */
export function countOverview(families: readonly OverviewFamily[]): Record<OverviewStatus, number> & { alle: number } {
  const n = { alle: 0, verfuegbar: 0, geplant: 0, imWorkflow: 0 };
  for (const f of families)
    for (const b of f.blocks) {
      n.alle++;
      n[b.status]++;
    }
  return n;
}

/** Reading files in first, writing files out next, then the rest; within each by name. */
const ROLE_RANK: Partial<Record<BlockRole, number>> = { erzeuger: 0, ausgabe: 1 };

/**
 * The order of the dense grid (like TouchDesigner's OP-Create dialog): the blocks that read a file
 * in and those that write one out stand first in their family, the rest follows; each group in
 * alphabetical order (German collation).
 */
export function sortOverview<T extends Pick<OverviewBlock, 'name' | 'role'>>(blocks: readonly T[]): T[] {
  const rank = (b: T) => ROLE_RANK[b.role] ?? 2;
  return [...blocks].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name, 'de'));
}

/** Characters of a short line under the grid. */
const SHORT_LIMIT = 110;

/** Abbreviations after which a full stop does not end a sentence. */
const ABBREVIATIONS = new Set(['z', 'b', 'd', 'h', 'u', 'a', 'o', 'v', 's', 'bzw', 'ca', 'nr', 'inkl', 'ggf', 'evtl', 'vgl', 'bspw', 'etc', 'usw', 'max', 'min', 'abs', 'pos', 'lt', 'gem', 'std', 'zzgl', 'ggü']);

/**
 * The first sentence of a description, for the one line under the grid. The full text stays
 * where the block is opened. A full stop after an abbreviation („z. B.", „Nr.") or a number does
 * not end the sentence. A sentence longer than `KURZ` ends at its first dash or semicolon.
 */
export function firstSentence(text: string): string {
  const sentence = firstSentenceRaw(text.trim());
  if (sentence.length <= SHORT_LIMIT) return sentence;
  const cutAt = [sentence.indexOf(' — '), sentence.indexOf('; ')].filter((i) => i > 20).sort((a, b) => a - b)[0];
  return cutAt === undefined ? sentence : sentence.slice(0, cutAt);
}

function firstSentenceRaw(t: string): string {
  const re = /[.!?](?=\s+["„(]?[A-ZÄÖÜ])/g;
  for (let m = re.exec(t); m; m = re.exec(t)) {
    const word = /([\p{L}\d]+)$/u.exec(t.slice(0, m.index))?.[1] ?? '';
    if (m[0] === '.' && (ABBREVIATIONS.has(word.toLowerCase()) || /^\d+$/.test(word))) continue;
    return t.slice(0, m.index + 1);
  }
  return t;
}
