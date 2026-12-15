import { inBeta } from './block-status.js';
import { type BlockId, blockById, type PortKind } from './catalogue.js';
import { nextInstanceIdIn, withIdsFreeIn } from './kit-graph.js';
import { INPUT_NODE_ID, OUTPUT_NODE_ID, WORKFLOW_NODE_ID } from './nodes.js';
import type { Plug } from './plug.js';
import type { PlugRole } from './plug-role.js';
import { type BlockInstance, connect, connectionProblem, emptyWorkflow, type Workflow } from './workflow.js';

/**
 * Fertige Workflows (NE6.1, NC6): ready-made Workflows the plus offers at any time, in a group of their
 * own, to show what the Bausteine can do. A fertiger Workflow is put in as a Workflow node **without a
 * kind** — what „Leerer Workflow“ makes (`addEmptyWorkflow`), only with a name and an inside — so the
 * project format does not change and nothing is wired silently: no `KIND_WIRES`, no template upgrades.
 * What it takes from another Workflow the planner chooses at its IN (`workflowInputTake`); a plug left
 * free takes a file of the Ablage.
 *
 * **The one place for all nine of NC6's table.** A fertiger Workflow is offered when it has an inside
 * (`blocks`) and every Baustein of it can be inserted today (`inBeta`: none „in Vorbereitung“, none
 * planned) and nothing else keeps it (`waits`). A later part that finishes a Baustein, or decides what
 * a waiting one needs, fills in `blocks` and `wires` here and drops `waits`; nothing else changes.
 */

/** A block of an inside: its catalogue id, or an id of its own with a configuration. */
export type DefaultBlock = BlockId | { id: string; definition: BlockId; config: Record<string, unknown> };

/** A wire of an inside: from, to (a block's id, IN or OUT), the Datenart. */
export type DefaultWire = readonly [string, string, PortKind];

export interface DefaultWorkflow {
  /** Stable, English; the node id starts from it (`wf-<id>`). */
  id: string;
  /** The Workflow's name, German. */
  label: string;
  /** One line: what it shows. */
  purpose: string;
  /**
   * The plugs of its IN: a Datenart fed by another Workflow (the planner chooses which), or null for a
   * free plug that takes a file of the Ablage (wired into the first Baustein that takes its Datenart).
   */
  takes: readonly (PortKind | null)[];
  /** NE14: the Rolle of each plug of its IN, in the order of `takes` (null or missing: none). */
  roles?: readonly (PlugRole | null)[];
  /** The plugs of its OUT. */
  gives: readonly PortKind[];
  /** Its Bausteine; empty while it waits. */
  blocks: readonly DefaultBlock[];
  wires: readonly DefaultWire[];
  /** Why it is not built yet beyond its Bausteine (a decision, a session that must land first), German. */
  waits?: string;
}

const E = INPUT_NODE_ID;
const A = OUTPUT_NODE_ID;

/** NC6's table, in its order. */
export const DEFAULT_WORKFLOWS: readonly DefaultWorkflow[] = [
  {
    id: 'raeume-bodenbelag',
    label: 'Räume → Bodenbelag-LV',
    purpose: 'Mengen aus den Flächen der Raumliste, das Gewerk „Bodenbeläge“ als Eigenschaft von „Flächengewerke“.',
    takes: [null],
    gives: ['lv'],
    blocks: [
      { id: 'liste', definition: 'liste', config: { listType: 'raeume' } },
      { id: 'flaechengewerke', definition: 'flaechengewerke', config: { gewerk: 'Bodenbeläge' } },
      'lv',
    ],
    wires: [
      ['liste', 'flaechengewerke', 'list'],
      ['flaechengewerke', 'lv', 'positions'],
      ['lv', A, 'lv'],
    ],
  },
  {
    id: 'tuerliste-positionen',
    label: 'Türliste → Positionen',
    purpose: 'Positionen aus der Türliste mit dem Positionsfächer: trennende Spalten, Zulagen, eine Positionsvorlage.',
    takes: [null],
    gives: ['lv'],
    blocks: [{ id: 'liste', definition: 'liste', config: { listType: 'tueren' } }, 'list2lv', 'lv'],
    wires: [
      ['liste', 'list2lv', 'list'],
      ['list2lv', 'lv', 'positions'],
      ['lv', A, 'lv'],
    ],
  },
  {
    id: 'modell-positionen',
    label: 'Modell → Positionen',
    purpose: 'Listen aus dem IFC-Modell als Positionen, das Modell in der IFC-Ansicht.',
    takes: [null],
    gives: ['positions'],
    // NE8.7: the model loaded at IN goes into „Modell → Liste“ and into the IFC-Ansicht (an Ansicht takes the
    // file too, `plugWireFirst`); the Liste lights up its rows in the view.
    blocks: [{ id: 'modell-liste', definition: 'modell-liste', config: { rows: 'tueren' } }, 'list2lv', 'ifc-ansicht'],
    wires: [
      ['modell-liste', 'list2lv', 'list'],
      ['modell-liste', 'ifc-ansicht', 'list'],
      ['list2lv', A, 'positions'],
    ],
  },
  {
    id: 'mengen-aus-plan',
    label: 'Mengen aus dem Plan',
    purpose: 'Mengen im PDF-Werkzeug messen und den Positionen zuordnen.',
    takes: [null],
    gives: ['lv'],
    blocks: [],
    wires: [],
    waits:
      'Wartet auf das PDF-Werkzeug (Messungen als Mengen). Heute gibt „Mengen aus PDF-Plan“ eine Liste, „Mengen zuordnen“ nimmt nur LV und Positionen.',
  },
  {
    id: 'gedrucktes-lv',
    label: 'Gedrucktes LV übernehmen',
    purpose: 'Ein altes, gedrucktes LV als Quelle für Positionen.',
    takes: [null],
    gives: ['lv'],
    // NE8.7: the printed LV read from its PDF, its positions marked on the page of „Übernehmen“.
    blocks: ['lv-aus-pdf', 'uebernehmen-bewerten', 'lv'],
    wires: [
      ['lv-aus-pdf', 'uebernehmen-bewerten', 'lv'],
      ['uebernehmen-bewerten', 'lv', 'positions'],
      ['lv', A, 'lv'],
    ],
  },
  {
    id: 'preise-schaetzen',
    label: 'Preise schätzen',
    purpose: 'Schätzpreise für ein LV aus der Preisbasis, jeder mit seiner Quelle; die bestätigten gehen als Preis weiter.',
    takes: ['lv'],
    gives: ['prices', 'lv'],
    blocks: ['schaetzpreise'],
    wires: [
      [E, 'schaetzpreise', 'lv'],
      ['schaetzpreise', A, 'prices'],
      ['schaetzpreise', A, 'lv'],
    ],
  },
  {
    id: 'angebote-vergleichen',
    label: 'Angebote vergleichen',
    purpose: 'Die Angebote der Bieter lesen und im Preisspiegel vergleichen: das ausgeschriebene LV und die Angebote nach der Verwendung ihres Steckers an IN.',
    // NE14.5: the tendered LV (Rolle Ausschreibung: another Workflow's LV, or a file), three plugs for offers
    // (Rolle Angebot: a file each; the file decides the Datenart, the plug keeps its Rolle). More offers: more plugs.
    takes: ['lv', null, null, null],
    // A file on a free plug reaches „Preise lesen“ on the wire from IN, which carries every LV of IN.
    roles: ['ausschreibung', 'angebot', 'angebot', 'angebot'],
    gives: ['prices'],
    blocks: ['preise-lesen', 'preisspiegel'],
    wires: [
      [E, 'preise-lesen', 'lv'],
      ['preise-lesen', 'preisspiegel', 'lv'],
      ['preise-lesen', 'preisspiegel', 'prices'],
      ['preisspiegel', A, 'prices'],
    ],
  },
  {
    id: 'pruefen-vor-versand',
    label: 'Prüfen vor dem Versand',
    purpose: 'Das LV vor dem Versand prüfen: Qualitätsprüfung und Mengencheck, die Befunde als Bericht.',
    takes: ['lv'],
    gives: ['findings'],
    // „Normverweise“ joins when it leaves Vorbereitung: [E, 'normverweise', 'lv'], ['normverweise', 'bericht-schreiben', 'findings'].
    blocks: ['lv-qualitaet', 'mengencheck', 'bericht-schreiben'],
    wires: [
      [E, 'lv-qualitaet', 'lv'],
      [E, 'mengencheck', 'lv'],
      ['lv-qualitaet', 'bericht-schreiben', 'findings'],
      ['mengencheck', 'bericht-schreiben', 'findings'],
      ['lv-qualitaet', A, 'findings'],
      ['mengencheck', A, 'findings'],
    ],
  },
  {
    id: 'lese-lv-einarbeiten',
    label: 'Lese-LV einarbeiten',
    purpose: 'Die Kommentare eines Lese-LV lesen, als Hinweistabelle sammeln und ins LV einarbeiten.',
    takes: [null, 'lv'],
    gives: ['notes'],
    blocks: ['pdf-kommentare', 'hinweistabelle', 'einarbeiten'],
    wires: [
      ['pdf-kommentare', 'hinweistabelle', 'notes'],
      ['hinweistabelle', 'einarbeiten', 'notes'],
      [E, 'einarbeiten', 'lv'],
      ['hinweistabelle', A, 'notes'],
    ],
  },
];

function definitionOfBlock(b: DefaultBlock): BlockId {
  return typeof b === 'string' ? b : b.definition;
}

/**
 * Why the fertiger Workflow `d` is not offered, German, or null when it is: what it waits for, else the
 * Bausteine of it that cannot be inserted today.
 */
export function defaultWorkflowBlocked(d: DefaultWorkflow): string | null {
  if (d.waits) return d.waits;
  if (d.blocks.length === 0) return 'Ohne Bausteine.';
  const not = d.blocks.map(definitionOfBlock).filter((id) => {
    const def = blockById(id);
    return !def || !inBeta(def);
  });
  if (not.length === 0) return null;
  const names = not.map((id) => `„${blockById(id)?.name ?? id}“`).join(', ');
  return `${names} ${not.length === 1 ? 'ist' : 'sind'} in Vorbereitung.`;
}

/** The fertigen Workflows the plus offers, in the table's order. */
export function offeredDefaultWorkflows(): DefaultWorkflow[] {
  return DEFAULT_WORKFLOWS.filter((d) => defaultWorkflowBlocked(d) === null);
}

/**
 * The inside of `d`: IN with its plugs, the Bausteine, OUT with its plugs, each wire passed by
 * `connectionProblem()` or this throws (a fertiger Workflow that cannot be built is a programming
 * error; the test of every one catches it).
 */
export function defaultWorkflowInside(d: DefaultWorkflow): Workflow {
  const plugs = (kinds: readonly (PortKind | null)[], roles: readonly (PlugRole | null)[] = []): Plug[] =>
    kinds.length > 0 ? kinds.map((k, i) => ({ ...(k ? { kind: k } : {}), ...(roles[i] ? { role: roles[i] as PlugRole } : {}) })) : [{}];
  const blocks: BlockInstance[] = [
    { id: E, definition: E, config: { plugs: plugs(d.takes, d.roles) } },
    ...d.blocks.map((b): BlockInstance => (typeof b === 'string' ? { id: b, definition: b, config: {} } : { ...b, config: { ...b.config } })),
    { id: A, definition: A, config: { plugs: plugs(d.gives) } },
  ];
  let wf: Workflow = { ...emptyWorkflow(d.label), blocks };
  for (const [from, to, kind] of d.wires) {
    const problem = connectionProblem(wf, from, to, kind);
    if (problem) throw new Error(`Fertiger Workflow „${d.label}“: ${from} → ${to}: ${problem}`);
    wf = connect(wf, from, to, kind);
  }
  return wf;
}

/**
 * Put the fertigen Workflow `id` on the top level of `root` as a Workflow node without a kind, named by
 * it, every id free on every level. Not wired outside. Refused with the reason when it is not offered.
 */
export function addDefaultWorkflow(root: Workflow, id: string): { ok: true; workflow: Workflow; id: string } | { ok: false; reason: string } {
  const d = DEFAULT_WORKFLOWS.find((x) => x.id === id);
  if (!d) return { ok: false, reason: 'Diesen fertigen Workflow gibt es nicht.' };
  const blocked = defaultWorkflowBlocked(d);
  if (blocked) return { ok: false, reason: `„${d.label}“ ist noch nicht zu haben: ${blocked}` };
  const nodeId = nextInstanceIdIn(root, `wf-${d.id}`);
  const node: BlockInstance = { id: nodeId, definition: WORKFLOW_NODE_ID, label: d.label, config: {} };
  const inside = withIdsFreeIn({ ...root, blocks: [...root.blocks, node] }, defaultWorkflowInside(d)).workflow;
  return { ok: true, workflow: { ...root, blocks: [...root.blocks, { ...node, config: { workflow: inside } }] }, id: nodeId };
}
