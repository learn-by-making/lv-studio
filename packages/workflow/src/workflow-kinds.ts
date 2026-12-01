import type { PortKind } from './catalogue.js';
import { INPUT_NODE_ID, OUTPUT_NODE_ID, WORKFLOW_NODE_ID } from './nodes.js';
import type { Retirement } from './retired.js';
import { type BlockInstance, type Connection, connect, connectionProblem, emptyWorkflow, type Workflow } from './workflow.js';

/**
 * The kinds of workflow in the LV-Erstellung of a Gewerk (Fassung 2 of the default
 * workflows; one graph per Gewerk). Each workflow („Reiter“) is a nested Workflow node in the
 * Gewerk's one graph, with `config.kind` set to one of these ids and `config.workflow` holding its
 * inside. Data flows between them over wires, not over Zuflüsse.
 *
 * One purpose per workflow, no „und“. The ids are English and stored; the labels are German
 * and shown.
 */
export type WorkflowKind =
  | 'planning'
  | 'reference-lvs'
  | 'templates'
  | 'products'
  | 'lv-structure'
  | 'positions'
  | 'quantities'
  | 'overarching'
  | 'texts'
  | 'lv-assembly'
  | 'prices'
  | 'cost-check'
  | 'output'
  | 'proof-lv';

export interface WorkflowKindDefinition {
  kind: WorkflowKind;
  /** The workflow's name, as a tab shows it. */
  label: string;
  /** One line: what it is for. */
  purpose: string;
  /** No working blocks yet (LV-Gliederung): it can be placed, it cannot do anything. */
  planned?: boolean;
  /**
   * No longer offered: the reason, in German. Never in a new project and not
   * in „+ Workflow“ (`kindOffered`, `retired.ts`); a node of the kind in a saved project keeps its
   * label, tab and stations and runs as before. The template stays for old files and tests.
   */
  retired?: Retirement;
  /** Part of a new project. Everything else is switched on later. */
  inNewProject: boolean;
  /** What it takes from other workflows: the kinds of its Eingang. */
  takes: PortKind[];
  /** What it hands on: the kinds of its Ausgang. */
  gives: PortKind[];
  /**
   * The revision of its template, when it grew after files were saved with it (missing = 1). A
   * Workflow node stores the revision it was built from (`config.revision`); on reading, a node of
   * an older revision gets what `TEMPLATE_UPGRADES` added since, once (`upgradeWorkflowNodes`).
   */
  revision?: number;
  /** Its starting inside: blocks, an Eingang with a plug per kind of `takes`, an Ausgang with one per kind of `gives`, wired. */
  template(): Workflow;
}

/** A wire in a template: from, to, and the kind when the two share more than one. */
type TemplateWire = readonly [string, string, PortKind?];

/**
 * Build the inside of a workflow kind from catalogue blocks. The Eingang (`eingang`) has a plug per
 * kind of `takes`, the Ausgang (`ausgang`) one per kind of `gives`; each is left out when its
 * list is empty. Every
 * wire must pass `connectionProblem()`, or this throws: a template that cannot be built is a
 * programming error, and the test of every kind catches it.
 */
function inside(name: string, takes: readonly PortKind[], gives: readonly PortKind[], blocks: readonly string[], wires: readonly TemplateWire[]): Workflow {
  const all: BlockInstance[] = [
    ...(takes.length > 0 ? [{ id: INPUT_NODE_ID, definition: INPUT_NODE_ID, config: { plugs: takes.map((kind) => ({ kind })) } }] : []),
    ...blocks.map((definition): BlockInstance => ({ id: definition, definition, config: {} })),
    ...(gives.length > 0 ? [{ id: OUTPUT_NODE_ID, definition: OUTPUT_NODE_ID, config: { plugs: gives.map((kind) => ({ kind })) } }] : []),
  ];
  let wf: Workflow = { ...emptyWorkflow(name), id: 'workflow', blocks: all };
  for (const [from, to, kind] of wires) {
    const problem = connectionProblem(wf, from, to, kind);
    if (problem) throw new Error(`Workflow-Art „${name}“: ${from} → ${to}: ${problem}`);
    wf = connect(wf, from, to, kind);
  }
  return wf;
}

const E = INPUT_NODE_ID;
const A = OUTPUT_NODE_ID;

/**
 * The fourteen kinds of Fassung 2, in the order of the table there (which is also the order of the
 * tabs a new project gets). The templates take what the catalogue has today; stations Fassung 2
 * names that are not built yet (TXL, TZF, the blocks of the LV-Gliederung) are left out, not faked.
 */
export const WORKFLOW_KINDS: readonly WorkflowKindDefinition[] = [
  {
    kind: 'planning',
    label: 'Planung auswerten',
    purpose: 'Räume, Bauteillisten und das Modell aus den Unterlagen der Planung lesen.',
    inNewProject: true,
    takes: [],
    gives: ['rooms', 'list', 'model'],
    template: () =>
      inside('Planung auswerten', [], ['rooms', 'list', 'model'], ['raumliste', 'tuerliste', 'modell-lesen'], [
        ['raumliste', A, 'rooms'],
        ['tuerliste', A, 'list'],
        ['modell-lesen', A, 'model'],
      ]),
  },
  {
    kind: 'reference-lvs',
    label: 'Referenz-LVs',
    purpose: 'Frühere LVs lesen, vergleichen und Positionen daraus übernehmen.',
    inNewProject: false,
    takes: [],
    gives: ['positions'],
    template: () =>
      inside('Referenz-LVs', [], ['positions'], ['gaeb-tabelle', 'uebernehmen-bewerten', 'lv-vergleich'], [
        ['gaeb-tabelle', 'lv-vergleich', 'lv'],
        ['gaeb-tabelle', 'uebernehmen-bewerten', 'lv'],
        ['uebernehmen-bewerten', A, 'positions'],
      ]),
  },
  {
    kind: 'templates',
    label: 'Vorlagen',
    purpose: 'Positionen und Texte aus der Vorlagenbibliothek und aus Positionsdateien.',
    inNewProject: false,
    takes: [],
    gives: ['positions', 'text'],
    template: () =>
      inside('Vorlagen', [], ['positions', 'text'], ['vorlagenbibliothek', 'positionen-aus-datei', 'leistungsfaecher'], [
        ['vorlagenbibliothek', 'leistungsfaecher', 'positions'],
        ['leistungsfaecher', A, 'positions'],
        ['leistungsfaecher', A, 'text'],
        ['vorlagenbibliothek', A, 'text'],
        ['positionen-aus-datei', A, 'positions'],
      ]),
  },
  {
    kind: 'products',
    label: 'Bauteilvorgaben',
    purpose: 'Leitfabrikate und Herstellertexte, neutralisiert.',
    inNewProject: false,
    takes: [],
    gives: ['products', 'text'],
    template: () =>
      inside('Produkte', [], ['products', 'text'], ['leitfabrikat-liste', 'herstellertexte', 'neutralisieren'], [
        ['leitfabrikat-liste', 'neutralisieren', 'products'],
        ['herstellertexte', 'neutralisieren', 'text'],
        ['leitfabrikat-liste', A, 'products'],
        ['neutralisieren', A, 'text'],
      ]),
  },
  {
    kind: 'lv-structure',
    label: 'LV-Gliederung',
    purpose: 'Zulagen und Bauabschnitte festlegen, bevor die Mengen kommen. Die Bausteine dafür sind geplant.',
    planned: true,
    inNewProject: false,
    takes: [],
    gives: [],
    template: () => inside('LV-Gliederung', [], [], [], []),
  },
  {
    kind: 'positions',
    label: 'Positionen',
    purpose: 'Welche Positionen es gibt: aus Referenz-LVs, Vorlagen und Produkten, nach den eigenen Regeln. Ohne Mengen.',
    inNewProject: true,
    takes: ['positions'],
    gives: ['positions'],
    template: () => inside('Positionen', ['positions'], ['positions'], ['eigene-regeln', 'bauteilvorgaben'], [[E, A, 'positions']]),
  },
  {
    kind: 'quantities',
    label: 'Mengen',
    purpose: 'Mengen aus Räumen und Listen rechnen, mit Rechenweg.',
    inNewProject: true,
    takes: ['rooms', 'list'],
    gives: ['positions'],
    template: () =>
      inside('Mengen', ['rooms', 'list'], ['positions'], ['flaechengewerke'], [
        [E, 'flaechengewerke', 'rooms'],
        [E, 'flaechengewerke', 'list'],
        ['flaechengewerke', A, 'positions'],
      ]),
  },
  {
    kind: 'overarching',
    label: 'Übergeordnete Positionen',
    purpose: 'Baustelleneinrichtung, Gerüst, Planungs- und Stundenlohnleistungen.',
    // Retired with its three blocks; the template stays for saved projects and tests.
    retired: {
      reason:
        'Baustelleneinrichtung und Gerüst sind meist Nebenleistungen und werden im Leistungsfächer eingetragen; Stundenlohnarbeiten sind normale Positionen.',
    },
    inNewProject: false,
    takes: ['list'],
    gives: ['positions'],
    template: () =>
      inside('Übergeordnete Positionen', ['list'], ['positions'], ['baustelleneinrichtung', 'geruest', 'stundenlohn'], [
        [E, 'geruest', 'list'],
        ['baustelleneinrichtung', A, 'positions'],
        ['geruest', A, 'positions'],
        ['stundenlohn', A, 'positions'],
      ]),
  },
  {
    kind: 'texts',
    label: 'Texte',
    purpose: 'Vorbemerkungen und Projektbeschreibung.',
    inNewProject: true,
    takes: ['text'],
    gives: ['text'],
    template: () =>
      inside('Texte', ['text'], ['text'], ['vorbemerkungen', 'projektbeschreibung'], [
        [E, A, 'text'],
        ['vorbemerkungen', A, 'text'],
        ['projektbeschreibung', A, 'text'],
      ]),
  },
  {
    kind: 'lv-assembly',
    label: 'LV zusammenstellen',
    purpose: 'Positionen, Texte und LV-Teile zum LV oder zu einem LV-Teil zusammenstellen und prüfen; Preise füllen leere Preise.',
    inNewProject: true,
    takes: ['positions', 'text', 'lv', 'prices'],
    gives: ['lv'],
    template: () =>
      inside('LV zusammenstellen', ['positions', 'text', 'lv', 'prices'], ['lv'], ['lv', 'lv-qualitaet', 'normverweise'], [
        [E, 'lv', 'positions'],
        [E, 'lv', 'text'],
        [E, 'lv', 'lv'],
        [E, 'lv', 'prices'],
        ['lv', 'lv-qualitaet', 'lv'],
        ['lv', 'normverweise', 'lv'],
        ['lv', A, 'lv'],
      ]),
  },
  {
    kind: 'prices',
    label: 'Preise',
    purpose: 'Schätzpreise und gelesene Preise für ein LV oder einen LV-Teil; gibt die Preise und das LV mit gefüllten Lücken weiter.',
    inNewProject: true,
    takes: ['lv'],
    gives: ['prices', 'lv'],
    template: () =>
      inside('Preise', ['lv'], ['prices', 'lv'], ['schaetzpreise', 'preise-lesen'], [
        [E, 'schaetzpreise', 'lv'],
        [E, 'preise-lesen', 'lv'],
        ['schaetzpreise', A, 'prices'],
        ['preise-lesen', A, 'prices'],
        ['schaetzpreise', A, 'lv'],
      ]),
  },
  {
    kind: 'cost-check',
    label: 'Kostenabgleich',
    purpose: 'LV-Summen je Kostengruppe gegen die Kostenberechnung.',
    inNewProject: false,
    takes: ['lv'],
    gives: ['findings'],
    template: () =>
      inside('Kostenabgleich', ['lv'], ['findings'], ['kostenberechnung-lesen', 'kostengruppen-din276', 'kostenabgleich'], [
        [E, 'kostengruppen-din276', 'lv'],
        ['kostenberechnung-lesen', 'kostengruppen-din276', 'costs'],
        // The Kostenabgleich needs the Kostenberechnung itself; the Kostengruppen bring the assignment.
        ['kostenberechnung-lesen', 'kostenabgleich', 'costs'],
        [E, 'kostenabgleich', 'lv'],
        ['kostengruppen-din276', 'kostenabgleich', 'costs'],
        ['kostenabgleich', A, 'findings'],
      ]),
  },
  {
    kind: 'output',
    label: 'Ausgabe',
    purpose: 'Das LV als GAEB-Datei und als PDF schreiben, an die AVA geben und zurücklesen.',
    inNewProject: true,
    takes: ['lv'],
    gives: ['gaeb'],
    // Revision 2: the AVA-Datenaustausch (Versand, Rundreise, Rücklauf) is a station.
    revision: 2,
    template: () =>
      inside('Ausgabe', ['lv'], ['gaeb'], ['tabelle-gaeb', 'pdf-schreiben', 'ava-austausch'], [
        [E, 'tabelle-gaeb', 'lv'],
        [E, 'pdf-schreiben', 'lv'],
        [E, 'ava-austausch', 'lv'],
        ['tabelle-gaeb', A, 'gaeb'],
      ]),
  },
  {
    kind: 'proof-lv',
    label: 'Lese-LV',
    purpose: 'Kommentare im Lese-LV sammeln und einarbeiten.',
    inNewProject: false,
    takes: ['pdf', 'lv'],
    gives: ['notes'],
    template: () =>
      inside('Lese-LV', ['pdf', 'lv'], ['notes'], ['pdf-kommentare', 'hinweistabelle', 'einarbeiten'], [
        [E, 'pdf-kommentare', 'pdf'],
        ['pdf-kommentare', 'hinweistabelle', 'notes'],
        ['hinweistabelle', 'einarbeiten', 'notes'],
        [E, 'einarbeiten', 'lv'],
        ['hinweistabelle', A, 'notes'],
      ]),
  },
];

export const WORKFLOW_KIND_IDS: readonly WorkflowKind[] = WORKFLOW_KINDS.map((k) => k.kind);

export function isWorkflowKind(value: unknown): value is WorkflowKind {
  return typeof value === 'string' && (WORKFLOW_KIND_IDS as readonly string[]).includes(value);
}

export function workflowKind(kind: WorkflowKind): WorkflowKindDefinition {
  const found = WORKFLOW_KINDS.find((k) => k.kind === kind);
  if (!found) throw new Error(`Unbekannte Workflow-Art „${kind}“.`);
  return found;
}

/** The kind of a nested Workflow node (`config.kind`), or null for any other block. */
export function workflowKindOf(block: BlockInstance): WorkflowKind | null {
  if (block.definition !== WORKFLOW_NODE_ID) return null;
  return isWorkflowKind(block.config.kind) ? block.config.kind : null;
}

/** A Workflow node of a kind, with its template inside. The caller makes `id` and inner ids unique. */
export function workflowKindNode(kind: WorkflowKind, id = `wf-${kind}`): BlockInstance {
  const def = workflowKind(kind);
  return { id, definition: WORKFLOW_NODE_ID, label: def.label, config: { kind, workflow: def.template(), ...revisionConfig(kind) } };
}

/** `{ revision }` for a node built from the current template of `kind`; empty while the kind is at 1. */
export function revisionConfig(kind: WorkflowKind): { revision?: number } {
  const r = workflowKind(kind).revision;
  return r !== undefined && r > 1 ? { revision: r } : {};
}

/** The revision a Workflow node was built from (`config.revision`, missing = 1). */
export function nodeRevision(block: BlockInstance): number {
  const r = block.config.revision;
  return typeof r === 'number' && Number.isInteger(r) && r > 0 ? r : 1;
}

/**
 * What a template got after files were saved with it: a block of `definition` that `revision`
 * added, fed from the node's Eingang on `takes`. `upgradeWorkflowNodes` (kit-graph) applies each
 * once to a node of an older revision.
 */
export interface TemplateUpgrade {
  kind: WorkflowKind;
  revision: number;
  definition: string;
  takes: PortKind;
}

export const TEMPLATE_UPGRADES: readonly TemplateUpgrade[] = [
  // The AVA-Datenaustausch in the Ausgabe, so Versand, Rundreise and Rücklauf are a station.
  { kind: 'output', revision: 2, definition: 'ava-austausch', takes: 'lv' },
];

/** Wires as a template has them, for tests and the docs. */
export function templateWires(kind: WorkflowKind): Connection[] {
  return workflowKind(kind).template().connections;
}
