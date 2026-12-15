import { BLOCKS, type BlockDefinition, type BlockStatus, type PortKind, shippedBlock } from './catalogue.js';
import { outputKinds, inputKinds, type FilePort, PORT_NAME } from './ports.js';
import { blockOffered, inPreparation, isBuilt } from './block-status.js';
import { isAiBlock } from './ai-blocks.js';
import { INPUT_NODE_ID } from './nodes.js';

/**
 * Families of blocks by data structure, not by topic (like TouchDesigner's TOP/CHOP/SOP/DAT); the
 * words are those of `GLOSSARY.md` (Familie, Datenart, Art).
 *
 * Rules:
 * 1. A block belongs to the family of **what it gives out**, never of what it reads. Reading a file
 *    belongs to the family of the data read, writing one to the family of the data written — there
 *    is no „files" family.
 * 2. The Art of a block (`role`): **Übersetzer** (the planner decides how what goes in becomes what
 *    comes out; a check is an Übersetzer that gives out Befunde; a block without inputs that is not a
 *    Strukturbaustein is one too), **Hauptbaustein** (holds the planner's own work; today the LV),
 *    **Ausgabe** (writes files, passes nothing on), **Ansicht** (shows its data, passes nothing on)
 *    and **Strukturbaustein** (IN, OUT and the Workflow node: they order a Workflow and carry no
 *    Datenart of their own).
 * 3. Wires only between the same Datenart; between families only through an Übersetzer.
 *
 * A Strukturbaustein belongs to no family, and neither does an AI block (the group „KI (geplant)“ of
 * „Baustein einfügen“): their `family` is `null`. `blockCategoryOf()` gives every shipped block its
 * place in „Baustein einfügen“: its family, `struktur` or `ki`.
 *
 * Each shipped block names its family and Art in its own definition (`family`, `role`; the compiler
 * demands both, `ShippedBlockDefinition` in `catalogue.ts`); an own block has neither.
 *
 * Every port kind belongs to one family (`PORT_FAMILY` in `ports.ts`), and a block's outputs are
 * checked against its family (`FAMILY_PORTS`). Wires a file saved with an earlier output kind of a
 * block are moved by `readConnections()` (`MOVED_OUTPUTS` in `workflow.ts`).
 */

export type Family = 'PLN' | 'BIM' | 'LIS' | 'POS' | 'TXT' | 'LV' | 'PRS' | 'TRM' | 'HIN' | 'BEF';

export type BlockRole = 'uebersetzer' | 'hauptbaustein' | 'ausgabe' | 'ansicht' | 'struktur';

export interface FamilyInfo {
  code: Family;
  /** The written-out name, shown in the tooltip next to the three letters. */
  name: string;
  /** The Datenart its blocks give out, as a wire names it (`GLOSSARY.md`). */
  datenart: string;
  /** What the data is, one line. */
  data: string;
}

/**
 * The ten families, in the agreed order along the working flow (maintainer, 08.12.2026): from plans,
 * model and lists over positions and texts to the LV, what follows it and the checks. Everything that
 * lists families reads this order: „Baustein einfügen“ (`FAMILY_GROUPS`) and the Baukasten-Übersicht
 * (`kitOverview`).
 */
export const FAMILIES: readonly FamilyInfo[] = [
  { code: 'PLN', name: 'Pläne und Dokumente', datenart: 'Dokument', data: 'Pläne und Dokumente als PDF: Blätter, Maßstab, Messungen, Kommentare' },
  { code: 'BIM', name: 'BIM-Modell', datenart: 'Modell', data: 'Bauteile mit Geometrie, Merkmalen und GlobalId (IFC)' },
  { code: 'LIS', name: 'Listen', datenart: 'Liste', data: 'Zeilen mit benannten Spalten: Räume, Türen, Bauteile, Produkte, Kosten — aus Excel, Plan oder Modell' },
  { code: 'POS', name: 'Positionen', datenart: 'Positionen', data: 'Positionen mit Quelle und Rechenweg, noch kein LV' },
  { code: 'TXT', name: 'Texte', datenart: 'Text', data: 'Vorbemerkungen, Projektbeschreibung, Langtexte' },
  { code: 'LV', name: 'Leistungsverzeichnis', datenart: 'LV', data: 'das LV mit Titeln und Positionen' },
  { code: 'PRS', name: 'Preise', datenart: 'Preise', data: 'Preise je Position: Schätzung, Angebote, Auftrag' },
  { code: 'TRM', name: 'Termine', datenart: 'Termine', data: 'Vorgänge mit Dauer, Abhängigkeit und Datum' },
  { code: 'HIN', name: 'Hinweise', datenart: 'Hinweise', data: 'alles, was Menschen schreiben: Notizen, Offene Punkte, Kommentare, Mails, Antworten' },
  { code: 'BEF', name: 'Befunde', datenart: 'Befunde', data: 'Befunde von Prüfungen — nur gemeldet, nie geändert' },
];

/** A run of neighbouring families that „Baustein einfügen“ offers under one column. */
export interface FamilyGroup {
  /** The codes joined by „-“ (`PLN-BIM-LIS`), stable for attributes and tests. */
  key: string;
  families: readonly Family[];
}

const groupOf = (...families: Family[]): FamilyGroup => ({ key: families.join('-'), families });

/**
 * The grouping of `FAMILIES` into six runs: what comes in (PLN, BIM, LIS), the positions, the texts,
 * the LV, what follows the LV (PRS, TRM, HIN), the checks. Read in a row, the groups give `FAMILIES`
 * in its order (a test keeps it so).
 */
export const FAMILY_GROUPS: readonly FamilyGroup[] = [
  groupOf('PLN', 'BIM', 'LIS'),
  groupOf('POS'),
  groupOf('TXT'),
  groupOf('LV'),
  groupOf('PRS', 'TRM', 'HIN'),
  groupOf('BEF'),
];

/** The group a family belongs to. */
export function familyGroupOf(family: Family): FamilyGroup {
  return FAMILY_GROUPS.find((g) => g.families.includes(family)) as FamilyGroup;
}

/** The five Arten, as `GLOSSARY.md` names them. */
export const ROLE_NAME: Record<BlockRole, string> = {
  uebersetzer: 'Übersetzer',
  hauptbaustein: 'Hauptbaustein',
  ausgabe: 'Ausgabe',
  ansicht: 'Ansicht',
  struktur: 'Strukturbaustein',
};

/* ---------------------------------------------------------------- „Baustein einfügen“ */

/**
 * Where a shipped block stands in „Baustein einfügen“: its family, or one of the two places of the
 * blocks without a family: the Strukturbausteine (`struktur`) and, at the end, „KI (geplant)“ (`ki`).
 */
export type BlockCategory = Family | 'struktur' | 'ki';

export interface CategoryInfo {
  code: BlockCategory;
  name: string;
  /** What is in it, one line. */
  data: string;
}

/** The two places without a family, after the families in this order. */
export const OTHER_CATEGORIES: readonly CategoryInfo[] = [
  { code: 'struktur', name: 'Strukturbausteine', data: 'ordnen einen Workflow: IN, OUT und der Workflow als Knoten' },
  { code: 'ki', name: 'KI (geplant)', data: 'KI-Bausteine: schalten einen Chat ein, laufen nie in der Kette' },
];

/** Every place of „Baustein einfügen“ in its order: the ten families, the Strukturbausteine, „KI (geplant)“. */
export const CATEGORIES: readonly CategoryInfo[] = [...FAMILIES, ...OTHER_CATEGORIES];

/** Is this place a family (it has three letters and a colour)? */
export function isFamily(category: BlockCategory): category is Family {
  return category !== 'struktur' && category !== 'ki';
}

export function categoryInfo(category: BlockCategory): CategoryInfo {
  return CATEGORIES.find((c) => c.code === category) as CategoryInfo;
}

/** A run of places that „Baustein einfügen“ shows in one column. */
export interface CategoryGroup {
  key: string;
  categories: readonly BlockCategory[];
}

/** The columns of „Baustein einfügen“: the family groups, then the Strukturbausteine, then „KI (geplant)“ at the end. */
export const CATEGORY_GROUPS: readonly CategoryGroup[] = [
  ...FAMILY_GROUPS.map((g) => ({ key: g.key, categories: g.families })),
  { key: 'struktur', categories: ['struktur'] },
  { key: 'ki', categories: ['ki'] },
];

/** The column of „Baustein einfügen“ a place belongs to. */
export function categoryGroupOf(category: BlockCategory): CategoryGroup {
  return CATEGORY_GROUPS.find((g) => g.categories.includes(category)) as CategoryGroup;
}

/**
 * The order of the Arten inside a family (maintainer, 09.12.2026, NB3.2). A Strukturbaustein
 * stands in no family; it is last only so that every Art has a place.
 */
export const ROLE_ORDER: readonly BlockRole[] = ['uebersetzer', 'hauptbaustein', 'ausgabe', 'ansicht', 'struktur'];

/** Where a block stands by its status inside an Art: one can insert it (0), „in Vorbereitung“ (1), „geplant“ (2). */
function statusRank(def: { status: BlockStatus }): number {
  if (!isBuilt(def)) return 2;
  return inPreparation(def) ? 1 : 0;
}

const byName = new Intl.Collator('de').compare;

/**
 * The one rule for the order of the blocks inside a family (maintainer, 09.12.2026, NB3.2): by Art
 * in the order Übersetzer, Hauptbaustein, Ausgabe, Ansicht (`ROLE_ORDER`); inside an Art first the
 * blocks one can insert, then „in Vorbereitung“, then „geplant“; equal ones by name. The catalogue's
 * tuple (`CATALOGUE_BLOCKS`) is kept in this order, so every list that reads `BLOCKS` follows it; a
 * test fails when a block stands against it. The Strukturbausteine and „KI (geplant)“ are no family
 * and keep the order of the tuple.
 */
export function compareInFamily(
  a: { name: string; role: BlockRole; status: BlockStatus },
  b: { name: string; role: BlockRole; status: BlockStatus },
): number {
  return ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role) || statusRank(a) - statusRank(b) || byName(a.name, b.name);
}

/** The place of a shipped block in „Baustein einfügen“; `null` for an own or unknown block. */
export function blockCategoryOf(blockId: string): BlockCategory | null {
  const block = shippedBlock(blockId);
  if (!block) return null;
  if (block.role === 'struktur') return 'struktur';
  if (block.family === null) return isAiBlock(block.id) ? 'ki' : null;
  return block.family;
}

/**
 * Which port kinds a family may output. POS may also give `text`: the Leistungsfächer hands its
 * Nebenleistungen on as text so they cannot become a position by accident. LV may also give
 * `findings`: „Mengen zuordnen“ hands the Positionsliste on with its quantities and reports what
 * found no partner. LIS gives the one Datenart Liste (`list`, KA2).
 */
export const FAMILY_PORTS: Record<Family, readonly PortKind[]> = {
  PLN: ['pdf'],
  BIM: ['model'],
  LIS: ['list'],
  POS: ['positions', 'text'],
  TXT: ['text'],
  LV: ['lv', 'findings'],
  PRS: ['prices', 'lv'],
  TRM: ['termine'],
  HIN: ['notes'],
  BEF: ['findings'],
};

export interface Classification {
  /** `null` for a Strukturbaustein and an AI block: they belong to no family. */
  family: Family | null;
  role: BlockRole;
}

/** The Arbeitsbausteine, derived from the definitions (`workBlock`); asked with an id from stored data, any string. */
export const WORK_BLOCKS: ReadonlySet<string> = new Set(BLOCKS.filter((block) => block.workBlock).map((block) => block.id));

/** Whether a block is an Arbeitsbaustein (`workBlock` on its definition); never an own block. */
export function isWorkBlock(blockId: string): boolean {
  return WORK_BLOCKS.has(blockId);
}

/** The block's Kürzel (`code` on its definition); an own or unknown block gets the first three letters of its name. */
export function blockCode(blockId: string, name?: string): string {
  const code = shippedBlock(blockId)?.code;
  if (code) return code;
  const ascii = (name ?? blockId).replace(/ä/gi, 'a').replace(/ö/gi, 'o').replace(/ü/gi, 'u').replace(/ß/g, 's');
  return ascii.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase();
}

/**
 * The Art of a block, the one answer to „what kind of block is this“ (NB5.2, NE2.1: it replaced the
 * four station groups; the sign, the sorting „Art“ of the window „Workflow“, the Fahrplan's stops and
 * the word in „Eigenschaften“ all ask it): a shipped block names it
 * (`role`); an own or unknown block is judged by its ports, when its definition is at hand: nothing out
 * → Ausgabe, else Übersetzer. `null` for an id this build does not know and no definition given.
 */
export function roleOf(definitionOrId: Pick<BlockDefinition, 'id' | 'inputs' | 'outputs' | 'files'> | string | null | undefined): BlockRole | null {
  if (!definitionOrId) return null;
  const id = typeof definitionOrId === 'string' ? definitionOrId : definitionOrId.id;
  const shipped = shippedBlock(id);
  if (shipped) return shipped.role;
  if (typeof definitionOrId === 'string') return null;
  return outputKinds(definitionOrId).length === 0 ? 'ausgabe' : 'uebersetzer';
}

/** The family and kind of a block, from its definition; `null` for an id this build does not ship (an own block). */
export function classificationOf(blockId: string): Classification | null {
  const block = shippedBlock(blockId);
  return block ? { family: block.family, role: block.role } : null;
}

/**
 * Does the block bring data in from outside the chain — a file, a model, a list? What the planner
 * loads there is what „Quellen geladen" counts. IN (where everything enters a Workflow), and an
 * Übersetzer that reads no wire and hands something on — but not a check (BEF), not a schedule (TRM),
 * not a block that hands nothing on (an office catalogue like Eigene Regeln, the Messliste, the AI
 * blocks), and a text only when it comes from a file: the Vorbemerkungen and the Projektbeschreibung
 * are written in the project, not loaded. Read from the shipped definition; an own block is none.
 */
export function isSource(def: { id: string; files?: { inputs: readonly FilePort[] } }): boolean {
  const block = shippedBlock(def.id);
  if (!block) return false;
  if (block.role === 'struktur') return block.id === INPUT_NODE_ID;
  if (block.role !== 'uebersetzer' || block.inputs.length > 0 || outputKinds(block).length === 0) return false;
  if (block.family === null || block.family === 'BEF' || block.family === 'TRM') return false;
  return block.family !== 'TXT' || (def.files?.inputs.length ?? 0) > 0;
}

export function familyInfo(f: Family): FamilyInfo {
  return FAMILIES.find((x) => x.code === f) as FamilyInfo;
}

/* ---------------------------------------------------------------- the create dialog */

export interface Candidate {
  id: string;
  name: string;
  description: string;
  classification: Classification | null;
  /** Can be placed and wired here now. */
  fits: boolean;
  /** Why not, in German — shown greyed with this reason. */
  reason: string | null;
  /** „In Vorbereitung“ (`inPreparation`): not built or not in the Beta — shown italic and grey, never offered. */
  preparing: boolean;
}

/**
 * Every block of the catalogue for the create dialog, from a wire's end: drawn from an
 * output (`von`), only blocks taking what it gives fit; into an input (`nach`), only blocks giving
 * what it takes; with neither, every runnable block fits. A planned block is shown with its reason,
 * never hidden. A retired block is not offered and is left out (`blockOffered`).
 */
export function candidates(
  blocks: readonly {
    id: string;
    name: string;
    description: string;
    status: BlockStatus;
    inputs: PortKind[];
    outputs: PortKind[];
    files?: { inputs: FilePort[]; outputs: FilePort[] };
  }[],
  wireEnd: { from?: { name: string; outputs: readonly PortKind[] }; to?: { name: string; inputs: readonly PortKind[] } },
): Candidate[] {
  return blocks.filter(blockOffered).map((b) => {
    const inbound = inputKinds(b);
    const outbound = outputKinds(b);
    let why: string | null = null;
    if (!isBuilt(b)) why = `„${b.name}“ ist noch nicht gebaut.`;
    else if (wireEnd.from && !wireEnd.from.outputs.some((k) => inbound.includes(k)))
      why = inbound.length === 0 ? `„${b.name}“ nimmt nichts entgegen.` : `„${wireEnd.from.name}“ liefert ${names(wireEnd.from.outputs)}, „${b.name}“ erwartet ${names(inbound)}.`;
    else if (wireEnd.to && !wireEnd.to.inputs.some((k) => outbound.includes(k)))
      why = outbound.length === 0 ? `„${b.name}“ gibt nichts weiter.` : `„${b.name}“ liefert ${names(outbound)}, „${wireEnd.to.name}“ erwartet ${names(wireEnd.to.inputs)}.`;
    // „In Vorbereitung“: never choosable; a block that runs but is not in the Beta has no reason of its own.
    const preparing = inPreparation(b);
    return { id: b.id, name: b.name, description: b.description, classification: classificationOf(b.id), fits: why === null && !preparing, reason: why, preparing };
  });
}

/** „Räume, Liste" for the reasons the dialog and the editor show. */
export function names(kinds: readonly PortKind[]): string {
  return kinds.map((k) => PORT_NAME[k]).join(', ');
}
