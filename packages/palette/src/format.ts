/**
 * The palette file `lvstudio-palette/1`.
 *
 * The palette holds what a planner built once and wants again: **workflows** and **phases**, kept
 * outside any project (the browser remembers it, a file carries it to a colleague). An entry has a
 * name, a kind, an optional description, a date and its content. A workflow brings the own blocks
 * (`lvstudio-baustein/1`) it uses, so it runs at the receiver's too.
 *
 * Reading never half-reads in silence: a broken entry is left out **and named**, with its reasons;
 * a file that is not a palette, or one written by a newer LV-Studio, is refused whole. The one
 * authority on what is read is `paletteLesen()`; `schema/lvstudio-palette-1.schema.json` documents
 * the shape for other tools.
 */
import { asBlockDefinition, blockFromObject, blockIdOf, writeBlock, type OwnBlock } from '@lv-studio/eigene-bausteine';
import { isPhaseKey, type PhaseKey, slug, freeId } from '@lv-studio/stapel';
import {
  type BlockDefinition,
  type BlockInstance,
  blockById,
  instanceLabel,
  isWorkflowKind,
  plugsFromKinds,
  readWorkflow,
  type StoredConnection,
  upgradeWorkflowNodes,
  WORKFLOW_NODE_ID,
  type Workflow,
  type WorkflowKind,
  workflowNamesToEnglish,
} from '@lv-studio/workflow';

export const PALETTE_FORMAT_VERSION = 1;
export const PALETTE_FORMAT = `lvstudio-palette/${PALETTE_FORMAT_VERSION}` as const;
/** The file ending a palette is shared with. */
export const PALETTE_EXTENSION = '.lvpalette.json';

export type EntryKind = 'workflow' | 'phase';

/** A workflow in the palette: its blocks, wires, settings and places — no project data. */
export interface WorkflowContent {
  workflow: Workflow;
  /**
   * The kind of the Workflow node it was laid in from (`config.kind`), so it comes back as a node of
   * that kind. Optional: an entry without it (or one laid in from a whole graph) loads as before.
   */
  kind?: WorkflowKind;
  /** That node's template revision (`config.revision`, missing = 1), so a reader can lift it. */
  revision?: number;
}

/** One workflow of a phase: put back, it lands in that phase; its kind decides its Fahrplan. */
export interface PhaseWorkflow {
  art: PhaseKey;
  name: string;
  workflow: Workflow;
}

/** A phase in the palette: its name and the workflows it held. */
export interface PhaseContent {
  phase: { id: string; name: string };
  workflows: PhaseWorkflow[];
}

interface EntryBase {
  /** Unique within the palette. */
  id: string;
  name: string;
  beschreibung?: string;
  /** When it was laid into the palette (ISO 8601). */
  datum: string;
  /** The own blocks the content uses, carried so it runs elsewhere. */
  bausteine: OwnBlock[];
}

export type PaletteEntry =
  | (EntryBase & { art: 'workflow'; inhalt: WorkflowContent })
  | (EntryBase & { art: 'phase'; inhalt: PhaseContent });

export interface Palette {
  format: typeof PALETTE_FORMAT;
  eintraege: PaletteEntry[];
}

export function emptyPalette(): Palette {
  return { format: PALETTE_FORMAT, eintraege: [] };
}

/** A broken entry: where it stood, what it was called (if anything), and why it was left out. */
export interface BrokenEntry {
  nr: number;
  name: string | null;
  gruende: string[];
}

export type PaletteRead =
  | {
      ok: true;
      palette: Palette;
      /** Entries left out, each with its reasons. Empty when everything was read. */
      kaputt: BrokenEntry[];
      /**
       * Worth knowing (a renamed duplicate id, a block the file does not carry, a setting bound to
       * one LV that was left out).
       */
      hinweise: string[];
      /** The settings bound to one LV left out on reading (`LV_BOUND_SETTINGS`), also in `hinweise`. */
      weggelassen: string[];
    }
  | { ok: false; fehler: string };

/* ---------- migration ---------- */

/**
 * Steps from one version to the next: `MIGRATIONEN[n]` turns a version-n file into version n+1.
 * Empty while there is only `/1`; a `/2` adds `1: (roh) => …` and a test, and every older file is
 * read through the chain.
 */
const MIGRATIONS: Readonly<Record<number, (raw: Record<string, unknown>) => Record<string, unknown>>> = {};

/** The file as the current version, or the reason it cannot be. */
export function migrate(raw: unknown): { ok: true; roh: Record<string, unknown> } | { ok: false; fehler: string } {
  if (!isObj(raw)) return { ok: false, fehler: `Keine Palette: Kennung „${PALETTE_FORMAT}“ fehlt.` };
  const m = typeof raw.format === 'string' ? /^lvstudio-palette\/(\d+)$/.exec(raw.format) : null;
  if (!m) return { ok: false, fehler: `Keine Palette: Kennung „${PALETTE_FORMAT}“ fehlt.` };
  let version = Number(m[1]);
  if (version > PALETTE_FORMAT_VERSION) {
    return {
      ok: false,
      fehler: `Die Palette ist im Format „${raw.format}“ geschrieben, dieses Programm liest bis „${PALETTE_FORMAT}“. Bitte LV-Studio aktualisieren — eine halb gelesene Palette würde andere Workflows einsetzen, als sie zeigt.`,
    };
  }
  let x = raw;
  while (version < PALETTE_FORMAT_VERSION) {
    const step = MIGRATIONS[version];
    if (!step) return { ok: false, fehler: `Für „lvstudio-palette/${version}“ gibt es keinen Weg zur aktuellen Fassung.` };
    x = step(x);
    version += 1;
  }
  return { ok: true, roh: { ...x, format: PALETTE_FORMAT } };
}

/* ---------- settings bound to one LV ---------- */

/**
 * Settings that point to positions of one LV (by OZ or position key), per block definition. A
 * workflow in the palette is blank: these never travel. The one place that
 * decides it, beside the block fields that never travel either (`frozenOutput`, `checkpoint`,
 * `priceConfirmations`, `estimateFills`, `resultFormats`: `workflowSorted` writes none of them).
 *
 * - `lv.main`: marks the Gewerk's main LV (`mainLvBlock`), a fact of one project's graph.
 * - `assign-quantities.assignments` / `.open`: position key of the Positionsliste → calculated key,
 *   or → why no quantity is calculated.
 * - `kostenabgleich.leitpositionen`: Kostengruppe → the position key that leads it.
 * - `ava-rueckimport.entscheidungen`: per row of one AVA file against one LV, take or refuse.
 *
 * Bound to one LV or to a file of one project as well:
 * - `uebernehmen-bewerten.auswahl`: marks positions of a loaded reference LV, which does not travel.
 * - `lv-morph.plan`: the title rules of one source LV.
 * - `preisspiegel.bieter` / `.nachlaesse` / `.budget`: per bidder file, and the budget file's name.
 * - `preisdatenbank-uebernehmen.angebotsdatum` / `.los`: per bidder file and award.
 * - `lv-vergleich.links` / `.rechts`: the names of the two compared files.
 * - `*.datei` (every block): the name of the chosen file among the block's files.
 *
 * Kept on purpose: `produktneutral.nennen` / `.matrixWahl` (per product name, an office's habit).
 */
export const LV_BOUND_SETTINGS: Readonly<Record<string, readonly string[]>> = {
  lv: ['main'],
  'assign-quantities': ['assignments', 'open'],
  kostenabgleich: ['leitpositionen'],
  'ava-rueckimport': ['entscheidungen'],
  'uebernehmen-bewerten': ['auswahl'],
  'lv-morph': ['plan'],
  preisspiegel: ['bieter', 'nachlaesse', 'budget'],
  'preisdatenbank-uebernehmen': ['angebotsdatum', 'los'],
  'lv-vergleich': ['links', 'rechts'],
  '*': ['datei'],
};

/**
 * `w` without the settings bound to one LV (`LV_BOUND_SETTINGS`), inside Workflow nodes too, and a
 * German sentence for each one left out. `where` names the entry („Name“). The same object when
 * there is nothing to leave out.
 */
export function withoutLvBound(w: Workflow, where: string): { workflow: Workflow; weggelassen: string[] } {
  const said: string[] = [];
  let changed = false;
  const blocks = w.blocks.map((b) => {
    let config = b.config;
    const keys = [...(LV_BOUND_SETTINGS[b.definition] ?? []), ...(LV_BOUND_SETTINGS['*'] ?? [])].filter((k) => Object.hasOwn(config, k));
    if (keys.length > 0) {
      config = Object.fromEntries(Object.entries(config).filter(([k]) => !keys.includes(k)));
      for (const k of keys) {
        said.push(`${where}: Einstellung „${k}“ von „${instanceLabel(b)}“ weggelassen — sie gehört zu einem LV oder einer Datei dieses Projekts und reist nicht mit.`);
      }
    }
    if (b.definition === WORKFLOW_NODE_ID && isObj(config.workflow)) {
      const inner = withoutLvBound(config.workflow as unknown as Workflow, where);
      if ((inner.workflow as unknown) !== config.workflow) config = { ...config, workflow: inner.workflow };
      said.push(...inner.weggelassen);
    }
    if (config === b.config) return b;
    changed = true;
    return { ...b, config };
  });
  return { workflow: changed ? { ...w, blocks } : w, weggelassen: said };
}

/* ---------- lifting older files ---------- */

/**
 * The catalogue wires are read with: the own blocks the file carries, then the built-in catalogue.
 * An own block that is neither stays without a definition, as on insertion.
 */
function catalogueWith(carried: readonly OwnBlock[]): (id: string) => BlockDefinition | undefined {
  return (id) => {
    const own = carried.find((b) => blockIdOf(b) === id);
    return own ? asBlockDefinition(own) : blockById(id);
  };
}

/**
 * A graph lifted as the `.lvstudio` reader lifts a track's graph (`validate` in
 * `packages/stapel/src/file.ts`): `readWorkflow`, then `plugsFromKinds`, then
 * `upgradeWorkflowNodes` — the same functions in the same order, not a copy of them.
 */
function liftGraph(w: Workflow, find: (id: string) => BlockDefinition | undefined): Workflow {
  return upgradeWorkflowNodes(plugsFromKinds(readWorkflow(w, find)));
}

/**
 * A workflow entry lifted. With a kind it is the inside of a Workflow node, so it is lifted as one:
 * put into a node of its kind and revision, the node lifted like a track's top level, taken out
 * again with the revision it is at now. Without a kind it is lifted like a track's graph.
 */
function liftWorkflowContent(c: WorkflowContent, find: (id: string) => BlockDefinition | undefined): WorkflowContent {
  if (!c.kind) return { ...c, workflow: liftGraph(c.workflow, find) };
  const node: BlockInstance = {
    id: 'palette',
    definition: WORKFLOW_NODE_ID,
    config: { kind: c.kind, ...(c.revision !== undefined ? { revision: c.revision } : {}), workflow: c.workflow },
  };
  const lifted = liftGraph({ id: 'palette', name: c.workflow.name, blocks: [node], connections: [] }, find).blocks[0] ?? node;
  const revision = typeof lifted.config.revision === 'number' ? lifted.config.revision : c.revision;
  return { workflow: lifted.config.workflow as Workflow, kind: c.kind, ...(revision !== undefined && revision > 1 ? { revision } : {}) };
}

/* ---------- reading ---------- */

function isObj(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function text(v: unknown): v is string {
  return typeof v === 'string' && v.trim() !== '';
}

const DATE = /^\d{4}-\d{2}-\d{2}(T[0-9:.]+(Z|[+-]\d{2}:\d{2})?)?$/;

/** The shape of a workflow as a file holds it; the reasons when it is not one. */
export function workflowError(w: unknown, where: string): string[] {
  if (!isObj(w)) return [`${where}: kein Workflow.`];
  const g: string[] = [];
  if (!Array.isArray(w.blocks)) g.push(`${where}: „blocks“ fehlt.`);
  if (!Array.isArray(w.connections)) g.push(`${where}: „connections“ fehlt.`);
  if (g.length > 0) return g;
  const ids = new Set<string>();
  (w.blocks as unknown[]).forEach((b, i) => {
    if (!isObj(b) || !text(b.id) || !text(b.definition)) {
      g.push(`${where}: Baustein ${i + 1} ohne „id“ oder „definition“.`);
      return;
    }
    if (ids.has(b.id)) g.push(`${where}: Baustein-Id „${b.id}“ kommt zweimal vor.`);
    ids.add(b.id);
    if (b.config !== undefined && !isObj(b.config)) g.push(`${where}: „${b.id}“ hat keine lesbaren Einstellungen.`);
    if (b.label !== undefined && typeof b.label !== 'string') g.push(`${where}: „${b.id}“ hat keinen lesbaren Namen.`);
    // A Workflow node carries a workflow inside: read the same way.
    if (b.definition === 'workflow' && isObj(b.config)) g.push(...workflowError(b.config.workflow, `${where} › ${b.id}`));
  });
  (w.connections as unknown[]).forEach((c, i) => {
    if (!isObj(c) || !text(c.from) || !text(c.to)) {
      g.push(`${where}: Kabel ${i + 1} ohne „from“ oder „to“.`);
      return;
    }
    if (!ids.has(c.from) || !ids.has(c.to)) g.push(`${where}: Kabel ${i + 1} (${c.from} → ${c.to}) führt zu einem Baustein, den es nicht gibt.`);
  });
  return g;
}

/** A workflow from the file, its blocks with settings (`config` defaults to `{}`). */
function workflowFrom(stored: Record<string, unknown>, substituteName: string): Workflow {
  // `positionen` and the `arten` of Eingang and Ausgang (before the format step) under today's names.
  const w = workflowNamesToEnglish(stored);
  const blocks = (w.blocks as Record<string, unknown>[]).map((b): BlockInstance => {
    const config = isObj(b.config) ? { ...b.config } : {};
    if (b.definition === 'workflow' && isObj(config.workflow)) {
      config.workflow = workflowFrom(config.workflow, typeof b.label === 'string' ? b.label : 'Workflow');
    }
    return {
      id: b.id as string,
      definition: b.definition as string,
      ...(typeof b.label === 'string' ? { label: b.label } : {}),
      config,
      // Setting groups locked in the Baukasten (3b-2) are part of the workflow, not project data.
      // A group this version does not know is kept and ignored (`setting-lock.ts`).
      ...(Array.isArray(b.lockedSettings) && b.lockedSettings.length > 0
        ? { lockedSettings: b.lockedSettings.filter((k): k is string => typeof k === 'string') as BlockInstance['lockedSettings'] }
        : {}),
    };
  });
  const connections = (w.connections as Record<string, unknown>[]).map(
    (c): StoredConnection => ({
      from: c.from as string,
      to: c.to as string,
      ...(typeof c.fromPort === 'string' ? { fromPort: c.fromPort } : {}),
      ...(typeof c.toPort === 'string' ? { toPort: c.toPort } : {}),
    }),
  );
  return {
    id: typeof w.id === 'string' && w.id ? w.id : 'workflow',
    name: typeof w.name === 'string' && w.name ? w.name : substituteName,
    blocks,
    // Ports are given on insertion (`verbindungenLesen`), with the receiver's catalogue.
    connections: connections as Workflow['connections'],
    ...(isObj(w.positions) ? { positions: w.positions as Workflow['positions'] } : {}),
  };
}

/** Every catalogue id a workflow uses, inside Workflow nodes too. */
export function definitionsIn(w: Workflow): string[] {
  const from = new Set<string>();
  for (const b of w.blocks) {
    from.add(b.definition);
    const inner = b.definition === 'workflow' ? (b.config.workflow as Workflow | undefined) : undefined;
    if (inner && Array.isArray(inner.blocks)) for (const d of definitionsIn(inner)) from.add(d);
  }
  return [...from];
}

function readEntry(
  raw: unknown,
  nr: number,
): { ok: true; eintrag: PaletteEntry; hinweise: string[]; weggelassen: string[] } | { ok: false; kaputt: BrokenEntry } {
  const name = isObj(raw) && text(raw.name) ? raw.name : null;
  const where = name ? `„${name}“` : `Eintrag ${nr}`;
  const g: string[] = [];
  if (!isObj(raw)) return { ok: false, kaputt: { nr, name, gruende: ['kein Eintrag (kein Objekt).'] } };
  if (!name) g.push('Name fehlt.');
  if (raw.art !== 'workflow' && raw.art !== 'phase') g.push(`Art „${String(raw.art)}“ unbekannt; erwartet „workflow“ oder „phase“.`);
  if (raw.beschreibung !== undefined && typeof raw.beschreibung !== 'string') g.push('Beschreibung ist kein Text.');
  if (typeof raw.datum !== 'string' || !DATE.test(raw.datum)) g.push('Datum fehlt oder ist kein Datum (JJJJ-MM-TT).');
  if (!isObj(raw.inhalt)) g.push('Inhalt fehlt.');

  const blockList: OwnBlock[] = [];
  if (raw.bausteine !== undefined && !Array.isArray(raw.bausteine)) g.push('„bausteine“ ist keine Liste.');
  for (const b of Array.isArray(raw.bausteine) ? raw.bausteine : []) {
    const r = blockFromObject(b);
    const bid = isObj(b) && typeof b.id === 'string' ? b.id : '?';
    // A workflow without its block runs differently than it says: the entry is left out.
    if (!r.ok) g.push(`Eigener Baustein „${bid}“ nicht lesbar: ${[r.error, ...r.reasons].join(' ')}`);
    else blockList.push(r.block);
  }

  const content = isObj(raw.inhalt) ? raw.inhalt : {};
  const find = catalogueWith(blockList);
  // A setting bound to one LV still in the file: left out on reading, each one named, never silently.
  const dropped: string[] = [];
  const blank = (w: Workflow): Workflow => {
    const r = withoutLvBound(w, where);
    dropped.push(...r.weggelassen);
    return r.workflow;
  };
  let readResult: PaletteEntry['inhalt'] | null = null;
  if (raw.art === 'workflow' && isObj(raw.inhalt)) {
    const f = workflowError(content.workflow, 'Workflow');
    g.push(...f);
    // A kind this version does not know is ignored: the entry loads as a node without kind.
    const kind = isWorkflowKind(content.kind) ? content.kind : undefined;
    const revision = typeof content.revision === 'number' && Number.isInteger(content.revision) && content.revision > 0 ? content.revision : undefined;
    if (f.length === 0) {
      const read: WorkflowContent = {
        workflow: blank(workflowFrom(content.workflow as Record<string, unknown>, name ?? 'Workflow')),
        ...(kind ? { kind } : {}),
        ...(kind && revision !== undefined ? { revision } : {}),
      };
      readResult = liftWorkflowContent(read, find);
    }
  }
  if (raw.art === 'phase' && isObj(raw.inhalt)) {
    const ph = content.phase;
    if (!isObj(ph) || !text(ph.id) || !text(ph.name)) g.push('Phase ohne „id“ oder „name“.');
    if (!Array.isArray(content.workflows)) g.push('„workflows“ der Phase fehlt.');
    const workflows: PhaseWorkflow[] = [];
    (Array.isArray(content.workflows) ? content.workflows : []).forEach((w: unknown, i: number) => {
      const where2 = `Workflow ${i + 1} der Phase`;
      if (!isObj(w)) {
        g.push(`${where2}: kein Objekt.`);
        return;
      }
      if (!isPhaseKey(w.art)) g.push(`${where2}: Art „${String(w.art)}“ unbekannt.`);
      if (!text(w.name)) g.push(`${where2}: Name fehlt.`);
      const f = workflowError(w.workflow, text(w.name) ? `„${w.name}“` : where2);
      g.push(...f);
      if (f.length === 0 && isPhaseKey(w.art) && text(w.name)) {
        workflows.push({ art: w.art, name: w.name, workflow: liftGraph(blank(workflowFrom(w.workflow as Record<string, unknown>, w.name)), find) });
      }
    });
    if (isObj(ph) && text(ph.id) && text(ph.name)) readResult = { phase: { id: ph.id, name: ph.name }, workflows };
  }
  if (g.length > 0 || !readResult || !name) return { ok: false, kaputt: { nr, name, gruende: g.length > 0 ? g : ['Inhalt nicht lesbar.'] } };

  // A block the workflow uses and the file does not carry: the receiver may have it; said, not refused.
  const hints: string[] = [...dropped];
  const carried = new Set(blockList.map((b) => `eigen:${b.id}@${b.version}`));
  const workflows = raw.art === 'workflow' ? [(readResult as WorkflowContent).workflow] : (readResult as PhaseContent).workflows.map((w) => w.workflow);
  const missing = [...new Set(workflows.flatMap(definitionsIn))].filter((d) => d.startsWith('eigen:') && !carried.has(d));
  if (missing.length > 0) hints.push(`${where}: eigener Baustein ${missing.join(', ')} ist nicht in der Datei; er läuft nur, wo er schon in der Bibliothek liegt.`);

  const base = {
    id: text(raw.id) ? raw.id : slug(name),
    name,
    ...(typeof raw.beschreibung === 'string' && raw.beschreibung.trim() !== '' ? { beschreibung: raw.beschreibung } : {}),
    datum: raw.datum as string,
    bausteine: blockList,
  };
  const entry: PaletteEntry =
    raw.art === 'workflow'
      ? { ...base, art: 'workflow', inhalt: readResult as WorkflowContent }
      : { ...base, art: 'phase', inhalt: readResult as PhaseContent };
  return { ok: true, eintrag: entry, hinweise: hints, weggelassen: dropped };
}

/** A palette from an already parsed object. */
export function paletteFromObject(input: unknown): PaletteRead {
  const m = migrate(input);
  if (!m.ok) return { ok: false, fehler: m.fehler };
  const raw = m.roh;
  if (!Array.isArray(raw.eintraege)) return { ok: false, fehler: 'Keine Palette: „eintraege“ fehlt.' };
  const entries: PaletteEntry[] = [];
  const broken: BrokenEntry[] = [];
  const hints: string[] = [];
  const dropped: string[] = [];
  raw.eintraege.forEach((e: unknown, i: number) => {
    const r = readEntry(e, i + 1);
    if (!r.ok) {
      broken.push(r.kaputt);
      return;
    }
    hints.push(...r.hinweise);
    dropped.push(...r.weggelassen);
    const taken = entries.map((x) => x.id);
    if (taken.includes(r.eintrag.id)) {
      const fresh = freeId(r.eintrag.id, taken);
      hints.push(`„${r.eintrag.name}“: Kennung „${r.eintrag.id}“ doppelt, gelesen als „${fresh}“.`);
      entries.push({ ...r.eintrag, id: fresh });
    } else entries.push(r.eintrag);
  });
  return { ok: true, palette: { format: PALETTE_FORMAT, eintraege: entries }, kaputt: broken, hinweise: hints, weggelassen: dropped };
}

/** Read a palette file. Not JSON, not a palette or too new: refused whole. */
export function readPalette(content: string): PaletteRead {
  let raw: unknown;
  try {
    raw = JSON.parse(content);
  } catch {
    return { ok: false, fehler: 'Keine Palette: kein gültiges JSON.' };
  }
  return paletteFromObject(raw);
}

/** The broken entries as sentences, for a message. */
export function brokenSentences(broken: readonly BrokenEntry[]): string[] {
  return broken.map((k) => `${k.name ? `„${k.name}“` : `Eintrag ${k.nr}`} nicht gelesen: ${k.gruende.join(' ')}`);
}

/* ---------- writing ---------- */

function workflowSorted(stored: Workflow): Record<string, unknown> {
  // Never written, whoever built the entry; the notes were given when it was laid in or read.
  const w = withoutLvBound(stored, '').workflow;
  return {
    id: w.id,
    name: w.name,
    blocks: w.blocks.map((b) => ({
      id: b.id,
      definition: b.definition,
      ...(b.label !== undefined ? { label: b.label } : {}),
      config:
        b.definition === 'workflow' && b.config.workflow
          ? { ...b.config, workflow: workflowSorted(b.config.workflow as Workflow) }
          : b.config,
      ...(b.lockedSettings && b.lockedSettings.length > 0 ? { lockedSettings: b.lockedSettings } : {}),
    })),
    connections: w.connections.map((c) => ({ from: c.from, to: c.to, fromPort: c.fromPort, toPort: c.toPort })),
    ...(w.positions && Object.keys(w.positions).length > 0 ? { positions: w.positions } : {}),
  };
}

function entrySorted(e: PaletteEntry): Record<string, unknown> {
  const content =
    e.art === 'workflow'
      ? {
          workflow: workflowSorted(e.inhalt.workflow),
          ...(e.inhalt.kind ? { kind: e.inhalt.kind } : {}),
          ...(e.inhalt.kind && e.inhalt.revision !== undefined && e.inhalt.revision > 1 ? { revision: e.inhalt.revision } : {}),
        }
      : {
          phase: { id: e.inhalt.phase.id, name: e.inhalt.phase.name },
          workflows: e.inhalt.workflows.map((w) => ({ art: w.art, name: w.name, workflow: workflowSorted(w.workflow) })),
        };
  return {
    id: e.id,
    name: e.name,
    art: e.art,
    ...(e.beschreibung ? { beschreibung: e.beschreibung } : {}),
    datum: e.datum,
    inhalt: content,
    ...(e.bausteine.length > 0 ? { bausteine: e.bausteine.map((b) => JSON.parse(writeBlock(b))) } : {}),
  };
}

/** The palette as a file: fixed key order, two-space indent, a final newline. */
export function writePalette(p: Pick<Palette, 'eintraege'>): string {
  return `${JSON.stringify({ format: PALETTE_FORMAT, eintraege: p.eintraege.map(entrySorted) }, null, 2)}\n`;
}

/** A file name for sharing: the entry's name, or „palette“ for the whole. */
export function paletteFileName(name?: string): string {
  return `${name ? slug(name) : 'palette'}${PALETTE_EXTENSION}`;
}
