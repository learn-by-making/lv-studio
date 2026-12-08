import { BLOCKS, type BlockDefinition, type PortKind } from './catalogue.js';
import { type BlockCategory, type BlockRole, blockCategoryOf, CATEGORIES, type CategoryInfo, classificationOf, FAMILY_PORTS, type Family, isFamily } from './families.js';
import { isAiBlock, AI_PROFILES } from './ai-blocks.js';
import { outputKinds, inputKinds, familyFormat, type PortFormat, portFamily } from './ports.js';
import { blockOffered, inPreparation, isBuilt } from './block-status.js';

/**
 * The colour of a family in the overview: the colour of the data it outputs (`familyFormat`), except
 * BEF. Seven families output lists and share the green; Befunde are what a check reports, read
 * apart from the data they speak about, so they get a colour of their own (`befund`,
 * assumed). Always shown with the three letters, never alone.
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
  /** `null` for a Strukturbaustein and an AI block. */
  family: Family | null;
  /** Its place in the overview: the family, `struktur` or `ki` (`blockCategoryOf`). */
  category: BlockCategory;
  /** The tile's colour: its family's (`familyColour`); none without a family. */
  colour: FamilyColour | null;
  role: BlockRole;
  /** An Übersetzer without a wire input: it reads a file or a tool in (the arrow before its name). */
  readsIn: boolean;
  status: OverviewStatus;
  /** An own block of the office, placed in the family of what it outputs. */
  own: boolean;
  /** An AI block whose chat can be tried: placed like a block, it never runs in the chain. */
  preview: boolean;
  /** „In Vorbereitung“ (`inPreparation`): italic and grey, not placed. An AI preview is not. */
  preparing: boolean;
  inputs: PortKind[];
  outputs: PortKind[];
}

/** One row of the overview: a family, the Strukturbausteine or „KI (geplant)“ (`CATEGORIES`). */
export interface OverviewFamily {
  info: CategoryInfo;
  /** The display colour of the family (`familyColour`); none for the places without a family. */
  colour: FamilyColour | null;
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

/** The Art of an own block, from its ports (only a shipped definition names its `role`): nothing out → Ausgabe, else Übersetzer. */
function ownRole(b: BlockDefinition): BlockRole {
  return outputKinds(b).length === 0 ? 'ausgabe' : 'uebersetzer';
}

function matches(b: BlockDefinition, category: BlockCategory, needle: string): boolean {
  if (needle === '') return true;
  return [b.name, b.description, category, ...(b.contains ?? [])].some((s) => s.toLowerCase().includes(needle));
}

/**
 * Every place in `CATEGORIES` order — the ten families, the Strukturbausteine, „KI (geplant)“ — with
 * its blocks in catalogue order (own blocks last). The Strukturbausteine show `eingang` and
 * `ausgang` (settable on every level, KB1); the Workflow node itself is made by collapsing, not picked.
 */
export function kitOverview(o: OverviewOptions): OverviewFamily[] {
  const inWorkflow = new Set(o.inWorkflow ?? []);
  const needle = (o.search ?? '').trim().toLowerCase();
  const entries: OverviewBlock[] = [];
  const status = (b: BlockDefinition, preview: boolean): OverviewStatus => {
    if (!isBuilt(b) && !preview) return 'geplant';
    return inWorkflow.has(b.id) ? 'imWorkflow' : 'verfuegbar';
  };
  for (const b of BLOCKS) {
    // A retired block is not offered; a project that has it keeps it in its graph.
    if (b.replacedBy || !blockOffered(b)) continue;
    const e = classificationOf(b.id);
    const category = blockCategoryOf(b.id);
    if (!e || !category || !matches(b, category, needle)) continue;
    const preview = isAiBlock(b.id) && AI_PROFILES[b.id].stage === 'vorschau';
    entries.push({
      id: b.id,
      name: b.name,
      description: b.description,
      family: e.family,
      category,
      colour: e.family ? familyColour(e.family) : null,
      role: e.role,
      // An AI block reads nothing in: it has no ports at all.
      readsIn: e.role === 'uebersetzer' && b.inputs.length === 0 && !isAiBlock(b.id),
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
      category: family,
      colour: familyColour(family),
      role: ownRole(b),
      readsIn: inputKinds(b).length === 0 && outbound.length > 0,
      status: status(b, false),
      own: true,
      preview: false,
      preparing: inPreparation(b),
      inputs: inputKinds(b),
      outputs: outbound,
    });
  }
  return CATEGORIES.map((info) => ({
    info,
    colour: isFamily(info.code) ? familyColour(info.code) : null,
    outputs: isFamily(info.code) ? FAMILY_PORTS[info.code] : [],
    blocks: entries.filter((x) => x.category === info.code),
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

/**
 * The order of the dense grid (like TouchDesigner's OP-Create dialog): the blocks that read a file
 * in (`readsIn`) and those that write one out (Ausgabe) stand first in their family, the rest
 * follows; each group in alphabetical order (German collation).
 */
export function sortOverview<T extends Pick<OverviewBlock, 'name' | 'role' | 'readsIn'>>(blocks: readonly T[]): T[] {
  const rank = (b: T) => (b.readsIn ? 0 : b.role === 'ausgabe' ? 1 : 2);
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
