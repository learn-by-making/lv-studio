/**
 * Small pure helpers the store actions and the demo loader share: putting a
 * block into a chain (wired by `connectionProblem()` only), proposing column
 * mappings from headings, and base64 for files kept in a project.
 */
import type { ColumnMapping } from '@lv-studio/lv-model';
import { OLD_LV_KINDS, type PhaseKey } from '@lv-studio/stapel';
import {
  addBlock,
  addWorkflowKindWired,
  blockById,
  blockOf,
  changeWorkflowAtPath,
  connect,
  connectionProblem,
  definitionOf,
  findBlock,
  INPUT_NODE_ID,
  inputKinds,
  isKindGraph,
  kindNodeOf,
  nextInstanceIdIn,
  OUTPUT_NODE_ID,
  outputKinds,
  renameBlockOnLevel,
  templateKindOf,
  type Workflow,
  type WorkflowKind,
  workflowAtPath,
} from '@lv-studio/workflow';

/**
 * The first instance of `definition` on any level (a block inside a Workflow node counts, 0058
 * D3 rest), added and wired on the top level when the chain has none.
 * The feeder is the last block that may connect into it, else it feeds the
 * first block that takes its output — never a wire `connectionProblem()` refuses.
 */
export function blockInsert(
  workflow: Workflow,
  definition: string,
): { workflow: Workflow; instanceId: string } {
  const there = blockOf(workflow, definition);
  if (there) return { workflow, instanceId: there.id };
  const { workflow: mit, instance } = addBlock(workflow, definition);
  let next = mit;
  if (definition in ONLY_FROM || definition in ONLY_AFTER || knownNeighbours(workflow, definition)) {
    // The module blocks of 0029 carry tagged payloads that only some blocks
    // read: wire them to those, in both directions, and to nothing else.
    for (const b of workflow.blocks) {
      if (
        (ONLY_FROM[definition] ?? []).includes(b.definition) ||
        (ONLY_AFTER[b.definition] ?? []).includes(definition)
      ) {
        next = connect(next, b.id, instance.id);
      }
      if (
        (ONLY_AFTER[definition] ?? []).includes(b.definition) ||
        (ONLY_FROM[b.definition] ?? []).includes(definition)
      ) {
        next = connect(next, instance.id, b.id);
      }
    }
    if (definition in ONLY_FROM || definition in ONLY_AFTER) {
      return { workflow: next, instanceId: instance.id };
    }
  }
  const feeder = [...workflow.blocks]
    .reverse()
    .find((b) => connectionProblem(next, b.id, instance.id) === null);
  if (feeder) next = connect(next, feeder.id, instance.id);
  else {
    const consumer = workflow.blocks.find(
      (b) => connectionProblem(next, instance.id, b.id) === null,
    );
    if (consumer) next = connect(next, instance.id, consumer.id);
  }
  return { workflow: next, instanceId: instance.id };
}

/**
 * Blocks no template of a workflow kind holds, by the workflow Fassung 2 draws them in. Everything
 * else goes where its template is (`templateKindOf`), else where its catalogue phase went
 * (`OLD_LV_KINDS`), else into Mengen.
 */
const KIND_OF_BLOCK: Readonly<Record<string, WorkflowKind>> = {
  bim: 'planning',
  einbauten: 'planning',
  'excel-tabelle': 'planning',
  'ifc-tabelle': 'planning',
  wandler: 'planning',
  'bim-pruefung': 'planning',
  modellvergleich: 'planning',
  informationsauswertung: 'planning',
  'plan-ansicht-pdf': 'planning',
  'ifc-ansicht': 'planning',
  list2lv: 'quantities',
  mengenfaecher: 'quantities',
  mengencheck: 'quantities',
  'mengen-aus-pdf': 'quantities',
  'assign-quantities': 'quantities',
  qualitaetspruefung: 'lv-assembly',
  produktcheck: 'lv-assembly',
  preisspiegel: 'output',
  'preisdatenbank-uebernehmen': 'output',
};

/** The workflow kind a block of `definition` belongs in, in the LV track's graph (`lvprojekt/4`). */
export function kindForBlock(definition: string): WorkflowKind {
  const phase = blockById(definition)?.phase as PhaseKey | undefined;
  return (
    KIND_OF_BLOCK[definition] ??
    templateKindOf(definition) ??
    (phase ? OLD_LV_KINDS[phase] : undefined) ??
    (phase === 'grundlagen' ? 'planning' : phase === 'vergabe' ? 'output' : 'quantities')
  );
}

/**
 * Inside a Workflow node: an input of the new block that nothing feeds comes from the node's
 * Eingang where that carries the kind, an output that nothing takes goes to its Ausgang where that
 * carries it. Every wire through `connect`, so `connectionProblem()` decides.
 */
function wiredToBoundary(level: Workflow, id: string): Workflow {
  const block = level.blocks.find((b) => b.id === id);
  const def = block ? definitionOf(block) : undefined;
  if (!def) return level;
  let next = level;
  const input = level.blocks.find((b) => b.definition === INPUT_NODE_ID);
  const output = level.blocks.find((b) => b.definition === OUTPUT_NODE_ID);
  for (const kind of inputKinds(def)) {
    if (input && !next.connections.some((c) => c.to === id && c.toPort === kind)) next = connect(next, input.id, id, kind);
  }
  for (const kind of outputKinds(def)) {
    if (output && !next.connections.some((c) => c.from === id && c.fromPort === kind)) next = connect(next, id, output.id, kind);
  }
  return next;
}

/**
 * `blockInsert` for the LV track's graph of workflow kinds: the first
 * block of `definition` on any level (inside `node` when given) is the one; else it is added inside
 * the node of its kind (`kindForBlock`, or `node`), with an id free on every level
 * (`nextInstanceIdIn`), wired on that level like `blockInsert` does and to the node's
 * Eingang and Ausgang. A missing node of the kind is added and wired by `KIND_WIRES`. A graph
 * without workflow kinds (a flat chain) gets `blockInsert`.
 */
export function blockInsertIn(
  root: Workflow,
  definition: string,
  options: { node?: string } = {},
): { workflow: Workflow; instanceId: string; node: string | null } {
  if (!options.node && !isKindGraph(root)) return { ...blockInsert(root, definition), node: null };
  const found = options.node
    ? findBlock(workflowAtPath(root, [options.node]), (b) => b.definition === definition)
    : findBlock(root, (b) => b.definition === definition);
  if (found) return { workflow: root, instanceId: found.block.id, node: options.node ?? found.path[0] ?? null };
  let workflow = root;
  let node = options.node ?? kindNodeOf(root, kindForBlock(definition))?.id;
  if (!node) {
    const added = addWorkflowKindWired(workflow, kindForBlock(definition));
    workflow = added.workflow;
    node = added.id;
    const inTemplate = blockOf(workflowAtPath(workflow, [node]), definition);
    if (inTemplate) return { workflow, instanceId: inTemplate.id, node };
  }
  const r = blockInsert(workflowAtPath(workflow, [node]), definition);
  const id = nextInstanceIdIn(workflow, definition);
  const inside = wiredToBoundary(renameBlockOnLevel(r.workflow, r.instanceId, id), id);
  return { workflow: changeWorkflowAtPath(workflow, [node], () => inside), instanceId: id, node };
}

/** Which blocks a module block of 0029 takes its input from … */
const ONLY_FROM: Record<string, readonly string[]> = {
  neutralisieren: ['herstellertexte', 'leitfabrikat-liste'],
  produktcheck: ['lv', 'leitfabrikat-liste'],
  'lv-vergleich': ['lv'],
  schaetzpreise: ['lv'],
  'preise-lesen': ['lv'],
  // Kern als Baukasten: the Positionsliste and the calculated positions.
  'assign-quantities': ['lv', 'flaechengewerke', 'list2lv', 'mengenfaecher'],
  kostenabgleich: ['lv', 'kostenberechnung-lesen'],
  'ava-rueckimport': ['lv'],
  preisspiegel: ['lv'],
  hinweistabelle: ['pdf-kommentare'],
  einarbeiten: ['hinweistabelle', 'lv'],
  // Round 3 (0040).
  'ifc-ansicht': ['bim-pruefung', 'informationsauswertung'],
  'lv-morph': ['lv'],
  'kostengruppen-din276': ['lv', 'kostenberechnung-lesen'],
  normverweise: ['lv'],
  'lv-qualitaet': ['lv', 'leitfabrikat-liste'],
  'weitere-formate': ['lv'],
};
/** … and which blocks its output goes to. */
const ONLY_AFTER: Record<string, readonly string[]> = {
  'kostenberechnung-lesen': ['kostenabgleich', 'kostengruppen-din276'],
  herstellertexte: ['neutralisieren'],
  'leitfabrikat-liste': ['neutralisieren', 'produktcheck', 'lv-qualitaet'],
  'uebernehmen-bewerten': ['lv'],
  'positionen-aus-datei': ['lv'],
  'pdf-kommentare': ['hinweistabelle'],
  // Round 3 (0040): proposals into the LV; files held, nothing wired.
  vorlagenbibliothek: ['lv'],
  baustelleneinrichtung: ['lv'],
  geruest: ['lv'],
  stundenlohn: ['lv'],
  'mengen-aus-pdf': ['list2lv'],
  grundlagenregister: [],
  'plan-ansicht-pdf': [],
  vergabeterminplan: [],
};

/** A block (e.g. `lv`) that a module block already in the chain wants as a neighbour. */
function knownNeighbours(workflow: Workflow, definition: string): boolean {
  return workflow.blocks.some(
    (b) =>
      (ONLY_FROM[b.definition] ?? []).includes(definition) ||
      (ONLY_AFTER[b.definition] ?? []).includes(definition),
  );
}

/** Wire `from` → `to` when both are there, not yet wired, and the connection is allowed. */
export function connectBlocks(workflow: Workflow, from: string, to: string): Workflow {
  if (workflow.connections.some((c) => c.from === from && c.to === to)) return workflow;
  if (!workflow.blocks.some((b) => b.id === from) || !workflow.blocks.some((b) => b.id === to)) {
    return workflow;
  }
  return connectionProblem(workflow, from, to) === null ? connect(workflow, from, to) : workflow;
}

export const DOOR_WORDS: Record<string, RegExp> = {
  id: /t(ü|ue)r.?(nr|nummer)|^nr\.?$|nummer|^id$/i,
  width: /breite|width/i,
  height: /h(ö|oe)he|height/i,
  roomFrom: /^von|from/i,
  roomTo: /^nach|^to\b|zu raum/i,
  type: /^typ|t(ü|ue)rtyp|^type/i,
  kind: /^art|kind/i,
  wallThickness: /wand(st(ä|ae)rke|dicke)/i,
  frame: /zarge/i,
};

export const FIXTURE_WORDS: Record<string, RegExp> = {
  id: /nr|nummer|^id$/i,
  kind: /^art|bezeichnung|kind/i,
  room: /raum|room/i,
  component: /bauteil|component/i,
  count: /anzahl|stk|count/i,
  area: /fl(ä|ae)che|area/i,
  note: /bemerkung|hinweis|note/i,
};

/**
 * A proposal from the headings, every match marked `low`: the planner confirms.
 * Only the room list has a real detector in `@lv-studio/import`.
 */
export function columnsProposal(
  header: readonly string[],
  fields: readonly string[],
  words: Record<string, RegExp>,
): ColumnMapping[] {
  const taken = new Set<string>();
  return header.map((column) => {
    const field = fields.find((f) => !taken.has(f) && words[f]?.test(column.trim()));
    if (field) taken.add(field);
    return { column, field: field ?? '', confidence: field ? ('low' as const) : ('none' as const) };
  });
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_VALUE = new Map([...B64].map((c, i) => [c, i]));

/** Base64 → bytes without `atob`/`Buffer`, so it runs the same in the browser and in Node. */
export function base64ToBytes(text: string): Uint8Array {
  const clean = text.replace(/[^A-Za-z0-9+/]/g, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let bits = 0;
  let value = 0;
  let n = 0;
  for (const c of clean) {
    value = (value << 6) | (B64_VALUE.get(c) ?? 0);
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[n++] = (value >> bits) & 0xff;
    }
  }
  return out.subarray(0, n);
}

/** Bytes → base64, the inverse of `base64ZuBytes`. */
export function bytesToBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] as number;
    const b = bytes[i + 1];
    const c = bytes[i + 2];
    const n = (a << 16) | ((b ?? 0) << 8) | (c ?? 0);
    out += B64[(n >> 18) & 63];
    out += B64[(n >> 12) & 63];
    out += b === undefined ? '=' : B64[(n >> 6) & 63];
    out += c === undefined ? '=' : B64[n & 63];
  }
  return out;
}
