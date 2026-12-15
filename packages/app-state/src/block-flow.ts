/**
 * What flows through one block, read for its page (NE7, „one rule for every block's page“): what arrived
 * at each of its inputs, and what goes out at each of its outputs in the form the next block gets it.
 *
 * Nothing runs here and nothing is derived beside the authorities: the ports are `definitionOf` with
 * `inputKinds`/`outputKinds`, what arrived is `arrivedAt` (the values the last run carried along the
 * wires) plus the files of the Ablage an IN plug hands on (`readPlugs`), what goes out is the run
 * report's bundle of the block, and a table is `tableOf` (the same columns the result files write).
 *
 * The form follows the Datenart, never the block: a Liste is a table, Positionen are proposals with
 * their source, an LV is the grid, Befunde are a list, a Text is its text, a Dokument its files; every
 * other Datenart is a table. **Missing is never zero:** an output whose block got nothing at any input
 * is `eingang-fehlt`, not an empty result; a block that did not run says why (`nicht-gelaufen`), and
 * before any run `kein-lauf`. Only a block that got something and gave nothing is `leer`.
 */
import type { Title } from '@lv-studio/lv-model';
import type { Position } from '@lv-studio/lv-model';
import {
  type BlockInstance,
  type Bundle,
  definitionOf,
  INPUT_NODE_ID,
  inputKinds,
  outputKinds,
  PORT_NAME,
  type PlugRole,
  plugRoleOf,
  type PortKind,
  readPlugs,
  type RunReport,
  type Workflow,
  workflowAtPath,
} from '@lv-studio/workflow';
import { arrivedAt } from './arrived.js';
import { type ResultTable, tableOf } from './result-files.js';

/** How the values of a Datenart are shown: the form the next block gets them in. */
export type FlowForm = 'liste' | 'positionen' | 'lv' | 'befunde' | 'text' | 'datei' | 'tabelle';

/** The form of each Datenart (by port kind, not by block). */
export const FLOW_FORM: Readonly<Record<PortKind, FlowForm>> = {
  list: 'liste',
  positions: 'positionen',
  lv: 'lv',
  findings: 'befunde',
  text: 'text',
  pdf: 'datei',
  model: 'datei',
  termine: 'datei',
  prices: 'tabelle',
  notes: 'tabelle',
};

/** One thing that arrived at an input, said in one line: its name and how much of it. */
export interface ArrivedItem {
  form: FlowForm | 'ablage';
  /** Its name (a Liste's, an LV's, a file's), or null where it has none. */
  name: string | null;
  /** How many rows, positions, findings, texts; null where counting says nothing (a file). */
  count: number | null;
  /** NE14: the Rolle of the plug of IN it came from (Ausschreibung, Angebot …), where it has one. */
  role?: PlugRole;
}

/**
 * An input of the block. `kein-kabel`: nothing is wired to it. `kein-lauf`: wired, but no run yet (a
 * file of the Ablage on the wire is named all the same). `leer`: the last run brought nothing.
 */
export interface FlowInput {
  port: PortKind;
  name: string;
  state: 'kein-kabel' | 'kein-lauf' | 'leer' | 'angekommen';
  items: readonly ArrivedItem[];
}

/** One proposal as it goes out: its text, its quantity (null when it has none) and its source. */
export interface FlowProposal {
  key: string;
  title: string;
  shortText: string;
  quantity: number | null;
  unit: string;
  /** The calculation path in words. */
  formula: string;
  /** How many rows (rooms, doors …) the quantity rests on. */
  rows: number;
  addOn: boolean;
}

export interface FlowFinding {
  severity: string;
  text: string;
  hint: string;
  oz: string;
}

/** What goes out at one output, in its form. */
export interface FlowOutput {
  port: PortKind;
  name: string;
  form: FlowForm;
  state: 'kein-lauf' | 'nicht-gelaufen' | 'eingang-fehlt' | 'leer' | 'werte';
  /** Why it did not run (the run's words), for `nicht-gelaufen`. */
  reason?: string;
  tables: readonly ResultTable[];
  proposals: readonly FlowProposal[];
  lvs: readonly { name: string; titles: readonly Title[]; positions: readonly Position[] }[];
  findings: readonly FlowFinding[];
  texts: readonly { title: string | null; text: string }[];
  files: readonly string[];
}

export interface BlockFlow {
  /** The block's definition id, null when the report id names no block. */
  definition: string | null;
  inputs: readonly FlowInput[];
  outputs: readonly FlowOutput[];
  /** At least one input exists and nothing arrived at any of them in the last run. */
  nothingArrived: boolean;
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

function split(rid: string): { path: string[]; id: string } {
  const parts = rid.split('/');
  return { path: parts.slice(0, -1), id: parts.at(-1) ?? '' };
}

function blockOf(root: Workflow, rid: string): { level: Workflow; block: BlockInstance } | null {
  const { path, id } = split(rid);
  const level = workflowAtPath(root, path);
  const block = level.blocks.find((b) => b.id === id);
  return block ? { level, block } : null;
}

function isLv(v: unknown): v is { titles: Title[]; positions: Position[]; name?: unknown } {
  return isRecord(v) && Array.isArray(v.titles) && Array.isArray(v.positions);
}

/** The findings a value carries: a list of findings, or a report with `findings` (or its first list of them). */
function findingsIn(v: unknown): FlowFinding[] {
  const list = Array.isArray(v) ? v : isRecord(v) && Array.isArray(v.findings) ? v.findings : [];
  return list
    .filter((f): f is Record<string, unknown> => isRecord(f) && typeof f.text === 'string')
    .map((f) => ({
      severity: typeof f.severity === 'string' ? f.severity : '',
      text: String(f.text),
      hint: typeof f.hint === 'string' ? f.hint : '',
      oz:
        isRecord(f.at) && typeof f.at.oz === 'string'
          ? f.at.oz
          : typeof f.oz === 'string'
            ? f.oz
            : '',
    }));
}

function proposalsIn(v: unknown): FlowProposal[] {
  if (!isRecord(v) || !Array.isArray(v.proposals)) return [];
  return v.proposals.filter(isRecord).map((p) => ({
    key: String(p.key ?? ''),
    title: String(p.titleName ?? p.titleKey ?? ''),
    shortText: String(p.shortText ?? ''),
    quantity: p.mengeFehlt === true || typeof p.quantity !== 'number' ? null : p.quantity,
    unit: String(p.unit ?? ''),
    formula: String(p.formula ?? ''),
    rows: Array.isArray(p.contributions) ? p.contributions.length : 0,
    addOn: p.positionsart === 'zulage',
  }));
}

/** The text a value carries: a string, a `text`, or what a neutralisation wrote. */
function textOf(v: unknown): { title: string | null; text: string } | null {
  if (typeof v === 'string') return { title: null, text: v };
  if (!isRecord(v)) return null;
  const title =
    typeof v.quelle === 'string' ? v.quelle : typeof v.titel === 'string' ? v.titel : null;
  if (typeof v.text === 'string') return { title, text: v.text };
  const n = v.neutralisierung;
  if (isRecord(n) && typeof n.text === 'string') return { title, text: n.text };
  return null;
}

/** The file a value was read from (`datei`, a GAEB file read at IN), or null. */
function datei(v: unknown): string | null {
  return isRecord(v) && typeof v.datei === 'string' && v.datei.trim() !== '' ? v.datei : null;
}

function fileName(v: unknown): string | null {
  return isRecord(v) && typeof v.name === 'string' && v.name.trim() !== '' ? v.name : null;
}

/** One line for a value that arrived, with the Rolle it carries from IN (NE14). */
function itemOf(port: PortKind, v: unknown): ArrivedItem {
  const item = plainItemOf(port, v);
  const role = plugRoleOf(v);
  return role ? { ...item, role } : item;
}

function plainItemOf(port: PortKind, v: unknown): ArrivedItem {
  const form = FLOW_FORM[port];
  if (isRecord(v) && v.kind === 'liste') {
    const t = tableOf(v, port);
    return { form: 'liste', name: fileName(v), count: t ? t.table.rows.length : null };
  }
  if (isLv(v))
    return {
      form: 'lv',
      // A GAEB file read at IN names its file (`datei`).
      name: fileName(v) ?? datei(v),
      count: v.positions.filter((p) => !p.flags?.isRemoved).length,
    };
  if (isRecord(v) && Array.isArray(v.proposals))
    return { form: 'positionen', name: null, count: v.proposals.length };
  const findings = findingsIn(v);
  if (findings.length > 0 || form === 'befunde')
    return { form: 'befunde', name: null, count: findings.length };
  if (form === 'text') return { form, name: textOf(v)?.title ?? null, count: null };
  if (form === 'datei') return { form, name: fileName(v), count: null };
  const t = tableOf(v, port);
  // A block's report names the file it read (`datei`: the prices of an offer, NE14).
  return { form, name: fileName(v) ?? datei(v), count: t ? t.table.rows.length : null };
}

/** The files of the Ablage an IN plug hands on along the wires of `port` into the block. */
function ablageInto(level: Workflow, id: string, port: PortKind): ArrivedItem[] {
  return level.connections
    .filter((c) => c.to === id && c.toPort === port)
    .flatMap((c) => {
      const from = level.blocks.find((b) => b.id === c.from);
      if (from?.definition !== INPUT_NODE_ID) return [];
      const plugs = readPlugs(from.config);
      const held =
        c.plug === undefined
          ? plugs.filter((p) => p.kind === port && p.source)
          : [plugs[c.plug]].filter((p) => p?.source);
      return held.flatMap((p) =>
        p?.source ? [{ form: 'ablage' as const, name: p.source.file, count: null, ...(p.role ? { role: p.role } : {}) }] : [],
      );
    });
}

function emptyOutput(
  port: PortKind,
  name: string,
  state: FlowOutput['state'],
  reason?: string,
): FlowOutput {
  return {
    port,
    name,
    form: FLOW_FORM[port],
    state,
    ...(reason ? { reason } : {}),
    tables: [],
    proposals: [],
    lvs: [],
    findings: [],
    texts: [],
    files: [],
  };
}

function outputOf(port: PortKind, name: string, values: readonly unknown[]): FlowOutput {
  const form = FLOW_FORM[port];
  const out = emptyOutput(port, name, 'werte');
  const tables: ResultTable[] = [];
  const proposals: FlowProposal[] = [];
  const lvs: { name: string; titles: readonly Title[]; positions: readonly Position[] }[] = [];
  const findings: FlowFinding[] = [];
  const texts: { title: string | null; text: string }[] = [];
  const files: string[] = [];
  for (const v of values) {
    if (form === 'lv' && isLv(v))
      lvs.push({ name: fileName(v) ?? name, titles: v.titles, positions: v.positions });
    else if (form === 'positionen' && isRecord(v) && Array.isArray(v.proposals))
      proposals.push(...proposalsIn(v));
    else if (form === 'befunde') findings.push(...findingsIn(v));
    else if (form === 'text' && textOf(v))
      texts.push(textOf(v) as { title: string | null; text: string });
    else if (form === 'datei' && fileName(v) && !tableOf(v, port))
      files.push(fileName(v) as string);
    else {
      const t = tableOf(v, port);
      if (t) tables.push(t.table);
      else if (fileName(v)) files.push(fileName(v) as string);
    }
  }
  return { ...out, tables, proposals, lvs, findings, texts, files };
}

/**
 * The flow of the block at report id `rid` (`wf-x/id`) in the last run. `report` null: no run yet.
 * The inputs and outputs are the instance's (`definitionOf`): a block's connectable file input counts.
 */
export function blockFlowOf(
  root: Workflow,
  report: RunReport | null | undefined,
  rid: string,
): BlockFlow {
  const found = blockOf(root, rid);
  const def = found ? definitionOf(found.block) : undefined;
  if (!found || !def) return { definition: null, inputs: [], outputs: [], nothingArrived: false };
  const { level, block } = found;
  const arrived: Bundle = report ? arrivedAt(root, report.outputs, rid) : {};
  const inputs = inputKinds(def).map((port): FlowInput => {
    const name = def.inputLabels?.[port] ?? PORT_NAME[port];
    const wired = level.connections.some((c) => c.to === block.id && c.toPort === port);
    const values = arrived[port] ?? [];
    // The files IN hands on are named too when a wire from another block brings values as well (NE8.4: the
    // project's LV and a GAEB file of the Ablage into „LV-Vergleich“); the run's values do not carry IN's files.
    const named = new Set(values.map((v) => fileName(v) ?? (isRecord(v) && typeof v.datei === 'string' ? v.datei : null)));
    const items = [
      ...values.map((v) => itemOf(port, v)),
      ...ablageInto(level, block.id, port).filter((a) => !named.has(a.name)),
    ];
    const state = !wired
      ? 'kein-kabel'
      : values.length > 0
        ? 'angekommen'
        : !report
          ? 'kein-lauf'
          : items.length > 0
            ? 'angekommen'
            : 'leer';
    return { port, name, state, items };
  });
  const nothingArrived = inputs.length > 0 && inputs.every((i) => i.state !== 'angekommen');
  const bundle = report?.outputs.get(rid);
  const skipped = report?.skipped.find((s) => s.id === rid);
  const outputs = outputKinds(def).map((port): FlowOutput => {
    const name = def.outputLabels?.[port] ?? PORT_NAME[port];
    if (!report) return emptyOutput(port, name, 'kein-lauf');
    if (!bundle)
      return nothingArrived
        ? emptyOutput(port, name, 'eingang-fehlt', skipped?.reason)
        : emptyOutput(port, name, 'nicht-gelaufen', skipped?.reason);
    const values = bundle[port] ?? [];
    if (values.length === 0)
      return emptyOutput(port, name, nothingArrived ? 'eingang-fehlt' : 'leer');
    return outputOf(port, name, values);
  });
  return { definition: def.id, inputs, outputs, nothingArrived };
}
