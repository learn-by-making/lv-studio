import type { PortKind } from './catalogue.js';
import { outputKinds, inputKinds, type FilePort, PORT_NAME } from './ports.js';
import { blockOffered, type Retirement } from './retired.js';
import { inPreparation } from './beta.js';

/**
 * Families of blocks by data structure, not by topic (0058, like TouchDesigner's TOP/CHOP/SOP/DAT).
 *
 * Rules:
 * 1. A block belongs to the family of **what it outputs**. Reading a file belongs to the family of
 *    the data read, writing one to the family of the data written — there is no „files" family.
 * 2. Kinds within a family: **Erzeuger** (no input, reads a file or a tool), **Filter** (same data in
 *    and out), **Umwandler** (other data in; belongs to the target family), **Ausgabe** (writes a
 *    file, no output), **Ansicht** (a viewer of a data kind, no output), and **KI** (an assistant
 *    inside a family — KI is not a family of its own).
 * 3. Wires only between the same data kind; between families only through an Umwandler.
 *
 * Since step C2 every port kind belongs to one family (`PORT_FAMILY` in `ports.ts`), and a block's
 * outputs are checked against its family (`FAMILY_PORTS`). The four blocks that waited for their
 * family (`spaeter`) have it since 05.11.2026 (0058 Nr. 3): the Preisspiegel gives prices (PRS),
 * LV-Morph and „GAEB → LV“ give an LV, the AVA-Datenaustausch is an LV Ausgabe. Wires saved with
 * their old output are moved by `readConnections()` (`MOVED_OUTPUTS` in `workflow.ts`).
 */

export type Family = 'PLN' | 'MOD' | 'ELM' | 'REG' | 'PRD' | 'POS' | 'TXT' | 'LV' | 'PRS' | 'KOS' | 'TRM' | 'HIN' | 'BEF' | 'WFL';

export type BlockRole = 'erzeuger' | 'filter' | 'umwandler' | 'ausgabe' | 'ansicht' | 'ki' | 'behaelter';

export interface FamilyInfo {
  code: Family;
  /** The written-out name, shown in the tooltip next to the three letters. */
  name: string;
  /** What the data is, one line. */
  data: string;
}

export const FAMILIES: readonly FamilyInfo[] = [
  { code: 'PLN', name: 'Pläne', data: '2D-Pläne: Blätter, Maßstab, Messungen, Kommentare (PDF)' },
  { code: 'MOD', name: 'Modell', data: 'Bauteile mit Geometrie, Merkmalen und GlobalId (IFC)' },
  { code: 'ELM', name: 'Elementlisten', data: 'Räume, Türen, Einbauten, Bauteile als Zeilen — aus Excel, Plan oder Modell' },
  { code: 'REG', name: 'Regeln und Vorgaben', data: 'Regelwerte, Bauteilvorgaben, Messlisten' },
  { code: 'PRD', name: 'Produkte', data: 'Produkte und Leitfabrikate' },
  { code: 'POS', name: 'Positionsvorschläge', data: 'Positionen mit Quelle und Rechenweg, noch kein LV' },
  { code: 'TXT', name: 'Texte', data: 'Vorbemerkungen, Projektbeschreibung, Langtexte' },
  { code: 'LV', name: 'Leistungsverzeichnis', data: 'das LV mit Titeln und Positionen' },
  { code: 'PRS', name: 'Preise', data: 'Preise je Position: Schätzung, Angebote, Auftrag' },
  { code: 'KOS', name: 'Kosten', data: 'Kosten je Kostengruppe, Budget' },
  { code: 'TRM', name: 'Termine', data: 'Vorgänge mit Dauer, Abhängigkeit und Datum' },
  { code: 'HIN', name: 'Hinweise', data: 'alles, was Menschen schreiben: Notizen, Offene Punkte, Kommentare, Mails, Antworten' },
  { code: 'BEF', name: 'Befunde', data: 'Befunde von Prüfungen — nur gemeldet, nie geändert' },
  { code: 'WFL', name: 'Workflow', data: 'ein Workflow als Knoten (hineinsteigen, zusammenklappen)' },
];

export const ROLE_NAME: Record<BlockRole, string> = {
  erzeuger: 'Erzeuger',
  filter: 'Filter',
  umwandler: 'Umwandler',
  ausgabe: 'Ausgabe',
  ansicht: 'Ansicht',
  ki: 'KI',
  behaelter: 'Behälter',
};

/**
 * Which port kinds a family may output. POS may also give `text`: the Leistungsfächer hands its
 * Nebenleistungen on as text so they cannot become a position by accident; and `lv` and
 * `findings`: „Mengen zuordnen“ hands the Positionsliste on with its quantities and reports what
 * found no partner.
 */
export const FAMILY_PORTS: Record<Family, readonly PortKind[]> = {
  PLN: ['register', 'pdf'],
  MOD: ['model'],
  ELM: ['rooms', 'list'],
  REG: [],
  PRD: ['products'],
  POS: ['positions', 'text', 'lv', 'findings'],
  TXT: ['text'],
  LV: ['lv', 'gaeb'],
  PRS: ['prices', 'lv'],
  KOS: ['costs'],
  TRM: ['termine'],
  HIN: ['notes'],
  BEF: ['findings'],
  WFL: ['rooms', 'list', 'positions', 'lv', 'text', 'findings', 'prices', 'costs', 'notes', 'products', 'register', 'model', 'pdf', 'gaeb', 'termine'],
};

export interface Classification {
  family: Family;
  role: BlockRole;
}

const e = (family: Family, role: BlockRole): Classification => ({ family: family, role: role });

/** Every block of the catalogue, by id. A test fails when one is missing or breaks the rules. */
export const CLASSIFICATION: Readonly<Record<string, Classification>> = {
  // Elementlisten
  raumliste: e('ELM', 'erzeuger'),
  tuerliste: e('ELM', 'erzeuger'),
  einbauten: e('ELM', 'erzeuger'),
  bim: e('ELM', 'erzeuger'),
  'informationsauswertung': e('ELM', 'erzeuger'),
  'ifc-tabelle': e('ELM', 'erzeuger'),
  'excel-tabelle': e('ELM', 'erzeuger'),
  'mengen-aus-pdf': e('ELM', 'erzeuger'),
  wandler: e('ELM', 'filter'),
  // Pläne, Modell
  grundlagenregister: e('PLN', 'erzeuger'),
  'plan-ansicht-pdf': e('PLN', 'ansicht'),
  'ifc-ansicht': e('MOD', 'ansicht'),
  // Eingabe-Bausteine: a file of one data kind into the net, where no reader was
  'modell-lesen': e('MOD', 'erzeuger'),
  // Regeln und Vorgaben
  aufmassvorlage: e('REG', 'erzeuger'),
  bauteilvorgaben: e('REG', 'erzeuger'),
  'eigene-regeln': e('REG', 'erzeuger'),
  // Produkte
  'leitfabrikat-liste': e('PRD', 'erzeuger'),
  // Positionsvorschläge
  flaechengewerke: e('POS', 'umwandler'),
  list2lv: e('POS', 'umwandler'),
  mengenfaecher: e('POS', 'umwandler'),
  geruest: e('POS', 'umwandler'),
  leistungsfaecher: e('POS', 'filter'),
  'uebernehmen-bewerten': e('POS', 'umwandler'),
  'assign-quantities': e('POS', 'umwandler'),
  'positionen-aus-datei': e('POS', 'erzeuger'),
  vorlagenbibliothek: e('POS', 'erzeuger'),
  baustelleneinrichtung: e('POS', 'erzeuger'),
  stundenlohn: e('POS', 'erzeuger'),
  // Texte
  vorbemerkungen: e('TXT', 'erzeuger'),
  projektbeschreibung: e('TXT', 'erzeuger'),
  herstellertexte: e('TXT', 'erzeuger'),
  neutralisieren: e('TXT', 'filter'),
  // Leistungsverzeichnis
  lv: e('LV', 'umwandler'),
  lvmorph: e('LV', 'filter'),
  'lv-morph': e('LV', 'filter'),
  'gaeb-tabelle': e('LV', 'erzeuger'),
  // Ausgabe-Bausteine: one per data kind, format in the config, written only on „Schreiben"
  'tabelle-gaeb': e('LV', 'ausgabe'),
  'weitere-formate': e('LV', 'ausgabe'),
  'pdf-schreiben': e('LV', 'ausgabe'),
  'austausch-schreiben': e('LV', 'ausgabe'),
  'ava-austausch': e('LV', 'ausgabe'),
  // Preise, Kosten
  'preise-lesen': e('PRS', 'umwandler'),
  schaetzpreise: e('PRS', 'umwandler'),
  preisspiegel: e('PRS', 'umwandler'),
  'preisdatenbank-uebernehmen': e('PRS', 'ausgabe'),
  'kostenberechnung-lesen': e('KOS', 'erzeuger'),
  'kostengruppen-din276': e('KOS', 'umwandler'),
  // Termine
  'termine-lesen': e('TRM', 'erzeuger'),
  vergabeterminplan: e('TRM', 'erzeuger'),
  // Hinweise
  'pdf-kommentare': e('HIN', 'erzeuger'),
  hinweistabelle: e('HIN', 'filter'),
  // Befunde (prüfen, nur melden)
  mengencheck: e('BEF', 'umwandler'),
  qualitaetspruefung: e('BEF', 'umwandler'),
  produktcheck: e('BEF', 'umwandler'),
  'bim-pruefung': e('BEF', 'erzeuger'),
  modellvergleich: e('BEF', 'erzeuger'),
  'lv-vergleich': e('BEF', 'umwandler'),
  kostenabgleich: e('BEF', 'umwandler'),
  'ava-rueckimport': e('BEF', 'umwandler'),
  einarbeiten: e('BEF', 'umwandler'),
  normverweise: e('BEF', 'umwandler'),
  'lv-qualitaet': e('BEF', 'umwandler'),
  'bericht-schreiben': e('BEF', 'ausgabe'),
  // KI: an assistant inside a family, here the LV it proposes changes to (0038)
  'ki-winzig': e('LV', 'ki'),
  'ki-lokal': e('LV', 'ki'),
  'claude-mcp': e('LV', 'ki'),
  langdock: e('LV', 'ki'),
};

/** The Workflow node and its Eingang and Ausgang, outside the catalogue the planner picks from. */
const WORKFLOW_CLASSIFICATION: Readonly<Record<string, Classification>> = {
  workflow: e('WFL', 'behaelter'),
  eingang: e('WFL', 'erzeuger'),
  ausgang: e('WFL', 'ausgabe'),
};

/** The family and kind of a block; `null` for an id the catalogue does not know (an own block). */
/**
 * The Arbeitsbausteine: the main nodes where a person does not only confirm but
 * works — several inputs arrive, one sorts, adds by hand, compares, confirms, and the flow goes on.
 * They carry a mark in the graph and a double ring in the Fahrplan. The list is Claude's proposal
 * of 07.11.2026, to be confirmed; a check that only asks for a confirmation is a Prüfpunkt (◆), not
 * one of these. Only a block with a page of its own is one: Listen → LV (LTL) is back since it
 * has its page; Übernehmen und bewerten (UEB) comes back when it has its surface.
 */
export const WORK_BLOCKS: ReadonlySet<string> = new Set(['lv', 'list2lv', 'mengenfaecher', 'preisspiegel', 'ava-rueckimport']);

export function isWorkBlock(blockId: string): boolean {
  return WORK_BLOCKS.has(blockId);
}

/**
 * Each block's own Kürzel: three characters (IN and OUT two and three), large in the middle of the node and
 * before its name in the create dialog. The family code (ELM …) is shared by many blocks and says
 * what kind of data, the Kürzel says which block. Only A–Z and 0–9, no
 * umlauts: MFA, not MFÄ. Eingang and Ausgang are IN and OUT (a Kürzel is never saved, only drawn). A test keeps them unique, complete and ASCII.
 */
export const BLOCK_CODES: Readonly<Record<string, string>> = {
  raumliste: 'RAU',
  tuerliste: 'TUE',
  einbauten: 'EIN',
  bim: 'IFR',
  informationsauswertung: 'ITO',
  'ifc-tabelle': 'IFT',
  'excel-tabelle': 'XLT',
  'mengen-aus-pdf': 'PDM',
  wandler: 'WDL',
  grundlagenregister: 'GRR',
  'plan-ansicht-pdf': 'PLA',
  'ifc-ansicht': 'IFA',
  'modell-lesen': 'IFC',
  aufmassvorlage: 'AMV',
  bauteilvorgaben: 'BTV',
  'eigene-regeln': 'EGR',
  'leitfabrikat-liste': 'LFL',
  flaechengewerke: 'FLG',
  list2lv: 'LTL',
  mengenfaecher: 'MFA',
  leistungsfaecher: 'LFA',
  'uebernehmen-bewerten': 'UEB',
  'positionen-aus-datei': 'PAD',
  'assign-quantities': 'MZU',
  vorlagenbibliothek: 'VLB',
  baustelleneinrichtung: 'BEI',
  geruest: 'GER',
  stundenlohn: 'STL',
  vorbemerkungen: 'VBM',
  projektbeschreibung: 'PBS',
  herstellertexte: 'HST',
  neutralisieren: 'NEU',
  lv: 'LVZ',
  lvmorph: 'LVU',
  'gaeb-tabelle': 'LVL',
  'tabelle-gaeb': 'GAE',
  'lv-morph': 'LVM',
  'weitere-formate': 'TBS',
  'pdf-schreiben': 'PDF',
  'austausch-schreiben': 'ATS',
  'ava-austausch': 'AVA',
  schaetzpreise: 'SCH',
  preisspiegel: 'PSP',
  'preisdatenbank-uebernehmen': 'PDU',
  'preise-lesen': 'PRL',
  'kostenberechnung-lesen': 'KGB',
  'kostengruppen-din276': 'KGR',
  vergabeterminplan: 'VTP',
  'termine-lesen': 'TRL',
  'pdf-kommentare': 'PDK',
  hinweistabelle: 'HWT',
  mengencheck: 'MCH',
  qualitaetspruefung: 'QPR',
  produktcheck: 'PCH',
  'bim-pruefung': 'BPR',
  modellvergleich: 'MVG',
  'lv-vergleich': 'LVV',
  kostenabgleich: 'KAB',
  'ava-rueckimport': 'RIM',
  einarbeiten: 'EAB',
  normverweise: 'NRV',
  'lv-qualitaet': 'LVQ',
  'bericht-schreiben': 'BRS',
  'ki-winzig': 'KIW',
  'ki-lokal': 'KIL',
  'claude-mcp': 'MCP',
  langdock: 'LDK',
  eingang: 'IN',
  ausgang: 'OUT',
  workflow: 'WFL',
};

/** The block's Kürzel; an own or unknown block gets the first three letters of its name. */
export function blockCode(blockId: string, name?: string): string {
  if (BLOCK_CODES[blockId]) return BLOCK_CODES[blockId];
  const ascii = (name ?? blockId).replace(/ä/gi, 'a').replace(/ö/gi, 'o').replace(/ü/gi, 'u').replace(/ß/g, 's');
  return ascii.replace(/[^A-Za-z0-9]/g, '').slice(0, 3).toUpperCase();
}

export function classificationOf(blockId: string): Classification | null {
  return CLASSIFICATION[blockId] ?? WORKFLOW_CLASSIFICATION[blockId] ?? null;
}

/**
 * Does the block bring data in from outside the chain — a file, a model, a list? What the planner
 * loads there is what „Quellen geladen" counts. An Erzeuger, but not a check (BEF), not an office
 * catalogue (REG), not a schedule (TRM), and a text only when it comes from a file: the
 * Vorbemerkungen and the Projektbeschreibung are written in the project, not loaded.
 */
export function isSource(def: { id: string; files?: { inputs: readonly FilePort[] } }): boolean {
  const e = classificationOf(def.id);
  if (e?.role !== 'erzeuger') return false;
  if (e.family === 'BEF' || e.family === 'REG' || e.family === 'TRM') return false;
  return e.family !== 'TXT' || (def.files?.inputs.length ?? 0) > 0;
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
 * Every block of the catalogue for the create dialog, from a wire's end (0058): drawn from an
 * output (`von`), only blocks taking what it gives fit; into an input (`nach`), only blocks giving
 * what it takes; with neither, every runnable block fits. A planned block is shown with its reason,
 * never hidden. A retired block is not offered and is left out (`blockOffered`).
 */
export function candidates(
  blocks: readonly {
    id: string;
    name: string;
    description: string;
    available: boolean;
    inputs: PortKind[];
    outputs: PortKind[];
    files?: { inputs: FilePort[]; outputs: FilePort[] };
    retired?: Retirement;
  }[],
  wireEnd: { from?: { name: string; outputs: readonly PortKind[] }; to?: { name: string; inputs: readonly PortKind[] } },
): Candidate[] {
  return blocks.filter(blockOffered).map((b) => {
    const inbound = inputKinds(b);
    const outbound = outputKinds(b);
    let why: string | null = null;
    if (!b.available) why = `„${b.name}“ ist noch nicht gebaut.`;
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
