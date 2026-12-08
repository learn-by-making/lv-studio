import {
  addPorts,
  applyProposal,
  type BlockInstance,
  connect,
  connectionProblem,
  definitionOf,
  inputKinds,
  mainLvBlock,
  nextInstanceIdIn,
  OUTPUT_NODE_ID,
  INPUT_NODE_ID,
  WORKFLOW_NODE_ID,
  withIdsFreeIn,
  type Workflow,
  readWorkflow,
} from '@lv-studio/workflow';
import { contentNamesToEnglish } from './format-names.js';
import { OLD_LV_KINDS, PROCESS_PHASE_OF, phaseIndex, phaseOf } from './phases.js';
import type { CarriedContent, PhaseKey } from './types.js';

/**
 * The format step `lvprojekt/3 → /4`: per Gewerk the workflows of the old LV kinds
 * (Produkte, Vorlagen, Mengen & Preise, Texte, Übergeordnet, Export, Lese-LV) become **one** LV
 * track (`lv-erstellung`) whose graph holds one Workflow node per old workflow.
 *
 * Nothing is dropped: what cannot be merged is kept in `Track.carried` and named in an open item.
 * The step runs on the raw file (after `/2 → /3`, before `validate()`), with each content lifted
 * to the gbn/18 names first, so it compares like with like. It reads no clock: what it writes into
 * the log is stamped with the stack's `changed`.
 *
 * Merged are the old-kind workflows that stand in the phase LV-Erstellung. One that the planner
 * put into another phase stays its own track; the log says so. This step reads the phase as an
 * `lvprojekt/3` file stored it (`phaseId`, else the kind's): the next steps put such a workflow back
 * into the Ausschreibung (`lvstudio/5 → /6`), where an old LV kind belongs always.
 */

type Raw = Record<string, unknown>;

const isRecord = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v);
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
const asList = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const WHO = 'LV-Studio';

/** What the step did, for tests and the log. */
export interface MergeReport {
  merged: { trade: string; track: string; from: string[] }[];
  kept: { track: string; reason: string }[];
}

interface Group {
  trade: string;
  tracks: Raw[];
}

/** The tracks of one Gewerk that are merged: old LV kinds in the phase LV-Erstellung, in data-flow order. */
function groups(tracks: Raw[]): { groups: Group[]; kept: Raw[] } {
  const byTrade = new Map<string, Raw[]>();
  const kept: Raw[] = [];
  for (const t of tracks) {
    const phase = t.phase as PhaseKey;
    if (typeof t.trade !== 'string' || OLD_LV_KINDS[phase] === undefined) continue;
    const stored = typeof t.phaseId === 'string' ? t.phaseId : PROCESS_PHASE_OF[phase];
    if (stored !== 'lv-erstellung') {
      kept.push(t);
      continue;
    }
    byTrade.set(t.trade, [...(byTrade.get(t.trade) ?? []), t]);
  }
  const out = [...byTrade.entries()].map(([trade, list]) => ({
    trade,
    // Stable: the file order within one kind (a second Mengen workflow after the first).
    tracks: list.map((t, i) => ({ t, i })).sort((a, b) => phaseIndex(a.t.phase as PhaseKey) - phaseIndex(b.t.phase as PhaseKey) || a.i - b.i).map((x) => x.t),
  }));
  return { groups: out, kept };
}

/* ---------- the graph ---------- */

interface Built {
  workflow: Workflow;
  /** Old track id → its node id. */
  nodeOf: Map<string, string>;
  /** Old track id → the block ids renamed inside its node. */
  idsOf: Map<string, Map<string, string>>;
}

function graphOf(name: string, id: string, tracks: Raw[]): Built {
  let root: Workflow = { id, name, blocks: [], connections: [] };
  const nodeOf = new Map<string, string>();
  const idsOf = new Map<string, Map<string, string>>();
  for (const t of tracks) {
    const kind = OLD_LV_KINDS[t.phase as PhaseKey];
    // Read under today's names and with ports (`readWorkflow`), so the wires below can be checked.
    const inner = readWorkflow((isRecord(t.workflow) ? t.workflow : { blocks: [], connections: [] }) as unknown as Workflow);
    const nodeId = nextInstanceIdIn(root, `wf-${kind}`);
    const placeholder: BlockInstance = { id: nodeId, definition: WORKFLOW_NODE_ID, config: {} };
    const free = withIdsFreeIn({ ...root, blocks: [...root.blocks, placeholder] }, inner);
    const node: BlockInstance = {
      id: nodeId,
      definition: WORKFLOW_NODE_ID,
      label: typeof t.name === 'string' ? t.name : phaseOf(t.phase as PhaseKey).label,
      config: { kind, workflow: free.workflow },
    };
    root = { ...root, blocks: [...root.blocks, node] };
    nodeOf.set(t.id as string, nodeId);
    idsOf.set(t.id as string, free.ids);
  }
  return { workflow: root, nodeOf, idsOf };
}

function nodeInside(root: Workflow, nodeId: string): Workflow {
  return (root.blocks.find((b) => b.id === nodeId)?.config.workflow ?? { blocks: [], connections: [] }) as Workflow;
}

function withInside(root: Workflow, nodeId: string, inside: Workflow): Workflow {
  return { ...root, blocks: root.blocks.map((b) => (b.id === nodeId ? { ...b, config: { ...b.config, workflow: inside } } : b)) };
}

/**
 * An `lv` Zufluss between two merged workflows becomes a wire: an Ausgang LV in the source node fed
 * by its main LV block, an Eingang LV in the target node wired to each block there that takes an LV
 * and has none yet, and the wire between the two nodes. False when it cannot be made.
 */
/** `inside` with an LV port on its Eingang or Ausgang; a new boundary block gets an id free in all of `root`. */
function withLvPort(root: Workflow, inside: Workflow, definition: typeof INPUT_NODE_ID | typeof OUTPUT_NODE_ID): Workflow {
  if (!inside.blocks.some((b) => b.definition === definition)) {
    const id = nextInstanceIdIn(root, definition);
    return { ...inside, blocks: [...inside.blocks, { id, definition, config: { plugs: [{ kind: 'lv' }] } }] };
  }
  const r = addPorts(inside, definition === INPUT_NODE_ID ? 'eingang' : 'ausgang', 'lv');
  return r.ok ? r.workflow : inside;
}

function lvWire(root: Workflow, from: string, to: string): Workflow | null {
  let source = nodeInside(root, from);
  const main = mainLvBlock(source);
  if (!main || main.path.length > 0) return null;
  source = withLvPort(root, source, OUTPUT_NODE_ID);
  const ausgang = source.blocks.find((b) => b.definition === OUTPUT_NODE_ID)?.id ?? OUTPUT_NODE_ID;
  if (!source.connections.some((c) => c.from === main.block.id && c.to === ausgang)) {
    if (connectionProblem(source, main.block.id, ausgang, 'lv') !== null) return null;
    source = connect(source, main.block.id, ausgang, 'lv');
  }
  let target = nodeInside(root, to);
  const takers = target.blocks.filter((b) => {
    const def = definitionOf(b);
    if (!def || b.definition === OUTPUT_NODE_ID || b.definition === INPUT_NODE_ID) return false;
    return inputKinds(def).includes('lv') && !target.connections.some((c) => c.to === b.id && c.toPort === 'lv');
  });
  target = withLvPort(withInside(root, from, source), target, INPUT_NODE_ID);
  const eingang = target.blocks.find((b) => b.definition === INPUT_NODE_ID)?.id ?? INPUT_NODE_ID;
  for (const b of takers) {
    if (connectionProblem(target, eingang, b.id, 'lv') === null) target = connect(target, eingang, b.id, 'lv');
  }
  const r = applyProposal(withInside(withInside(root, from, source), to, target), { from, to, kind: 'lv' });
  return r.ok ? r.workflow : null;
}

/* ---------- the content ---------- */

/** `content.workState.blockFiles` with its keys renamed like the blocks (the only key inside a content stapel touches). */
function renameBlockFiles(content: unknown, ids: Map<string, string>): unknown {
  if (ids.size === 0 || !isRecord(content) || !isRecord(content.workState) || !isRecord(content.workState.blockFiles)) return content;
  const files = Object.fromEntries(Object.entries(content.workState.blockFiles).map(([k, v]) => [ids.get(k) ?? k, v]));
  return { ...content, workState: { ...content.workState, blockFiles: files } };
}

const isGbn18 = (c: unknown): c is Raw => isRecord(c) && c.schemaVersion === 'gbn/18';

/** Merge `other` into `base`; what does not fit comes back as `rest` (empty: everything merged). */
function mergeContent(base: Raw, other: Raw): { content: Raw; rest: Raw } {
  const out: Raw = { ...base };
  const rest: Raw = {};
  // Positions: one with a key the base has is the base's; the others are kept aside, not added —
  // adding them would change the LV without anybody having decided it.
  const keys = new Set(asList(base.positions).map((p) => (isRecord(p) ? p.key : undefined)));
  const foreign = asList(other.positions).filter((p) => !(isRecord(p) && keys.has(p.key)));
  if (foreign.length > 0) rest.positions = foreign;
  // workState: a key the base lacks is taken; the files per block are merged per block.
  const ws: Raw = isRecord(base.workState) ? { ...base.workState } : {};
  const wsRest: Raw = {};
  for (const [k, v] of Object.entries(isRecord(other.workState) ? other.workState : {})) {
    if (k === 'blockFiles' && isRecord(v)) {
      const files: Raw = isRecord(ws.blockFiles) ? { ...ws.blockFiles } : {};
      const filesRest: Raw = {};
      for (const [id, f] of Object.entries(v)) {
        if (!(id in files)) files[id] = f;
        else if (!same(files[id], f)) filesRest[id] = f;
      }
      ws.blockFiles = files;
      if (Object.keys(filesRest).length > 0) wsRest.blockFiles = filesRest;
      continue;
    }
    if (!(k in ws)) ws[k] = v;
    else if (!same(ws[k], v)) wsRest[k] = v;
  }
  out.workState = ws;
  if (Object.keys(wsRest).length > 0) rest.workState = wsRest;
  // info and settings: per key, as the workState.
  for (const field of ['info', 'settings'] as const) {
    const mine: Raw = isRecord(base[field]) ? { ...(base[field] as Raw) } : {};
    const theirs = isRecord(other[field]) ? (other[field] as Raw) : {};
    const left: Raw = {};
    for (const [k, v] of Object.entries(theirs)) {
      if (!(k in mine)) mine[k] = v;
      else if (!same(mine[k], v)) left[k] = v;
    }
    out[field] = mine;
    if (Object.keys(left).length > 0) rest[field] = left;
  }
  // The building: taken when the base has none, else kept aside when it differs.
  for (const field of ['rooms', 'openings', 'fixtures'] as const) {
    const theirs = asList(other[field]);
    if (theirs.length === 0) continue;
    if (asList(base[field]).length === 0) out[field] = theirs;
    else if (!same(base[field], theirs)) rest[field] = theirs;
  }
  // Files consumed and produced: the union by id.
  for (const field of ['inputs', 'outputs'] as const) {
    const mine = asList(base[field]);
    const ids = new Set(mine.map((x) => (isRecord(x) ? x.id : undefined)));
    out[field] = [...mine, ...asList(other[field]).filter((x) => !(isRecord(x) && ids.has(x.id)))];
  }
  // The log: both, in time order, numbered again.
  const log = [...asList(base.log), ...asList(other.log)]
    .filter(isRecord)
    .map((e, i) => ({ e, i }))
    .sort((a, b) => String(a.e.ts ?? '').localeCompare(String(b.e.ts ?? '')) || a.i - b.i)
    .map((x, i) => ({ ...x.e, id: i + 1 }));
  out.log = log;
  return { content: out, rest };
}

/** The parts of a kept-aside content, in words. */
function restWords(rest: Raw): string {
  const words: string[] = [];
  if (rest.positions) words.push(`${asList(rest.positions).length} Position(en) ohne Gegenstück`);
  if (isRecord(rest.workState)) words.push(`Arbeitsstand (${Object.keys(rest.workState).join(', ')})`);
  if (rest.info) words.push('Projektangaben');
  if (rest.settings) words.push('Einstellungen');
  for (const f of ['rooms', 'openings', 'fixtures'] as const) if (rest[f]) words.push({ rooms: 'Räume', openings: 'Öffnungen', fixtures: 'Einbauten' }[f]);
  if (rest.whole) words.push('der ganze Inhalt (älteres Format)');
  return words.join(', ');
}

/* ---------- the step ---------- */

/** Re-key a track id, else keep it. */
const rekey = (id: unknown, to: Map<string, string>) => (typeof id === 'string' ? (to.get(id) ?? id) : id);

/**
 * `lvprojekt/3 → /4`: merge each Gewerk's old LV workflows into one LV track. `raw` is a stack under
 * the `/3` names; the result is one under the `/4` structure, still unvalidated.
 */
export function mergeLvTracks(raw: Raw): Raw {
  return mergeLvTracksWithReport(raw).stack;
}

export function mergeLvTracksWithReport(raw: Raw): { stack: Raw; report: MergeReport } {
  const report: MergeReport = { merged: [], kept: [] };
  const at = typeof raw.changed === 'string' ? raw.changed : '';
  const allTracks = asList(raw.tracks).filter(isRecord);
  const { groups: found, kept } = groups(allTracks);
  const log: Raw[] = [...asList(raw.log).filter(isRecord)];
  const say = (what: string, track?: string) => log.push({ at, who: WHO, what, ...(track ? { track } : {}) });
  for (const t of kept) {
    const reason = `steht in der Phase „${String(t.phaseId)}“, nicht in der LV-Erstellung, und bleibt ein eigener Workflow`;
    report.kept.push({ track: t.id as string, reason });
    say(`Umwandlung lvprojekt/4: „${String(t.name)}“ ${reason}.`, t.id as string);
  }
  if (found.length === 0) return { stack: { ...raw, log, format: 'lvprojekt/4' }, report };

  const trades = asList(raw.trades).filter(isRecord);
  let tracks = allTracks;
  let inflows = asList(raw.inflows).filter(isRecord);
  let outputs = asList(raw.outputs).filter(isRecord);
  let openItems = asList(raw.openItems).filter(isRecord);
  let snapshots = asList(raw.snapshots).filter(isRecord);
  let hints = asList(raw.hints).filter(isRecord);
  const memory: Raw = isRecord(raw.moduleMemory) ? { ...raw.moduleMemory } : {};
  let nr = openItems.reduce((n, p) => Math.max(n, typeof p.nr === 'number' ? p.nr : 0), 0);
  const item = (track: string, topic: string, source: string): Raw => {
    nr += 1;
    return { id: `p${nr}`, nr, kind: 'hinweis', topic, track, by: WHO, at, done: false, source };
  };

  for (const g of found) {
    const base = g.tracks.find((t) => t.phase === 'mengen') ?? (g.tracks[0] as Raw);
    const newId = base.id as string;
    const oldIds = g.tracks.map((t) => t.id as string);
    const to = new Map(oldIds.map((id) => [id, newId]));
    const tradeName = (trades.find((x) => x.id === g.trade)?.name as string | undefined) ?? g.trade;
    const built = graphOf(`LV-Erstellung · ${tradeName}`, newId, g.tracks);
    let workflow = built.workflow;
    const newItems: Raw[] = [];

    // Zuflüsse between the merged workflows: LV becomes a wire, the rest an open item.
    const internal = inflows.filter((z) => oldIds.includes((z.from as Raw)?.track as string) && oldIds.includes((z.to as Raw)?.track as string));
    const unwired: string[] = [];
    for (const z of internal) {
      const fromId = (z.from as Raw).track as string;
      const toId = (z.to as Raw).track as string;
      const output = String((z.from as Raw).output);
      const a = built.nodeOf.get(fromId) as string;
      const b = built.nodeOf.get(toId) as string;
      const wired = output === 'lv' ? lvWire(workflow, a, b) : null;
      if (wired) workflow = wired;
      else unwired.push(`${tracks.find((t) => t.id === fromId)?.name ?? fromId} → ${tracks.find((t) => t.id === toId)?.name ?? toId} (${output})`);
    }
    if (unwired.length > 0) {
      newItems.push(
        item(
          newId,
          `Weitergaben zwischen den Workflows der LV-Erstellung sind keine Kabel geworden: ${unwired.join('; ')} — „Verbindungen vorschlagen“ im Baukasten.`,
          `umwandlung:${newId}:weitergaben`,
        ),
      );
    }

    // The content: the Mengen workflow's is the base; the others are merged in or kept aside.
    const carried: CarriedContent[] = [];
    let content: unknown;
    for (const t of g.tracks) {
      if (t.content === undefined) continue;
      const c = renameBlockFiles(contentNamesToEnglish(t.content), built.idsOf.get(t.id as string) ?? new Map());
      if (content === undefined) {
        content = c;
        continue;
      }
      if (same(content, c)) continue;
      let rest: Raw;
      if (isGbn18(content) && isGbn18(c)) {
        const m = mergeContent(content, c);
        content = m.content;
        rest = m.rest;
      } else rest = { whole: c };
      if (Object.keys(rest).length === 0) continue;
      const name = `Inhalt aus „${String(t.name)}“`;
      const words = restWords(rest);
      carried.push({ from: t.id as string, name, content: rest.whole ?? rest, reason: `Nicht zusammengeführt: ${words}.` });
      newItems.push(item(newId, `${name} beim Zusammenführen zur LV-Erstellung beiseitegelegt: ${words}. Bitte prüfen und von Hand übernehmen.`, `umwandlung:${newId}:${t.id as string}`));
      say(`Umwandlung lvprojekt/4: ${name} beiseitegelegt (${words}).`, newId);
    }

    // Notes, revisions read, times.
    const notes = g.tracks.flatMap((t) => asList(t.notes));
    const processed: Record<string, number> = {};
    for (const t of g.tracks) {
      for (const [k, n] of Object.entries(isRecord(t.processed) ? t.processed : {})) {
        const [track, ...output] = k.split('#');
        if (oldIds.includes(track as string)) continue;
        const key = [rekey(track, to), ...output].join('#');
        processed[key] = Math.max(processed[key] ?? 0, typeof n === 'number' ? n : 0);
      }
    }
    const times = (f: 'created' | 'changed') => g.tracks.map((t) => String(t[f] ?? '')).filter(Boolean).sort();
    const merged: Raw = {
      id: newId,
      phase: 'lv-erstellung',
      phaseId: 'lv-erstellung',
      trade: g.trade,
      name: 'LV-Erstellung',
      workflow,
      ...(content !== undefined ? { content } : {}),
      steps: [],
      processed,
      ...(carried.length > 0 ? { carried } : {}),
      notes,
      created: times('created')[0] ?? at,
      changed: times('changed').at(-1) ?? at,
    };
    if (g.tracks.some((t) => t.lastRun !== undefined)) say('Umwandlung lvprojekt/4: der gemerkte Lauf ist verworfen — die LV-Erstellung einmal aktualisieren.', newId);
    const firstAt = tracks.findIndex((t) => oldIds.includes(t.id as string));
    tracks = [...tracks.slice(0, firstAt).filter((t) => !oldIds.includes(t.id as string)), merged, ...tracks.slice(firstAt).filter((t) => !oldIds.includes(t.id as string))];

    // Zuflüsse: the internal ones go, the others point at the LV track, once each.
    const seen = new Set<string>();
    inflows = inflows
      .filter((z) => !internal.includes(z))
      .map((z): Raw & { from: Raw; to: Raw } => ({ ...z, from: { ...(z.from as Raw), track: rekey((z.from as Raw).track, to) }, to: { ...(z.to as Raw), track: rekey((z.to as Raw).track, to) } }))
      .filter((z) => {
        const k = `${String(z.from.track)}#${String(z.from.output)}>${String(z.to.track)}`;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    // Outputs: re-pointed; per name the highest revision stays.
    const best = new Map<string, Raw>();
    const rest: Raw[] = [];
    for (const a of outputs) {
      if (!oldIds.includes(a.track as string)) {
        rest.push(a);
        continue;
      }
      const moved: Raw = { ...a, track: newId };
      const k = String(a.name);
      const was = best.get(k);
      if (!was || Number(moved.revision) > Number(was.revision)) best.set(k, moved);
    }
    outputs = [...rest, ...best.values()];
    // Everything that names a track by id.
    const notePrefix = (s: unknown) => {
      if (typeof s !== 'string') return s;
      for (const old of oldIds) if (s.startsWith(`notiz:${old}:`)) return `notiz:${newId}:${s.slice(`notiz:${old}:`.length)}`;
      return s;
    };
    const moveItem = (p: Raw): Raw => ({ ...p, track: rekey(p.track, to), ...(p.source !== undefined ? { source: notePrefix(p.source) } : {}) });
    openItems = [...openItems.map(moveItem), ...newItems];
    snapshots = snapshots.map((z) => ({ ...z, items: asList(z.items).filter(isRecord).map(moveItem) }));
    const oldKinds = new Set(g.tracks.map((t) => t.phase));
    hints = hints.map((h) => {
      const scope = h.scope;
      if (!isRecord(scope)) return h;
      if (typeof scope.track === 'string') return { ...h, scope: { track: rekey(scope.track, to) } };
      // A hint for a phase of every Gewerk: an old LV kind's now applies to all of LV-Erstellung.
      if (typeof scope.phase === 'string' && OLD_LV_KINDS[scope.phase as PhaseKey] !== undefined && oldKinds.has(scope.phase)) return { ...h, scope: { phase: 'lv-erstellung' } };
      return h;
    });
    // What switching a module off took out: under the LV track, with the node it belongs in.
    const mine: Raw = {};
    const memoryLeft: Raw = {};
    for (const t of g.tracks) {
      const per = memory[t.id as string];
      if (!isRecord(per)) continue;
      delete memory[t.id as string];
      for (const [module, m] of Object.entries(per)) {
        const withPath = isRecord(m) ? { ...m, path: [built.nodeOf.get(t.id as string) as string] } : m;
        if (module in mine) memoryLeft[`${t.id as string}:${module}`] = withPath;
        else mine[module] = withPath;
      }
    }
    if (Object.keys(mine).length > 0) memory[newId] = mine;
    if (Object.keys(memoryLeft).length > 0) {
      const ix = tracks.findIndex((t) => t.id === newId);
      const track = tracks[ix] as Raw;
      const more: CarriedContent = { from: newId, name: 'Gemerkte Module', content: memoryLeft, reason: 'Zwei Workflows hatten dasselbe Modul ausgeschaltet; das erste gilt.' };
      tracks[ix] = { ...track, carried: [...asList(track.carried), more] };
      say(`Umwandlung lvprojekt/4: ${Object.keys(memoryLeft).length} gemerkte(s) Modul(e) beiseitegelegt.`, newId);
    }
    // Shared hints of the old kinds were re-scoped above; dedupe hints that became the same.
    const names = g.tracks.map((t) => String(t.name)).join(', ');
    say(`Umwandlung lvprojekt/4: ${names} zur LV-Erstellung ${tradeName} zusammengeführt, je ein Workflow-Knoten.`, newId);
    report.merged.push({ trade: g.trade, track: newId, from: oldIds });
  }

  // Module memory of tracks that are gone is only kept under the LV track (above).
  const out: Raw = {
    ...raw,
    format: 'lvprojekt/4',
    tracks,
    inflows,
    outputs,
    openItems,
    snapshots,
    ...(raw.hints !== undefined ? { hints } : {}),
    ...(raw.moduleMemory !== undefined ? { moduleMemory: memory } : {}),
    log,
  };
  return { stack: out, report };
}
