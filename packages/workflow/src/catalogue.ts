import type { Maturity } from '@lv-studio/module-api';
import { NEW_BLOCKS } from './blocks.js';
import { type Family, classificationOf } from './families.js';
import { AI_BLOCKS } from './ai-blocks.js';
import { OUTPUT_NODE_ID, WORKFLOW_NODES, workflowNode } from './nodes.js';
import type { FilePort } from './ports.js';
import { extraBlock } from './extra-blocks.js';
import { blockOffered, type Retirement } from './retired.js';

/**
 * The Baukasten — the catalogue of building blocks a workflow is composed of.
 *
 * The product idea in one sentence: *was du nicht brauchst, bleibt weg*. So a
 * block is not a screen and not a "module" in the navigation; it is a thing
 * with inputs and outputs that the planner plugs into a chain. The surface
 * trades generator is one block, a room list is another, a check is another.
 *
 * Availability is part of the data, not a separate list. A planned block is in
 * the catalogue, visible and describable, and says plainly that it cannot run
 * yet — which is better than hiding it and better than pretending.
 */

/**
 * What flows along a connection. Two blocks fit when an output meets an input of the same kind.
 *
 * One kind per data structure (0058): `list` used to carry rooms' neighbours, prices,
 * costs, products, hints and registers alike, so a Kostenberechnung could be wired into a
 * Produktcheck and the check found nothing. Each kind belongs to one family (`PORT_FAMILY` in
 * `ports.ts`). `list` keeps its name for the element lists, because own blocks
 * (`lvstudio-baustein/1`) already write it.
 */
export type PortKind =
  /** A room list: number, name, storey, areas, finishes, openings. */
  | 'rooms'
  /** An element list or any table: doors, fittings, IFC elements, a spreadsheet. */
  | 'list'
  /** LV positions with their sources and calculation path. */
  | 'positions'
  /** A complete bill of quantities, titles and all. */
  | 'lv'
  /** Free text blocks: preliminary notes, project description. */
  | 'text'
  /** Findings from a check, with severity and a place to jump to. */
  | 'findings'
  /** Prices per position: an estimate, offers. */
  | 'prices'
  /** Costs per cost group (DIN 276), a Kostenberechnung. */
  | 'costs'
  /** What people wrote: PDF comments, open points, answers. */
  | 'notes'
  /** Products and Leitfabrikate. */
  | 'products'
  /** A register of plans and documents. */
  | 'register'
  /** A building model (IFC), handed on from the block that holds it. Only on file ports. */
  | 'model'
  /** A PDF file (plans, documents), handed on from the block that holds it (0058 4b). Only on file ports. */
  | 'pdf'
  /** A GAEB file (X81–X86), handed on from the block that read or wrote it (0058 4b). Only on file ports. */
  | 'gaeb'
  /**
   * A schedule file (`bauablauf-plan/1`, a Bauzeitenplan as xlsx/csv), handed on from „Termine lesen"
   * to a block that reads a schedule (TRM). Only on file ports.
   */
  | 'termine';

export const PORT_KINDS: readonly PortKind[] = [
  'rooms',
  'list',
  'positions',
  'lv',
  'text',
  'findings',
  'prices',
  'costs',
  'notes',
  'products',
  'register',
  'model',
  'pdf',
  'gaeb',
  'termine',
];

/**
 * The phase (Spur kind) a block usually sits in. The same twelve keys as
 * `PhaseKey` in `packages/stapel` (`ALL_PHASES`, in its order) — repeated here because stapel depends on
 * this package, not the other way round; a test in app-state keeps the two
 * lists equal.
 */
export type BlockPhase =
  /** The one LV track of a Gewerk (stapel `lv-erstellung`, `lvprojekt/4`); no block names it yet. */
  | 'lv-erstellung'
  | 'grundlagen'
  | 'produkte'
  | 'vorlagen'
  | 'mengen'
  | 'texte'
  | 'uebergeordnet'
  | 'export'
  | 'leselv'
  | 'vergabe'
  | 'bau'
  | 'offen';

export const BLOCK_PHASES: readonly BlockPhase[] = [
  'grundlagen',
  'lv-erstellung',
  'produkte',
  'vorlagen',
  'mengen',
  'texte',
  'uebergeordnet',
  'export',
  'leselv',
  'vergabe',
  'bau',
  'offen',
];

export interface BlockDefinition {
  id: string;
  name: string;
  /** One line, as it appears on the catalogue card. */
  description: string;
  maturity: Maturity;
  /** False while the block is a description rather than working code. */
  available: boolean;
  /** Icon name from the app icon set. */
  icon: string;
  inputs: PortKind[];
  outputs: PortKind[];
  /** A port's own name where the kind's name does not say it („LV-Teile“ on the LV block). */
  inputLabels?: Partial<Record<PortKind, string>>;
  outputLabels?: Partial<Record<PortKind, string>>;
  /** The block's own work chain, shown in its header when it is open. */
  steps?: string[];
  /** What the block brings along, for the catalogue detail panel. */
  contains?: string[];
  /** Where the block usually sits; absent for blocks used in several phases. */
  phase?: BlockPhase;
  /**
   * Files the block reads or writes at its edge (an IFC model, a GAEB file). A file port with a
   * `kind` is connectable (0058): a wire of that kind feeds it, and without one the block reads
   * the file it holds. Without `kind` it is shown only.
   */
  files?: { inputs: FilePort[]; outputs: FilePort[] };
  /**
   * For an entry that stays only for saved workflows: the id of the block that
   * does its work now (0040). Such an entry is `available: false` and says so.
   */
  replacedBy?: string;
  /**
   * No longer offered, with no successor block: the reason, in German. Such
   * an entry stays `available` — a project that has it keeps it and it runs as before — but no list
   * offers it and no path adds a new one (`blockOffered`, `retiredRefusal` in `retired.ts`).
   */
  retired?: Retirement;
}

/**
 * The catalogue.
 *
 * `available: true` means there is code behind it that runs today. Everything
 * else is in here so the shape of the kit is visible — and so a workflow that
 * references it can be drawn, saved and explained before it can be executed.
 */
export const BLOCKS: readonly BlockDefinition[] = [
  {
    id: 'raumliste',
    name: 'Raumliste',
    description: 'Räume aus Tabelle oder Raumbuch',
    maturity: 'pilot',
    available: true,
    icon: 'sheet',
    inputs: [],
    outputs: ['rooms'],
    steps: ['Datei', 'Zuordnung'],
    contains: ['Spaltenerkennung mit Güte', 'Zuordnungsprofile', 'Demo-Raumliste'],
  },
  {
    id: 'tuerliste',
    name: 'Türliste',
    description: 'Türen mit beiden Räumen, für Mengen aus Beziehungen',
    maturity: 'experimental',
    available: true,
    icon: 'sheet',
    inputs: [],
    outputs: ['list'],
    contains: [
      'Breite, Höhe, von Raum, nach Raum',
      'Abgleich mit den Türen im Raumbuch',
      'Belagswechsel abgeleitet',
      'Demo-Türliste 1. OG',
    ],
  },
  {
    id: 'einbauten',
    name: 'Einbauten',
    description: 'Bodeneinläufe, Revisionsklappen und Ähnliches je Bauteil',
    maturity: 'experimental',
    available: true,
    icon: 'list',
    inputs: [],
    outputs: ['list'],
    contains: [
      'Art, Raum, Bauteil, Anzahl',
      'Bauteil entscheidet über das Gewerk',
      'Anarbeiten je Stück oder pauschal',
      'Demo-Einbauverzeichnis 1. OG',
    ],
  },
  {
    id: 'bim',
    name: 'BIM / IFC-Raumdaten',
    description: 'Räume direkt aus dem Modell lesen',
    maturity: 'experimental',
    available: true,
    icon: 'cube',
    inputs: [],
    // Two outputs, because a model answers two different questions: what the
    // rooms are, and what the elements of one type are. The second feeds
    // „Listen → LV" exactly as a spreadsheet would.
    outputs: ['rooms', 'list'],
    // The model itself goes on as a file port (0058): an IFC block behind this one reads the
    // same model without picking it again.
    files: {
      inputs: [{ label: 'IFC', format: 'ifc' }],
      outputs: [{ label: 'Modell', format: 'ifc', kind: 'model' }],
    },
    steps: ['Modell', 'Zuordnung', 'Räume', 'Elemente'],
    contains: [
      'IfcSpace mit Basismengen',
      'Beläge aus Property-Sets',
      'Öffnungen aus Raumbegrenzungen',
      'Elementlisten je IFC-Typ, Parameter wählbar',
    ],
  },
  {
    id: 'flaechengewerke',
    name: 'Flächengewerke',
    description: 'Boden, Wand und Decke aus Raumlisten',
    maturity: 'pilot',
    available: true,
    icon: 'sigma',
    // `list` is reference data, not a second source of rooms: a door list
    // gives frame widths and which two rooms a door connects, which is what
    // the relation quantities need. The door positions a door list could also
    // produce belong to another trade — see „Listen → LV".
    inputs: ['rooms', 'list'],
    outputs: ['positions'],
    steps: ['Raumliste', 'Zuordnung', 'Regeln', 'LV'],
    contains: [
      'Abzugsregeln je Gewerk (VOB/C)',
      'Textvorlagen mit Platzhaltern',
      'Mengenermittlung je Raum',
      'Mengen aus Beziehungen (Zargen, Übergangsprofile)',
      'Einheitspreise je Belag',
    ],
  },
  {
    id: 'lv',
    name: 'Leistungsverzeichnis',
    description: 'Positionen sammeln, bearbeiten, übergeben',
    maturity: 'pilot',
    available: true,
    icon: 'tree',
    // LV parts and prices: the LV block may stand several times,
    // once per part and once for the whole; prices fill only empty prices.
    inputs: ['positions', 'text', 'lv', 'prices'],
    inputLabels: { lv: 'LV-Teile' },
    outputs: ['lv'],
    steps: ['Baum', 'Tabelle', 'Export'],
    contains: [
      'Sperren und manuelle Werte',
      'Quellaktualisierung mit Konflikten',
      'GAEB X83 / X82',
      'Mengenermittlung als CSV',
    ],
  },
  {
    id: 'mengencheck',
    name: 'Mengencheck',
    description: 'Mengen plausibilisieren — berichtet, ändert nie',
    maturity: 'experimental',
    available: true,
    icon: 'checkc',
    // Either behind a generator or behind the finished LV. Behind the LV is
    // the better place: those are the OZ numbers the planner sees, and the
    // manual values are already on them.
    inputs: ['positions', 'lv'],
    outputs: ['findings'],
    steps: ['Grenzwerte', 'Prüfung', 'Befunde'],
    contains: [
      'Verhältnis Wand zu Boden je Raum',
      'Ausreißer gegenüber Vergleichsräumen',
      'Abzüge über Grenzwert',
      'Mengen ohne Quelle und Nullmengen',
      'Manuelle Werte gegen den Rechenweg',
    ],
  },
  {
    id: 'qualitaetspruefung',
    name: 'Qualitätsprüfung',
    description:
      'Früherer Platzhalter — die Prüfung läuft jetzt als Baustein „Qualitätsprüfung (LV)“; dieser Eintrag bleibt für gespeicherte Workflows und läuft nicht',
    maturity: 'experimental',
    available: false,
    replacedBy: 'lv-qualitaet',
    icon: 'list',
    inputs: ['lv'],
    outputs: ['findings'],
    contains: ['Ersetzt durch „Qualitätsprüfung (LV)“ (lv-qualitaet)'],
  },
  {
    id: 'produktcheck',
    name: 'Produktcheck',
    description:
      'Produktangaben auf Neutralität prüfen — berichtet, ändert nie; mit Leitfabrikat-Liste auch gegen die Liste',
    maturity: 'experimental',
    available: true,
    icon: 'filter',
    // Positions or the finished LV; the Leitfabrikat list on `products` is optional.
    inputs: ['positions', 'lv', 'products'],
    outputs: ['findings'],
    contains: [
      'Herstellernamen im Text',
      'Fehlendes „oder gleichwertig“',
      'Leitfabrikate ohne Kriterien',
      'Ohne Liste: die zwei Listen-Prüfungen „nicht geprüft“',
    ],
  },
  {
    id: 'aufmassvorlage',
    name: 'Messliste',
    description: 'Vorgeben, was gemessen werden muss',
    maturity: 'pilot',
    available: true,
    icon: 'sheet',
    inputs: [],
    outputs: [],
    contains: [
      'Spalten aus den Positionen abgeleitet',
      'Anleitung zum Ausdrucken',
      'Erlaubte Schreibweisen der Beläge',
      'Rückimport ohne Spaltenraten',
    ],
  },
  {
    id: 'vorbemerkungen',
    name: 'Vorbemerkungen',
    description: 'Textbausteine verwalten — und was LV-Studio selbst beitragen kann',
    maturity: 'experimental',
    available: true,
    icon: 'file',
    inputs: [],
    outputs: ['text'],
    steps: ['Checkliste', 'Bausteine', 'Vorschau'],
    contains: [
      'Eigene Bausteine mit Platzhaltern',
      'Zuordnung auf Titelebene',
      'Checkliste mit Normverweis — ohne Normtext',
      'Erzeugt: Grundlagen, Mengenermittlung, Abzüge, offene Punkte',
    ],
  },
  {
    id: 'projektbeschreibung',
    name: 'Projektbeschreibung',
    description: 'Bauvorhaben, Beteiligte, Rahmendaten',
    maturity: 'experimental',
    available: true,
    icon: 'file',
    inputs: [],
    outputs: ['text'],
    steps: ['Angaben', 'Deckblatt'],
    contains: [
      'Bauvorhaben, Bauort, Leistungsbereich',
      'Auftraggeber, Vergabestelle, aufstellendes Büro',
      'Vergabenummer und Termine',
      'Sagt, was auf dem Deckblatt noch fehlt',
    ],
  },
  {
    id: 'list2lv',
    name: 'Listen → LV',
    description: 'Beliebige Listen in Positionen wandeln',
    maturity: 'experimental',
    available: true,
    icon: 'sheet',
    inputs: ['list'],
    outputs: ['positions'],
    steps: ['Liste', 'Zuordnung', 'Gruppierung', 'LV'],
    contains: [
      'Listenart aus den Spaltenüberschriften erkannt',
      'Spaltenzuordnung mit Güte, von Hand korrigierbar',
      'Gleiche Merkmale werden eine Position',
      'Du wählst, welche Spalten gleich sein müssen und woraus die Menge kommt',
    ],
  },
  {
    id: 'mengenfaecher',
    name: 'Mengenfächer',
    description: 'Ein Aufmaß, mehrere Positionen',
    maturity: 'experimental',
    available: true,
    icon: 'refresh',
    inputs: ['list'],
    outputs: ['positions'],
    steps: ['Liste', 'Spalten', 'Faktoren', 'Positionen'],
    contains: [
      'Je Mengenspalte eine Position, in ihrer Einheit',
      'Aufteilen, wo eine Eigenschaft im Bauteil abweicht',
      'Faktor je Bezeichnung, vom Planer bestätigt',
      'Demo-Wandliste Rohbau',
    ],
  },
  {
    id: 'leistungsfaecher',
    name: 'Leistungsfächer',
    description: 'Leistungen, die aus keiner Menge folgen',
    maturity: 'experimental',
    available: true,
    icon: 'list',
    // Two outputs, and that *is* the design. A Besondere Leistung and a
    // standard position are positions. A **Nebenleistung is not**: it is
    // included in the unit price, and tendering it as its own position means
    // it gets paid twice. So it leaves on the `text` port, into the
    // Vorbemerkungen, and cannot become a position by accident.
    inputs: ['positions'],
    outputs: ['positions', 'text'],
    steps: ['Gewerk', 'Auswahl', 'Positionen'],
    contains: [
      'Nebenleistungen: aufgeführt, nie als Position',
      'Besondere Leistungen: als Position, wenn gewollt',
      'Standardpositionen mit Optionen und Default-Text',
      'Wiederkehrendes aus eigenen LVs erkannt',
    ],
  },
  {
    id: 'bauteilvorgaben',
    name: 'Bauteilvorgaben',
    description: 'Was ein Bauteil können muss',
    maturity: 'experimental',
    available: true,
    icon: 'sliders',
    // A catalogue, like „Eigene Regeln": the planner's own data that other blocks read
    // rather than something wired into a chain. Whether it also produces
    // positions of its own is open and deliberately not answered here.
    inputs: [],
    outputs: [],
    steps: ['Katalog', 'Unterlagen', 'Zuordnung'],
    contains: [
      'Katalog je Bauteiltyp, selbst gepflegt und exportierbar',
      'Zuordnung über die Bezeichnung, einmal bestätigt',
      'Vorgaben aus Unterlagen gelesen, mit Herkunft',
      'Leitfabrikat nur mit Kriterien — und nur auf Wunsch',
    ],
  },
  {
    id: 'lvmorph',
    name: 'LV umformatieren',
    description:
      'Früherer Platzhalter — Formate wandeln (GAEB, PDF, Excel, Word …) macht jetzt der Baustein „Wandler“; dieser Eintrag bleibt für gespeicherte Workflows und läuft nicht',
    maturity: 'experimental',
    available: false,
    // 0042: „GAEB-Konvertierung allein brauchen wir nicht" — the
    // conversion hub replaces it. Umstrukturieren/Umnummerieren stays „LV-Morph".
    replacedBy: 'wandler',
    icon: 'refresh',
    inputs: ['lv'],
    outputs: ['lv'],
    contains: [
      'Ersetzt durch „Wandler“ (wandler): von/nach zwischen Excel, CSV, PDF, GAEB, Word, IFC, JSON, Text',
      'OZ-Maske und Titel: „LV-Morph“ (lv-morph)',
    ],
  },
  {
    id: 'eigene-regeln',
    name: 'Eigene Regeln',
    description: 'Geprüfte Abzugswerte aus den eigenen Einstellungen, als Datei',
    maturity: 'experimental',
    available: true,
    icon: 'sliders',
    inputs: [],
    outputs: [],
    contains: [
      'Regelsatz als JSON exportieren und einlesen',
      'Werte mit Quelle, Abschnitt und Normausgabe',
      'Bestätigung reist nicht mit',
      'Abweichende Einheit wird nicht übernommen',
    ],
  },
  // Added 21 Oct 2026 (decision 0024): the BIM checks, the converters and the
  // planned modules of the v16 module list. Additive — no id above changed.
  ...NEW_BLOCKS,
  // The AI blocks (0038): no ports, never in the chain; they switch the chat on.
  ...AI_BLOCKS,
  // The „Out“ of a workflow (0058 4c): placeable on every level, what reaches it goes out.
  ...WORKFLOW_NODES.filter((b) => b.id === OUTPUT_NODE_ID),
];

/** The catalogue grouped by phase, in phase order; blocks without one under `null`. */
export function blocksByPhase(): { phase: BlockPhase | null; blocks: BlockDefinition[] }[] {
  const groups: { phase: BlockPhase | null; blocks: BlockDefinition[] }[] = BLOCK_PHASES.map(
    (phase) => ({ phase, blocks: BLOCKS.filter((block) => block.phase === phase) }),
  ).filter((group) => group.blocks.length > 0);
  const without = BLOCKS.filter((block) => block.phase === undefined);
  return without.length > 0 ? [...groups, { phase: null, blocks: without }] : groups;
}

export function blockById(id: string): BlockDefinition | undefined {
  return BLOCKS.find((block) => block.id === id) ?? workflowNode(id) ?? extraBlock(id);
}

/** Free-text search over name, description and contents, optionally within one family; only offered blocks. */
export function searchBlocks(query: string, family?: Family | 'alle'): BlockDefinition[] {
  const needle = query.trim().toLowerCase();
  return BLOCKS.filter((block) => {
    if (!blockOffered(block)) return false;
    if (family && family !== 'alle' && classificationOf(block.id)?.family !== family) return false;
    if (needle === '') return true;
    return (
      block.name.toLowerCase().includes(needle) ||
      block.description.toLowerCase().includes(needle) ||
      (block.contains ?? []).some((line) => line.toLowerCase().includes(needle))
    );
  });
}
