import { catchUp } from './flow.js';
import { processPhaseById, outputLabel, PROCESS_PHASE_OF, PHASES, phaseIdOfTrack, phaseIndex, phaseOf, phasesOf } from './phases.js';
import { tradeById, trackById, trackTitle } from './stack.js';
import type {
  ProcessPhase,
  Task,
  TaskGroup,
  Trade,
  CatchUp,
  PhaseDefinition,
  PhaseKey,
  ProjectStack,
  Step,
  Track,
  TrackState,
} from './types.js';

/**
 * What the three project views and the two switches show — derived, never
 * stored. Both apps read these, so Stapel and Reiter cannot drift apart.
 */

/* ---------- state of a Spur ---------- */

/**
 * The state of one Spur, from its steps and the Nachziehen report.
 *
 * Precedence, strongest first: **fehlt > nachziehen > zu tun > wartet > fertig**.
 * - `fehlt`: a step lacks its input; the Spur cannot produce what others read.
 * - `nachziehen`: an incoming output is newer than what the Spur worked with.
 *   It ranks above „zu tun“ because work done on stale input may be wasted.
 * - `zu tun`: a step is open.
 * - `wartet`: a step waits (on another Spur, or on a module that does not exist yet).
 *   A Spur without any steps also waits: „fertig“ needs evidence.
 * - `fertig`: every step is done.
 */
export function trackState(stack: ProjectStack, trackId: string): TrackState {
  const track = trackById(stack, trackId);
  return stateFrom(track.steps, catchUp(stack, trackId).length > 0);
}

export function stateFrom(steps: Step[], toCatchUp: boolean): TrackState {
  if (steps.some((s) => s.state === 'fehlt')) return 'fehlt';
  if (toCatchUp) return 'nachziehen';
  if (steps.some((s) => s.state === 'offen')) return 'zu tun';
  if (steps.length === 0 || steps.some((s) => s.state === 'wartet')) return 'wartet';
  return 'fertig';
}

/** States that announce work: the blue dot on the Stapel-Schalter, the count on a Gewerk. */
export function needsWork(state: TrackState): boolean {
  return state === 'fehlt' || state === 'nachziehen' || state === 'zu tun';
}

/** The state word as displayed („fertig“ reads „erledigt“ in a row, as in the prototypes). */
export const STATE_WORD: Readonly<Record<TrackState, string>> = {
  fertig: 'erledigt',
  'zu tun': 'zu tun',
  fehlt: 'fehlt',
  nachziehen: 'nachziehen',
  wartet: 'wartet',
  'nicht angelegt': 'noch nicht angelegt',
};

function tracksIn(stack: ProjectStack, phase: PhaseDefinition, trade: string | null): Track[] {
  return stack.tracks.filter(
    (s) =>
      s.phase === phase.key &&
      (phase.scope === 'projekt' ? s.trade === null : s.trade === trade),
  );
}

/** One state for several Spuren of a cell: the strongest one, by the precedence above. */
const RANK: TrackState[] = ['fehlt', 'nachziehen', 'zu tun', 'wartet', 'fertig', 'nicht angelegt'];
function strongest(stateList: TrackState[]): TrackState {
  if (stateList.length === 0) return 'nicht angelegt';
  return [...stateList].sort((a, b) => RANK.indexOf(a) - RANK.indexOf(b))[0] as TrackState;
}

function phaseName(stack: ProjectStack, trackId: string): string {
  const track = stack.tracks.find((s) => s.id === trackId);
  return track ? track.name : trackId;
}

/* ---------- the order: phases, and the workflow kinds within them ---------- */

/** One place in a view: a workflow kind within one phase. */
interface Place {
  def: PhaseDefinition;
  phaseId: string;
}

/**
 * Where a place stands. The phases follow the project's order, and within a phase the kinds keep
 * the data-flow order. Grundlagen and Offene Punkte, while they stand in the project-wide phase,
 * frame the rest — first and last, as the data flows.
 */
function rank(phaseList: readonly ProcessPhase[], p: Place): [number, number, number] {
  const frame = p.phaseId === 'projekt' && p.def.key === 'grundlagen' ? 0 : p.phaseId === 'projekt' && p.def.key === 'offen' ? 2 : 1;
  const i = phaseList.findIndex((a) => a.id === p.phaseId);
  return [frame, i < 0 ? phaseList.length : i, phaseIndex(p.def.key)];
}

const byRank = (a: { r: [number, number, number] }, b: { r: [number, number, number] }) => a.r[0] - b.r[0] || a.r[1] - b.r[1] || a.r[2] - b.r[2];

function ordered(stack: ProjectStack, places: Place[]): Place[] {
  const phaseList = phasesOf(stack);
  return places
    .map((p) => ({ p, r: rank(phaseList, p) }))
    .sort(byRank)
    .map((x) => x.p);
}

/** The phases a kind's workflows stand in; with `auchVorgabe` also its kind's phase. */
function placesFor(def: PhaseDefinition, tracks: readonly Track[], alsoPreset: boolean): Place[] {
  const ids = [...new Set(tracks.map(phaseIdOfTrack))];
  if (alsoPreset && !ids.includes(PROCESS_PHASE_OF[def.key])) ids.push(PROCESS_PHASE_OF[def.key]);
  return ids.map((phaseId) => ({ def, phaseId }));
}

const keyOf = (p: Place) => `${p.phaseId}:${p.def.key}`;

/* ---------- 4b Stapel ---------- */

export interface TrackShort {
  id: string;
  name: string;
  title: string;
  state: TrackState;
}

export interface StackRow {
  /** Unique in a view: `phaseId:kind` (a kind can stand in two phases). */
  key: string;
  phase: PhaseKey;
  /** The phase the row's workflows belong to: id and the project's name for it. */
  processPhaseId: string;
  processPhase: string;
  nr: string;
  label: string;
  projectWide: boolean;
  tracks: TrackShort[];
  /** The first Spur of the row (the one a click opens), or null when none exists. */
  track: string | null;
  state: TrackState;
  /** The line under the label: „geöffnet“, „2 Workflows“, „noch nicht angelegt“ or the state word. */
  subline: string;
  opened: boolean;
  steps: Step[];
  /** „aus Grundlagen · aktuell“, „aus Grundlagen · Raumliste 14.10.: 2 neu“. */
  inflows: string[];
  /** „→ Texte · Export“, or empty. Offene Punkte is left out: every Spur feeds it. */
  outflow: string;
}

function rowFor(
  stack: ProjectStack,
  phase: PhaseDefinition,
  trade: string | null,
  activeTrack: string | null,
  report: CatchUp[],
  phaseId: string = PROCESS_PHASE_OF[phase.key],
): StackRow {
  const tracks = tracksIn(stack, phase, trade).filter((s) => phaseIdOfTrack(s) === phaseId);
  const short: TrackShort[] = tracks.map((s) => ({
    id: s.id,
    name: s.name,
    title: trackTitle(stack, s),
    state: stateFrom(
      s.steps,
      report.some((n) => n.track === s.id),
    ),
  }));
  const first = tracks[0];
  const opened = !!activeTrack && tracks.some((s) => s.id === activeTrack);
  const state = strongest(short.map((k) => k.state));
  const unterzeile = opened
    ? 'geöffnet'
    : tracks.length > 1
      ? `${tracks.length} Workflows`
      : tracks.length === 0
        ? 'noch nicht angelegt'
        : STATE_WORD[state];
  const ids = new Set(tracks.map((s) => s.id));
  const inflows = stack.inflows
    .filter((z) => ids.has(z.to.track))
    .filter(
      (z, i, all) =>
        all.findIndex((y) => y.from.track === z.from.track && y.from.output === z.from.output) === i,
    )
    .map((z) => {
      const open = report.find(
        (n) => ids.has(n.track) && n.from === z.from.track && n.output === z.from.output,
      );
      return `aus ${phaseName(stack, z.from.track)} · ${open ? open.occasion : 'aktuell'}`;
    });
  const targets = [
    ...new Set(
      stack.inflows
        .filter((z) => ids.has(z.from.track))
        .map((z) => stack.tracks.find((s) => s.id === z.to.track))
        .filter((s): s is Track => !!s && s.phase !== 'offen')
        .sort((a, b) => phaseIndex(a.phase) - phaseIndex(b.phase))
        .map((s) => s.name),
    ),
  ];
  return {
    key: keyOf({ def: phase, phaseId }),
    phase: phase.key,
    processPhaseId: phaseId,
    processPhase: processPhaseById(stack, phaseId).name,
    nr: phase.nr,
    label: phase.label,
    projectWide: phase.scope === 'projekt',
    tracks: short,
    track: first?.id ?? null,
    state: state,
    subline: unterzeile,
    opened: opened,
    steps: first?.steps ?? [],
    inflows: inflows,
    outflow: targets.length ? `→ ${targets.join(' · ')}` : '',
  };
}

/**
 * The stack of one Gewerk, including the project-wide workflows: one row per kind and phase, in the
 * order of the phases (data-flow order within one). A kind without a workflow has its row in
 * its kind's phase, „noch nicht angelegt“.
 */
export function stackFor(
  stack: ProjectStack,
  tradeId: string,
  activeTrack: string | null = null,
): StackRow[] {
  const report = catchUp(stack);
  const places = PHASES.flatMap((def) => {
    const tracks = tracksIn(stack, def, tradeId);
    return placesFor(def, tracks, tracks.length === 0);
  });
  return ordered(stack, places).map((p) => rowFor(stack, p.def, tradeId, activeTrack, report, p.phaseId));
}

/* ---------- 4a Matrix ---------- */

export interface MatrixCell {
  key: string;
  /** The kind; `null` in the column of an empty phase. */
  phase: PhaseKey | null;
  tracks: TrackShort[];
  state: TrackState;
  word: string;
  /** Project-wide phase: one cell spanning every row. */
  projectWide: boolean;
  /** The column of an empty phase: one cell spanning every row, „leer“. */
  empty: boolean;
  /** For a spanning cell, true only in the first row, where the app renders it with rowSpan. */
  spanStart: boolean;
}

export interface MatrixRow {
  trade: Trade;
  /** Spuren of this Gewerk that need work (fehlt, nachziehen, zu tun). */
  open: number;
  cells: MatrixCell[];
}

export interface MatrixColumn {
  /** Unique: `phaseId:kind`, or the phase id alone for an empty phase. */
  key: string;
  /** The kind; `null` for an empty phase, which gets one column so it can be seen. */
  phase: PhaseKey | null;
  nr: string;
  label: string;
  projectWide: boolean;
  /** The name of the phase the column's workflows belong to (0058), and its id. */
  processPhase: string;
  processPhaseId: string;
  empty: boolean;
}

export interface Matrix {
  columns: MatrixColumn[];
  rows: MatrixRow[];
}

/**
 * The columns of the matrix: each kind in every phase one of its workflows stands in, and in
 * its kind's phase as long as a Gewerk (or, project-wide, the project) has none of that kind yet,
 * so it can be created there. A phase without any column gets one, „leer“. In the order of the
 * phases, data-flow order within one, Grundlagen and Offene Punkte framing.
 */
function matrixColumns(stack: ProjectStack): MatrixColumn[] {
  const places = PHASES.flatMap((def) => {
    const tracks = stack.tracks.filter(
      (s) => s.phase === def.key && (def.scope === 'projekt' ? s.trade === null : stack.trades.some((g) => g.id === s.trade)),
    );
    const missing =
      def.scope === 'projekt' ? tracks.length === 0 : stack.trades.length === 0 || stack.trades.some((g) => !tracks.some((s) => s.trade === g.id));
    return placesFor(def, tracks, missing);
  });
  const phaseList = phasesOf(stack);
  const taken = new Set(places.map((p) => p.phaseId));
  const entries: { r: [number, number, number]; column: MatrixColumn }[] = places.map((p) => ({
    r: rank(phaseList, p),
    column: {
      key: keyOf(p),
      phase: p.def.key,
      nr: p.def.nr,
      label: p.def.label,
      projectWide: p.def.scope === 'projekt',
      processPhase: processPhaseById(stack, p.phaseId).name,
      processPhaseId: p.phaseId,
      empty: false,
    },
  }));
  phaseList.forEach((a, i) => {
    if (taken.has(a.id)) return;
    entries.push({
      r: [1, i, -1],
      column: { key: a.id, phase: null, nr: '', label: 'leer', projectWide: false, processPhase: a.name, processPhaseId: a.id, empty: true },
    });
  });
  return entries.sort(byRank).map((e) => e.column);
}

/**
 * The phases over the columns, as runs of neighbouring columns (0058): LV-Erstellung over its
 * seven, then Vergabe, Bau, in the project's order. Project-wide stands at both ends, because
 * Grundlagen comes first in the data flow and Offene Punkte last. `leer`: a phase without workflows.
 */
export function phaseGroups(stack: ProjectStack): { id: string; name: string; columns: number; empty: boolean }[] {
  const out: { id: string; name: string; columns: number; empty: boolean }[] = [];
  for (const c of matrixColumns(stack)) {
    const latest = out.at(-1);
    if (latest && latest.id === c.processPhaseId) latest.columns += 1;
    else out.push({ id: c.processPhaseId, name: c.processPhase, columns: 1, empty: c.empty });
  }
  return out;
}

export function matrix(stack: ProjectStack): Matrix {
  const report = catchUp(stack);
  const columns = matrixColumns(stack);
  return {
    columns: columns,
    rows: stack.trades.map((trade, i) => {
      const cells = columns.map((c): MatrixCell => {
        if (c.phase === null) {
          return { key: c.key, phase: null, tracks: [], state: 'nicht angelegt', word: 'leer', projectWide: false, empty: true, spanStart: i === 0 };
        }
        const z = rowFor(stack, phaseOf(c.phase), trade.id, null, report, c.processPhaseId);
        return {
          key: c.key,
          phase: c.phase,
          tracks: z.tracks,
          state: z.state,
          word: z.tracks.length ? STATE_WORD[z.state] : '–',
          projectWide: z.projectWide,
          empty: false,
          spanStart: z.projectWide && i === 0,
        };
      });
      const open = cells
        .filter((c) => !c.projectWide && !c.empty)
        .reduce((n, c) => n + c.tracks.filter((s) => needsWork(s.state)).length, 0);
      return { trade: trade, open: open, cells: cells };
    }),
  };
}

/* ---------- 4c Aufgaben ---------- */

export const TASK_GROUP_ORDER: readonly TaskGroup[] = [
  'haelt auf',
  'nachziehen',
  'lese-lv',
  'offen',
];

export const TASK_GROUP_LABEL: Readonly<Record<TaskGroup, string>> = {
  'haelt auf': 'hält andere auf',
  nachziehen: 'nach Aktualisierung prüfen',
  'lese-lv': 'Lese-LV',
  offen: 'offen',
};

/** Spuren that read from this one, by name, Offene Punkte left out. */
function readersOf(stack: ProjectStack, trackId: string): Track[] {
  const ids = new Set(
    stack.inflows.filter((z) => z.from.track === trackId).map((z) => z.to.track),
  );
  return stack.tracks
    .filter((s) => ids.has(s.id) && s.phase !== 'offen')
    .sort((a, b) => phaseIndex(a.phase) - phaseIndex(b.phase));
}

/** A reader in a Wirkung sentence: „Bodenbelag: Mengen & Preise“, or the Spur name when project-wide. */
function readerName(stack: ProjectStack, track: Track): string {
  const trade = track.trade ? tradeById(stack, track.trade) : undefined;
  return trade ? `${trade.name}: ${track.name}` : track.name;
}

/**
 * The project-wide task list, sorted by Wirkung:
 * 1. „hält auf“ — a missing step in a Spur that other Spuren read from;
 * 2. „nachziehen“ — a newer input to look at;
 * 3. „lese-lv“ — open steps of Lese-LV Spuren and open comment points;
 * 4. „offen“ — every other open or missing step.
 * Inside a group: data-flow order, then Gewerk order.
 */
export function tasks(stack: ProjectStack): Task[] {
  const out: Task[] = [];
  for (const track of stack.tracks) {
    const reader = readersOf(stack, track.id);
    for (const step of track.steps) {
      if (step.state !== 'fehlt' && step.state !== 'offen') continue;
      const text = step.count ? `${step.label}: ${step.count}` : step.label;
      const blocking = step.state === 'fehlt' && reader.length > 0;
      const group: TaskGroup = blocking
        ? 'haelt auf'
        : track.phase === 'leselv'
          ? 'lese-lv'
          : 'offen';
      out.push({
        id: `${group}:${track.id}:${step.id}`,
        group: group,
        text: step.state === 'fehlt' ? `${text} fehlt` : text,
        track: track.id,
        trade: track.trade,
        phase: track.phase,
        effect: blocking
          ? `${reader.map((s) => readerName(stack, s)).join(', ')} ${reader.length === 1 ? 'wartet' : 'warten'} darauf`
          : '',
      });
    }
  }
  for (const n of catchUp(stack)) {
    const track = trackById(stack, n.track);
    const source = stack.tracks.find((s) => s.id === n.from);
    out.push({
      id: `nachziehen:${n.track}:${n.from}#${n.output}`,
      group: 'nachziehen',
      text: `${outputLabel(n.output)} aus ${source ? trackTitle(stack, source) : n.from} nachziehen`,
      track: n.track,
      trade: track.trade,
      phase: track.phase,
      effect: `${n.occasion} · Fassung ${n.current}, verarbeitet ${n.has === 0 ? 'noch keine' : n.has}`,
    });
  }
  for (const p of stack.openItems) {
    if (p.done || p.kind !== 'kommentar') continue;
    const track = p.track ? stack.tracks.find((s) => s.id === p.track) : undefined;
    out.push({
      id: `lese-lv:punkt:${p.id}`,
      group: 'lese-lv',
      text: p.oz ? `${p.oz}: ${p.topic}` : p.topic,
      track: track?.id ?? p.track ?? '',
      trade: track?.trade ?? null,
      phase: track?.phase ?? 'leselv',
      effect: '',
    });
  }
  const tradeRank = (g: string | null) =>
    g === null ? -1 : stack.trades.findIndex((x) => x.id === g);
  return out
    .map((a, i) => ({ a, i }))
    .sort(
      (x, y) =>
        TASK_GROUP_ORDER.indexOf(x.a.group) - TASK_GROUP_ORDER.indexOf(y.a.group) ||
        phaseIndex(x.a.phase) - phaseIndex(y.a.phase) ||
        tradeRank(x.a.trade) - tradeRank(y.a.trade) ||
        x.i - y.i,
    )
    .map((x) => x.a);
}

/** Tasks grouped in the order of `AUFGABEN_REIHENFOLGE`, empty groups left out. */
export function taskGroups(
  stack: ProjectStack,
): { group: TaskGroup; label: string; tasks: Task[] }[] {
  const every = tasks(stack);
  return TASK_GROUP_ORDER.map((group) => ({
    group: group,
    label: TASK_GROUP_LABEL[group],
    tasks: every.filter((a) => a.group === group),
  })).filter((g) => g.tasks.length > 0);
}

/* ---------- 4c Projektnetz ---------- */

export interface NetNode {
  id: string;
  label: string;
  phase: PhaseKey;
  trade: string | null;
  state: TrackState;
  /** Column = phase index (data-flow order). */
  column: number;
  /** Row = Gewerk index; -1 for project-wide Spuren. */
  row: number;
}

export interface NetEdge {
  from: string;
  to: string;
  output: string;
  label: string;
  /** The reading Spur has not caught up with this output. */
  catchUp: boolean;
}

export function projectNet(stack: ProjectStack): { nodes: NetNode[]; edges: NetEdge[] } {
  const report = catchUp(stack);
  return {
    nodes: stack.tracks.map((s) => ({
      id: s.id,
      label: trackTitle(stack, s),
      phase: s.phase,
      trade: s.trade,
      state: stateFrom(
        s.steps,
        report.some((n) => n.track === s.id),
      ),
      column: phaseIndex(s.phase),
      row: s.trade === null ? -1 : stack.trades.findIndex((g) => g.id === s.trade),
    })),
    edges: stack.inflows.map((z) => ({
      from: z.from.track,
      to: z.to.track,
      output: z.from.output,
      label: outputLabel(z.from.output),
      catchUp: report.some(
        (n) => n.track === z.to.track && n.from === z.from.track && n.output === z.from.output,
      ),
    })),
  };
}

/* ---------- the switches ---------- */

export interface ReiterTab {
  /** Unique: `phaseId:kind`. */
  key: string;
  nr: string;
  label: string;
  phase: PhaseKey;
  /** The Spur this tab opens for the Gewerk, or null when none exists. */
  track: string | null;
  active: boolean;
  /** The dot on the tab. */
  item: TrackState;
  /** The phase the tab's workflow belongs to, by the project's name (0058). */
  processPhase: string;
  /** The first tab of another phase than the one before: the layout sets it apart. */
  groupStart: boolean;
}

export interface SwitchModel {
  /** „Bodenbelag · Mengen & Preise“; just the Spur's name when no Gewerk is known. */
  label: string;
  /** The Gewerk shown, or null when the project has none. */
  trade: Trade | null;
  /** Heading of the opened switch: „Stapel · Bodenbelag“. */
  title: string;
  /** The Spuren of the Gewerk, one row per phase (same rows as the Stapel view). */
  tracks: StackRow[];
  /** The blue dot: another Spur of this Gewerk (or a project-wide one) needs work. */
  othersOpen: boolean;
  trades: { id: string; name: string; active: boolean; open: number }[];
  /** The Reiter: eleven tabs, 01 … 11, in the order of the phases. */
  tabs: ReiterTab[];
  /** The phases of the project without a workflow in this view: shown „leer“, to put one in. */
  emptyPhases: ProcessPhase[];
}

/**
 * The Stapel-Schalter and the Reiter in one model.
 *
 * The Gewerk is the active Spur's; for a project-wide Spur it is the `gewerk`
 * passed in (the one the planner last looked at), else the first Gewerk.
 */
export function switches(
  stack: ProjectStack,
  activeTrack: string | null,
  tradeId?: string | null,
): SwitchModel {
  const active = activeTrack ? stack.tracks.find((s) => s.id === activeTrack) : undefined;
  const trade =
    (active?.trade ? tradeById(stack, active.trade) : undefined) ??
    (tradeId ? tradeById(stack, tradeId) : undefined) ??
    stack.trades[0] ??
    null;
  const rowList = stackFor(stack, trade?.id ?? '', active?.id ?? null);
  const othersOpen = rowList.some((z) =>
    z.tracks.some((s) => s.id !== active?.id && needsWork(s.state)),
  );
  const m = matrix(stack);
  return {
    label: active
      ? trade
        ? `${trade.name} · ${active.name}`
        : active.name
      : (trade?.name ?? stack.name),
    trade: trade,
    title: trade ? `Stapel · ${trade.name}` : 'Stapel',
    tracks: rowList,
    othersOpen: othersOpen,
    trades: m.rows.map((z) => ({
      id: z.trade.id,
      name: z.trade.name,
      active: z.trade.id === trade?.id,
      open: z.open,
    })),
    emptyPhases: phasesOf(stack).filter((a) => !rowList.some((z) => z.processPhaseId === a.id)),
    tabs: rowList.map((z, i) => ({
      key: z.key,
      nr: z.nr,
      label: z.label,
      phase: z.phase,
      processPhase: z.processPhase,
      groupStart: i > 0 && z.processPhaseId !== rowList[i - 1]?.processPhaseId,
      track: z.opened ? (active?.id ?? z.track) : z.track,
      active: z.opened,
      item: z.state,
    })),
  };
}
