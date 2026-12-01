import {
  addBlock,
  addWorkflowKind,
  applyProposal,
  connect,
  connectionProblem,
  emptyWorkflow,
  type PortKind,
  WORKFLOW_KINDS,
  type Workflow,
  type WorkflowKind,
} from '@lv-studio/workflow';
import type { OutputName, PhaseKey, ProjectTemplateKey } from './types.js';

/**
 * Projektvorlagen: which Spuren a new project gets, and how they are wired.
 *
 * From „LV-Studio 16 - Planung.md“ (Projektvorlagen, Vorschlag) and the scope
 * answers of 21 Oct (decision 0014): most Spuren are built now; Grundlagen
 * (with the Kostenberechnung) and Offene Punkte are project-wide, everything
 * else exists once per Gewerk.
 */
export interface ProjectTemplateDefinition {
  key: ProjectTemplateKey;
  label: string;
  description: string;
  /** Project-wide phases the project starts with. */
  project: PhaseKey[];
  /** Phases every Gewerk starts with. */
  trade: PhaseKey[];
  /** The starting workflow of a phase; phases not listed start empty. */
  workflow: Partial<Record<PhaseKey, () => Workflow>>;
  /** Extra Zuflüsse on top of the default rules. */
  extraInflows?: InflowRule[];
}

/** A wiring rule: the Spur of phase `von` hands `ausgang` to the Spur of phase `nach`. */
export interface InflowRule {
  from: PhaseKey;
  output: OutputName;
  to: PhaseKey;
}

/**
 * The default wiring (`lvprojekt/4`): Grundlagen hands rooms and the Kostenrahmen to
 * the LV-Erstellung, its LV goes to the Vergabe, the contract to the Abrechnung, and every phase
 * hands its hints to Offene Punkte. Rules apply within one Gewerk, or between a project-wide Spur
 * and every Gewerk's Spur. Between the workflows inside the LV-Erstellung data flows over wires
 * (`LV_CREATION_WIRES`), not over Zuflüsse.
 */
export const DEFAULT_INFLOWS: readonly InflowRule[] = [
  { from: 'grundlagen', output: 'raeume', to: 'lv-erstellung' },
  { from: 'grundlagen', output: 'kostenrahmen', to: 'lv-erstellung' },
  { from: 'lv-erstellung', output: 'lv', to: 'vergabe' },
  { from: 'vergabe', output: 'auftrag', to: 'bau' },
  ...(['grundlagen', 'lv-erstellung', 'vergabe', 'bau'] as const).map((from) => ({ from, output: 'hinweise', to: 'offen' as PhaseKey })),
];

/** The same rules under the name they had before. */
export const LV_CREATION_INFLOWS: readonly InflowRule[] = DEFAULT_INFLOWS;

/**
 * Build a chain from catalogue blocks. Every connection must pass
 * `connectionProblem()` — the one authority on what may connect — or this
 * throws: a template that cannot be built is a programming error, and the test
 * of every template catches it.
 */
export function chain(name: string, blocks: string[], wires: [string, string][]): Workflow {
  let wf: Workflow = emptyWorkflow(name);
  for (const definition of blocks) wf = addBlock(wf, definition).workflow;
  for (const [from, to] of wires) {
    const problem = connectionProblem(wf, from, to);
    if (problem) throw new Error(`Vorlage „${name}“: ${from} → ${to}: ${problem}`);
    wf = connect(wf, from, to);
  }
  return wf;
}

/**
 * The Vergabe of a Gewerk (0058): the Preisspiegel over the offers. It reads the Spur's LV,
 * which arrives from the LV-Erstellung through the Zufluss `lv`; the Auftrags-LV is chosen on its
 * page and handed on as `auftrag`.
 */
const award = () => chain('Vergabe', ['preisspiegel'], []);

/**
 * The starting workflows every template shares (0058). The Bau workflow has none: the
 * Abrechnung works on the Spur's own state (contract, Aufmaße, Nachträge, Rechnungen), not on a chain.
 */
const SHARED_WORKFLOWS: Partial<Record<PhaseKey, () => Workflow>> = { vergabe: award };

/**
 * The project templates (`lvprojekt/4`): every Gewerk starts with one LV-Erstellung whose graph
 * holds the workflows of a new project (`lvCreationWorkflow`); the templates differ in their
 * description, the BIM one also in the Zufluss of the model. The leer one starts the LV-Erstellung
 * empty.
 */
export const PROJECT_TEMPLATES: readonly ProjectTemplateDefinition[] = [
  {
    key: 'bim',
    label: 'BIM-Projekt',
    description:
      'IFC als Mengenquelle, Mengencheck gegen das Raumbuch, Gewerke aus den IFC-Klassen.',
    project: ['grundlagen', 'offen'],
    trade: ['lv-erstellung'],
    workflow: { 'lv-erstellung': () => lvCreationWorkflow() },
    extraInflows: [{ from: 'grundlagen', output: 'modell', to: 'lv-erstellung' }],
  },
  {
    key: '2d',
    label: '2D-Projekt',
    description: 'Raumliste und Pläne, Mengen aus Listen und PDF-Aufmaß.',
    project: ['grundlagen', 'offen'],
    trade: ['lv-erstellung'],
    workflow: { 'lv-erstellung': () => lvCreationWorkflow() },
  },
  {
    key: 'vorlagen',
    label: 'Vorlagen-Projekt',
    description: 'Start aus Büro- oder Fremd-LVs, Schwerpunkt Vergleich und Gliederung.',
    project: ['grundlagen', 'offen'],
    trade: ['lv-erstellung'],
    workflow: { 'lv-erstellung': () => lvCreationWorkflow() },
  },
  {
    key: 'ava-rueckimport',
    label: 'AVA-Rückimport',
    description:
      'Export X83, Rückimport X84/X86, Abgleich gegen das eigene LV. Was zurückkommt, wird je Datei beim Import gewählt.',
    project: ['grundlagen', 'offen'],
    trade: ['lv-erstellung'],
    workflow: { 'lv-erstellung': () => lvCreationWorkflow() },
  },
  {
    key: 'leer',
    label: 'Leeres Projekt',
    description: 'Je Gewerk eine leere LV-Erstellung, dazu Offene Punkte.',
    project: ['offen'],
    trade: ['lv-erstellung'],
    workflow: {},
  },
];

/** The wires between the workflows a new project starts with (Fassung 2). No MZU: bottom-up first. */
export const LV_CREATION_WIRES: readonly { from: WorkflowKind; to: WorkflowKind; kind: PortKind }[] = [
  { from: 'planning', to: 'quantities', kind: 'rooms' },
  { from: 'planning', to: 'quantities', kind: 'list' },
  { from: 'positions', to: 'lv-assembly', kind: 'positions' },
  { from: 'quantities', to: 'lv-assembly', kind: 'positions' },
  { from: 'texts', to: 'lv-assembly', kind: 'text' },
  { from: 'lv-assembly', to: 'prices', kind: 'lv' },
  { from: 'lv-assembly', to: 'output', kind: 'lv' },
];

/**
 * The graph of a new Gewerk's LV-Erstellung: a Workflow node for each kind with `inNewProject`,
 * in the order of Fassung 2 (the tab order), wired by `LV_CREATION_WIRES` through
 * `applyProposal` — every wire checked by `connectionProblem()`, or this throws. The starting
 * graph of every template but the leer one.
 */
export function lvCreationWorkflow(name = 'LV-Erstellung'): Workflow {
  let wf: Workflow = emptyWorkflow(name);
  const ids = new Map<WorkflowKind, string>();
  for (const k of WORKFLOW_KINDS.filter((x) => x.inNewProject)) {
    const r = addWorkflowKind(wf, k.kind);
    wf = r.workflow;
    ids.set(k.kind, r.id);
  }
  for (const w of LV_CREATION_WIRES) {
    const r = applyProposal(wf, { from: ids.get(w.from) as string, to: ids.get(w.to) as string, kind: w.kind });
    if (!r.ok) throw new Error(`LV-Erstellung: ${w.from} → ${w.to} (${w.kind}): ${r.reason}`);
    wf = r.workflow;
  }
  return wf;
}

export function projectTemplate(key: ProjectTemplateKey): ProjectTemplateDefinition {
  const found = PROJECT_TEMPLATES.find((v) => v.key === key);
  if (!found) throw new Error(`Unbekannte Projektvorlage „${key}“.`);
  return found;
}

/** The starting workflow of a phase in a template; an empty one where no blocks exist. */
export function startWorkflow(template: ProjectTemplateKey, phase: PhaseKey, name: string): Workflow {
  const make = projectTemplate(template).workflow[phase] ?? SHARED_WORKFLOWS[phase];
  return make ? { ...make(), name } : emptyWorkflow(name);
}

export function inflowRules(template: ProjectTemplateKey): InflowRule[] {
  return [...DEFAULT_INFLOWS, ...(projectTemplate(template).extraInflows ?? [])];
}
