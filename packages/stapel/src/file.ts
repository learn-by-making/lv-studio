import { ownInsteadOfOffice } from '@lv-studio/lv-model';
import { defaultWorkflow, emptyWorkflow, moduleMemoryNamesToEnglish, plugsFromKinds, readConnections, readWorkflow, upgradeWorkflowNodes, workflowKindNode } from '@lv-studio/workflow';
import { contentNamesToEnglish, stackNamesToEnglish } from './format-names.js';
import { mergeLvTracks } from './merge-tracks.js';
import { DEFAULT_PROCESS_PHASES, isPhaseKey, phaseFixedByKind, renameOldDefaultPhases } from './phases.js';
import { stepsFromWorkflow } from './steps.js';
import { withLog, slug } from './stack.js';
import { NODE_STATES, type ProjectStack, type Track, STACK_FORMAT } from './types.js';

/**
 * The project file `.lvstudio`: one JSON document, format `STACK_FORMAT`. Until `lvprojekt/4` it was called `.lvprojekt`; such files still open and are
 * saved as `.lvstudio`.
 *
 * Reading follows the rule of the `.gbn` format: parse, migrate, validate, and
 * say in German what is wrong. A file from a newer version is refused, not
 * half-read. A classic `.gbn` project is wrapped into a new stack so old
 * files still open; it is never written again.
 */
export class StackFormatError extends Error {
  override name = 'StapelFormatFehler';
}

export const FILE_EXTENSION = '.lvstudio';
/** The project file's name until `lvprojekt/4`: still opened, never written. */
export const OLD_FILE_EXTENSION = '.lvprojekt';
/** What an open dialog for a project offers: today's file, the one before, the classic `.gbn`, JSON. */
export const PROJECT_FILE_ACCEPT = `${FILE_EXTENSION},${OLD_FILE_EXTENSION},.gbn,.json`;

/** Is this file name a project file (`.lvstudio`, or `.lvprojekt` up to `lvprojekt/4`)? */
export function isProjectFileName(name: string): boolean {
  const l = name.toLowerCase();
  return l.endsWith(FILE_EXTENSION) || l.endsWith(OLD_FILE_EXTENSION);
}

export function serialize(stack: ProjectStack): string {
  return `${JSON.stringify(stack, null, 2)}\n`;
}

type Raw = Record<string, unknown>;

interface Migration {
  from: string;
  to: string;
  migrate: (data: Raw) => Raw;
}

/**
 * The version table, as `SCHEMA_VERSION` has for `.gbn`: each row lifts a file one format.
 *
 * `lvprojekt/1 → /2`: the phases the workflows are grouped in. A file of `/1` gets the
 * four default phases; its workflows keep their kinds and ids, so nothing else changes.
 *
 * `lvprojekt/2 → /3` (format step): the field names in English (`spuren` → `tracks`, a
 * note's `von` → `by` …, `stackNamesToEnglish`); every stored string value stays. A Spur's content
 * is a `.gbn` of its own and is lifted to the gbn/18 names when the file is validated
 * (`contentNamesToEnglish`), whatever the stack's format.
 *
 * `lvprojekt/3 → /4`: per Gewerk the workflows of the old LV kinds become one LV
 * track (`lv-erstellung`) with a Workflow node each (`mergeLvTracks`, `merge-tracks.ts`).
 *
 * `Track.phaseId` needed no new format: it is optional, a file without it reads as
 * before (the kind's phase), and validation has never refused a field it does not know.
 *
 * A Workflow node's `config.revision` needs none either: a node of an older template
 * revision gets what the template added since, once, on reading (`upgradeWorkflowNodes`) — the
 * Ausgabe its AVA-Datenaustausch — and stores the revision it is at now.
 *
 * A block's `lockedSettings` (setting groups locked in the Baukasten, read only in the window
 * „Eigenschaften“) needs none either: optional, outside `config` and the fingerprint, a file without
 * it reads with nothing locked, and a group this version does not know is kept and ignored
 * (`setting-lock-file.test.ts`).
 *
 * `lvprojekt/4 → lvstudio/5`: the file is called `.lvstudio`, and Eingang and
 * Ausgang of a Workflow node hold plugs (`config.plugs`) instead of a list of kinds. The plugs come
 * on reading every file (`plugsFromKinds` in `validate`, idempotent like `upgradeWorkflowNodes`): the
 * kinds with a cable inside or outside, named from their sources; the rest is dropped. An older
 * version refuses a `lvstudio/5` file instead of reading plugs it does not know.
 *
 * `lvstudio/5 → /6`: a workflow's phase can be locked (`Track.phaseLocked`, absent = not locked),
 * and the LV-Erstellung belongs to the Ausschreibung always, so does a workflow of an old LV kind
 * (`phaseFixedByKind`). A `phaseId` stored on one of them (it was put into another phase) is dropped,
 * so it is back in its kind's phase; nothing else changes. An older version refuses a `lvstudio/6` file instead of moving a workflow that is locked.
 */
export const MIGRATIONS: readonly Migration[] = [
  {
    from: 'lvprojekt/1',
    to: 'lvprojekt/2',
    // The default phases as `/2` stored them (`reihenfolge`); the next step names them in English.
    migrate: (data) => ({
      ...data,
      format: 'lvprojekt/2',
      phasen: DEFAULT_PROCESS_PHASES.map((p) => ({ id: p.id, name: p.name, reihenfolge: p.order })),
    }),
  },
  {
    from: 'lvprojekt/2',
    to: 'lvprojekt/3',
    migrate: (data) => ({ ...stackNamesToEnglish(data), format: 'lvprojekt/3' }),
  },
  {
    from: 'lvprojekt/3',
    to: 'lvprojekt/4',
    migrate: (data) => mergeLvTracks(data),
  },
  {
    from: 'lvprojekt/4',
    to: 'lvstudio/5',
    // The plugs are made in `validate`, for every file (see above).
    migrate: (data) => ({ ...data, format: 'lvstudio/5' }),
  },
  {
    from: 'lvstudio/5',
    to: 'lvstudio/6',
    migrate: (data) => ({ ...data, tracks: Array.isArray(data.tracks) ? data.tracks.map(fixedInItsPhase) : data.tracks, format: 'lvstudio/6' }),
  },
];

/**
 * A track of an `lvstudio/5` file: an LV-Erstellung or a workflow of an old LV kind without a
 * `phaseId` of its own (`lvstudio/6`); any other as it is.
 */
function fixedInItsPhase(track: unknown): unknown {
  if (typeof track !== 'object' || track === null || Array.isArray(track)) return track;
  const t = track as Raw;
  if (!isPhaseKey(t.phase) || !phaseFixedByKind(t.phase) || t.phaseId === undefined) return track;
  const { phaseId: _dropped, ...rest } = t;
  return rest;
}

/** Format versions this build can read, oldest first. */
export const KNOWN_FORMATS: readonly string[] = [
  ...new Set([...MIGRATIONS.map((m) => m.from), STACK_FORMAT]),
];

function versionNumber(format: string): number | null {
  // One number across both names: lvprojekt/1–4, then lvstudio/5 on.
  const m = /^(?:lvprojekt|lvstudio)\/(\d+)$/.exec(format);
  return m ? Number(m[1]) : null;
}

/** Why a project file of a format before `lvstudio/7` is not opened: one German sentence (KA2). */
export const OLDER_FORMAT_REFUSAL =
  'Diese Projektdatei stammt aus einer LV-Studio-Version vor Beta 0.2.0 und lässt sich nicht mehr öffnen, weil die Listen seit Beta 0.2.0 ein eigener Baustein „Liste“ sind.';

/**
 * Why a project file of `lvstudio/7` (Beta 0.2.0; 0.2.1 writes `lvstudio/9`) is not opened (GL.1, decision 0070):
 * one German sentence that says what the file is, never which version will open the new format.
 */
export const BETA_02_FORMAT_REFUSAL =
  'Diese Projektdatei stammt aus LV-Studio Beta 0.2 und lässt sich mit dieser Version nicht öffnen, weil die Gliederung des LV seitdem neu aufgebaut ist (bis zu vier Ebenen, kein eigenes Los).';

/**
 * Why a project file of `lvstudio/8` (a version under development, never released) is not opened
 * (NE9, decision 0071): one German sentence, no version named.
 */
export const STANDS_FORMAT_REFUSAL =
  'Diese Projektdatei stammt aus einer Vorabfassung von LV-Studio und lässt sich mit dieser Version nicht öffnen, weil ein LV seitdem seine Stände in der Projektdatei führt.';

export function migrate(raw: Raw): Raw {
  let data = raw;
  const seen = new Set<string>();
  for (;;) {
    const format = data.format;
    if (typeof format !== 'string')
      throw new StackFormatError('Die Datei hat keine Formatangabe (format).');
    if (format === STACK_FORMAT) return data;
    if (seen.has(format)) throw new StackFormatError(`Migrationsschleife bei Format ${format}.`);
    seen.add(format);
    const step = MIGRATIONS.find((m) => m.from === format);
    if (!step) {
      const n = versionNumber(format);
      const current = versionNumber(STACK_FORMAT) ?? 1;
      // Older than this version's format: refused, not migrated (KA2, 08.12.2026).
      if (n !== null && n < current) {
        throw new StackFormatError(n >= 8 ? STANDS_FORMAT_REFUSAL : n === 7 ? BETA_02_FORMAT_REFUSAL : OLDER_FORMAT_REFUSAL);
      }
      if (n !== null && n > current) {
        throw new StackFormatError(
          `Diese Projektdatei hat das Format ${format} und wurde mit einer neueren LV-Studio-Version gespeichert. Diese Version liest bis ${STACK_FORMAT}. Bitte LV-Studio aktualisieren.`,
        );
      }
      throw new StackFormatError(`Das Format „${format}“ ist keine LV-Studio-Projektdatei.`);
    }
    data = step.migrate(data);
  }
}

/* ---------- hand-written validation ---------- */

function error(location: string, reason: string): never {
  throw new StackFormatError(`Projektdatei ungültig bei „${location}“: ${reason}`);
}

function object(v: unknown, location: string): Raw {
  if (typeof v !== 'object' || v === null || Array.isArray(v)) error(location, 'Objekt erwartet');
  return v as Raw;
}
function text(v: unknown, location: string): string {
  if (typeof v !== 'string') error(location, 'Text erwartet');
  return v as string;
}
function textOpt(v: unknown, location: string): void {
  if (v !== undefined) text(v, location);
}
function list(v: unknown, location: string, fallback?: unknown[]): unknown[] {
  if (v === undefined && fallback) return fallback;
  if (!Array.isArray(v)) error(location, 'Liste erwartet');
  return v as unknown[];
}
function count(v: unknown, location: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) error(location, 'Zahl erwartet');
  return v as number;
}
function oneOf<T extends string>(v: unknown, values: readonly T[], location: string): T {
  if (typeof v !== 'string' || !(values as readonly string[]).includes(v)) {
    error(location, `einer von ${values.join(', ')} erwartet`);
  }
  return v as T;
}

const STEP_STATES = ['erledigt', 'offen', 'fehlt', 'wartet'] as const;
const PROVENANCES = ['eigene', 'modul', 'planer'] as const;
const ITEM_KINDS = ['frage', 'notiz', 'konflikt', 'hinweis', 'kommentar'] as const;
const TEMPLATE_KEYS = ['bim', '2d', 'vorlagen', 'ava-rueckimport', 'leer'] as const;

function checkTrack(v: unknown, location: string): void {
  const s = object(v, location);
  text(s.id, `${location}.id`);
  if (!isPhaseKey(s.phase)) error(`${location}.phase`, 'unbekannte Phase');
  if (s.trade !== null) text(s.trade, `${location}.trade`);
  text(s.name, `${location}.name`);
  const wf = object(s.workflow, `${location}.workflow`);
  list(wf.blocks, `${location}.workflow.blocks`);
  list(wf.connections, `${location}.workflow.connections`);
  list(s.steps, `${location}.steps`).forEach((x, i) => {
    const st = object(x, `${location}.steps.${i}`);
    text(st.id, `${location}.steps.${i}.id`);
    text(st.label, `${location}.steps.${i}.label`);
    oneOf(st.state, STEP_STATES, `${location}.steps.${i}.state`);
  });
  for (const [k, n] of Object.entries(object(s.processed, `${location}.processed`))) {
    count(n, `${location}.processed.${k}`);
  }
  list(s.notes, `${location}.notes`).forEach((x, i) => {
    const n = object(x, `${location}.notes.${i}`);
    text(n.id, `${location}.notes.${i}.id`);
    text(n.text, `${location}.notes.${i}.text`);
    oneOf(n.origin, PROVENANCES, `${location}.notes.${i}.origin`);
  });
  if (s.lastRun !== undefined) {
    const l = object(s.lastRun, `${location}.lastRun`);
    text(l.at, `${location}.lastRun.at`);
    for (const [k, n] of Object.entries(object(l.nodes, `${location}.lastRun.nodes`))) {
      const node = object(n, `${location}.lastRun.nodes.${k}`);
      oneOf(node.state, NODE_STATES, `${location}.lastRun.nodes.${k}.state`);
      if (node.positions !== undefined) count(node.positions, `${location}.lastRun.nodes.${k}.positions`);
    }
    for (const [k, f] of Object.entries(object(l.fingerprints, `${location}.lastRun.fingerprints`))) text(f, `${location}.lastRun.fingerprints.${k}`);
  }
  text(s.created, `${location}.created`);
  text(s.changed, `${location}.changed`);
}

function checkItem(v: unknown, location: string): void {
  const p = object(v, location);
  text(p.id, `${location}.id`);
  oneOf(p.kind, ITEM_KINDS, `${location}.kind`);
  text(p.topic, `${location}.topic`);
  if (p.track !== null) text(p.track, `${location}.track`);
  textOpt(p.oz, `${location}.oz`);
  textOpt(p.answer, `${location}.answer`);
  if (typeof p.done !== 'boolean') error(`${location}.done`, 'ja/nein erwartet');
}

/** Validate a migrated document. Throws `StapelFormatFehler` naming the first wrong place. */
export function validate(data: Raw): ProjectStack {
  text(data.id, 'id');
  text(data.name, 'name');
  oneOf(data.template, TEMPLATE_KEYS, 'template');
  const phaseList = list(data.phases, 'phases');
  phaseList.forEach((x, i) => {
    const p = object(x, `phases.${i}`);
    text(p.id, `phases.${i}.id`);
    text(p.name, `phases.${i}.name`);
    count(p.order, `phases.${i}.order`);
  });
  if (new Set(phaseList.map((p) => (p as Raw).id)).size !== phaseList.length) error('phases', 'doppelte Phasen-Id');
  list(data.trades, 'trades').forEach((x, i) => {
    const g = object(x, `trades.${i}`);
    text(g.id, `trades.${i}.id`);
    text(g.name, `trades.${i}.name`);
  });
  const tracks = list(data.tracks, 'tracks');
  tracks.forEach((x, i) => {
    checkTrack(x, `tracks.${i}`);
  });
  const ids = new Set(tracks.map((s) => (s as Raw).id as string));
  if (ids.size !== tracks.length) error('tracks', 'doppelte Workflow-Id');
  // The phase a workflow was put into (optional): one of the file's phases, or a default one
  // (which `phasesOf` adds back when a workflow needs it).
  const phaseIds = new Set([...phaseList.map((p) => (p as Raw).id), ...DEFAULT_PROCESS_PHASES.map((p) => p.id)]);
  tracks.forEach((x, i) => {
    const locked = (x as Raw).phaseLocked;
    if (locked !== undefined && typeof locked !== 'boolean') error(`tracks.${i}.phaseLocked`, 'ja/nein erwartet');
    const pid = (x as Raw).phaseId;
    if (pid === undefined) return;
    if (!phaseIds.has(text(pid, `tracks.${i}.phaseId`))) error(`tracks.${i}.phaseId`, `Phase „${pid}“ ist nicht in der Liste der Phasen`);
  });
  list(data.inflows, 'inflows').forEach((x, i) => {
    const z = object(x, `inflows.${i}`);
    const from = object(z.from, `inflows.${i}.from`);
    const to = object(z.to, `inflows.${i}.to`);
    if (!ids.has(text(from.track, `inflows.${i}.from.track`))) error(`inflows.${i}`, 'Workflow fehlt');
    text(from.output, `inflows.${i}.from.output`);
    if (!ids.has(text(to.track, `inflows.${i}.to.track`))) error(`inflows.${i}`, 'Workflow fehlt');
  });
  list(data.outputs, 'outputs').forEach((x, i) => {
    const a = object(x, `outputs.${i}`);
    text(a.track, `outputs.${i}.track`);
    text(a.name, `outputs.${i}.name`);
    count(a.revision, `outputs.${i}.revision`);
    text(a.occasion, `outputs.${i}.occasion`);
    text(a.at, `outputs.${i}.at`);
  });
  list(data.openItems, 'openItems').forEach((x, i) => {
    checkItem(x, `openItems.${i}`);
  });
  list(data.snapshots, 'snapshots').forEach((x, i) => {
    const z = object(x, `snapshots.${i}`);
    text(z.id, `snapshots.${i}.id`);
    text(z.name, `snapshots.${i}.name`);
    list(z.items, `snapshots.${i}.items`).forEach((p, k) => {
      checkItem(p, `snapshots.${i}.items.${k}`);
    });
  });
  object(data.tools ?? {}, 'tools');
  const hints = list(data.hints, 'hints', []);
  hints.forEach((x, i) => {
    const h = object(x, `hints.${i}`);
    text(h.id, `hints.${i}.id`);
    text(h.text, `hints.${i}.text`);
    if (h.scope !== 'alle') object(h.scope, `hints.${i}.scope`);
  });
  if (data.modules !== undefined) {
    const m = object(data.modules, 'modules');
    for (const [k, v] of Object.entries(m)) {
      if (typeof v !== 'boolean') error(`modules.${k}`, 'an oder aus (true/false) erwartet');
    }
  }
  if (data.moduleMemory !== undefined) {
    const g = object(data.moduleMemory, 'moduleMemory');
    for (const [track, per] of Object.entries(g)) {
      for (const [module, x] of Object.entries(object(per, `moduleMemory.${track}`))) {
        const location = `moduleMemory.${track}.${module}`;
        const e = object(x, location);
        list(e.blocks, `${location}.blocks`);
        list(e.connections, `${location}.connections`);
      }
    }
  }
  list(data.log, 'log').forEach((x, i) => {
    const l = object(x, `log.${i}`);
    text(l.at, `log.${i}.at`);
    text(l.what, `log.${i}.what`);
  });
  text(data.created, 'created');
  text(data.changed, 'changed');
  const stack = data as unknown as ProjectStack;
  return {
    ...stack,
    // A Spur's content is a `.gbn` project; it is read under the gbn/18 names here already
    // (`contentNamesToEnglish`), because some readers look into the content without parsing it.
    tracks: stack.tracks.map((s) => ({
      ...s,
      // Eingang and Ausgang get their plugs from the kinds they had (lvstudio/5); a Workflow node
      // saved before its kind's template grew gets the new block once.
      workflow: upgradeWorkflowNodes(plugsFromKinds(readWorkflow(s.workflow))),
      ...(s.content !== undefined ? { content: contentNamesToEnglish(s.content) } : {}),
    })),
    ...(stack.moduleMemory ? { moduleMemory: readMemory(stack) } : {}),
    tools: (data.tools as ProjectStack['tools']) ?? {},
    hints: hints as ProjectStack['hints'],
  };
}

/**
 * Wires a module remembered, with ports: a file of `lvprojekt/1` written before the
 * ports were named carries them without, and they come back through `connect()` by port.
 */
function readMemory(stack: ProjectStack): NonNullable<ProjectStack['moduleMemory']> {
  const out: NonNullable<ProjectStack['moduleMemory']> = {};
  for (const [trackId, per] of Object.entries(stack.moduleMemory ?? {})) {
    const track = stack.tracks.find((s) => s.id === trackId);
    out[trackId] = Object.fromEntries(
      Object.entries(per).map(([module, stored]) => {
        // `bruecken` (lvprojekt/2) is read as `bridges`.
        const g = moduleMemoryNamesToEnglish(stored);
        const blocks = [...g.blocks, ...(track?.workflow.blocks ?? [])];
        return [
          module,
          {
            ...g,
            connections: readConnections(blocks, g.connections),
            ...(g.bridges ? { bridges: readConnections(blocks, g.bridges) } : {}),
          },
        ];
      }),
    );
  }
  return out;
}

/** Parse, migrate and validate a `.lvstudio` (or older `.lvprojekt`) text. Throws `StapelFormatFehler` with a readable reason. */
export function parse(textContent: string): ProjectStack {
  let raw: unknown;
  try {
    raw = ownInsteadOfOffice(JSON.parse(textContent));
  } catch {
    throw new StackFormatError('Die Datei ist kein gültiges JSON.');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new StackFormatError('Die Datei enthält kein Projekt.');
  }
  if (typeof (raw as Raw).schemaVersion === 'string' && (raw as Raw).format === undefined) {
    throw new StackFormatError(
      'Das ist ein einzelnes Projekt (.gbn), keine Projektdatei mit Workflows. Es lässt sich als neues Projekt mit einem Workflow öffnen.',
    );
  }
  // The old default names of the phases become today's on opening (no format change: names are data).
  return renameOldDefaultPhases(validate(migrate(raw as Raw)));
}

/** What a text is: a stack, a classic single project, or neither. Reads, never throws. */
export function fileKind(textContent: string): 'lvstudio' | 'gbn' | 'unbekannt' {
  try {
    const raw = JSON.parse(textContent) as Raw;
    // A project file under either name.
    if (typeof raw?.format === 'string' && /^(lvstudio|lvprojekt)\//.test(raw.format)) return 'lvstudio';
    if (typeof raw?.schemaVersion === 'string' && raw.schemaVersion.startsWith('gbn/'))
      return 'gbn';
  } catch {
    // not JSON
  }
  return 'unbekannt';
}

export interface WrapOptions {
  now: string;
  who?: string;
  /** Name of the one Gewerk. Defaults to „Gewerk“: a .gbn does not say which trade it is. */
  trade?: string;
  filename?: string;
}

/**
 * Wrap a classic single project (`.gbn`, already parsed and migrated by
 * `parseProject` in @lv-studio/core) into a new stack: one Gewerk, one LV-Erstellung holding the
 * project as its content. The `.gbn` stored no workflow, so the LV track's graph gets one Workflow
 * node „Mengen“ with the default chain every `.gbn` project was computed with (`lvprojekt/4`).
 */
export function wrapGbn(project: unknown, e: WrapOptions): ProjectStack {
  const p = object(project, 'projekt');
  if (typeof p.schemaVersion !== 'string' || !p.schemaVersion.startsWith('gbn/')) {
    throw new StackFormatError(
      'Das ist kein LV-Studio-Projekt (.gbn): die Versionsangabe fehlt.',
    );
  }
  const name = typeof p.name === 'string' && p.name.trim() ? p.name.trim() : 'Projekt';
  const tradeName = e.trade?.trim() || 'Gewerk';
  const tradeId = slug(tradeName);
  const trackId = `${tradeId}/lv-erstellung`;
  const node = workflowKindNode('quantities');
  const workflow = {
    ...emptyWorkflow(`LV-Erstellung · ${tradeName}`),
    id: trackId,
    blocks: [{ ...node, config: { ...node.config, workflow: { ...defaultWorkflow(), id: 'workflow' } } }],
  };
  const track: Track = {
    id: trackId,
    phase: 'lv-erstellung',
    trade: tradeId,
    name: 'LV-Erstellung',
    workflow,
    content: project,
    steps: stepsFromWorkflow(workflow, undefined, 'lv-erstellung'),
    processed: {},
    notes: [],
    created: e.now,
    changed: e.now,
  };
  const stack: ProjectStack = {
    format: STACK_FORMAT,
    id: slug(name),
    name,
    template: 'leer',
    phases: DEFAULT_PROCESS_PHASES.map((p) => ({ ...p })),
    trades: [{ id: tradeId, name: tradeName }],
    tracks: [track],
    inflows: [],
    outputs: [],
    openItems: [],
    snapshots: [],
    tools: {},
    hints: [],
    log: [],
    created: e.now,
    changed: e.now,
  };
  return withLog(
    stack,
    { now: e.now, who: e.who ?? 'planer' },
    `Einzelprojekt${e.filename ? ` „${e.filename}“` : ''} (${p.schemaVersion}) als Projekt mit einem Workflow geöffnet`,
    trackId,
  );
}
