import type { Workflow } from '@lv-studio/workflow';
import { DEFAULT_PROCESS_PHASES, isOldLvKind, outputLabel, phaseIndex, phaseOf } from './phases.js';
import { lvTrackOf } from './lv-track.js';
import { stepsFromWorkflow, waitingSteps } from './steps.js';
import {
  type OutputName,
  type Result,
  type Trade,
  type LogEntry,
  type PhaseKey,
  type ProjectStack,
  type ProjectTemplateKey,
  type Step,
  type Track,
  STACK_FORMAT,
  type When,
  type Inflow,
} from './types.js';
import { projectTemplate, startWorkflow, inflowRules } from './templates.js';

/**
 * Building and changing the stack.
 *
 * Every function returns a new object and appends one line to the log; none
 * reads a clock (`wann.now` is injected). Ids are derived from names and
 * phases, so the same calls give the same stack — tests and diffs stay stable.
 *
 * Refusals that a planner can cause (a cycle, a Spur something still reads
 * from) come back as `{ ok: false, grund }` in German; an id that does not
 * exist is a programming error and throws `StapelFehler`.
 */
export class StackError extends Error {
  override name = 'StapelFehler';
}

/* ---------- small helpers ---------- */

export function slug(text: string): string {
  const base = text
    .trim()
    .toLowerCase()
    .replace(/ä/g, 'ae')
    .replace(/ö/g, 'oe')
    .replace(/ü/g, 'ue')
    .replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return base || 'x';
}

export function freeId(base: string, awarded: Iterable<string>): string {
  const set = new Set(awarded);
  if (!set.has(base)) return base;
  let n = 2;
  while (set.has(`${base}-${n}`)) n += 1;
  return `${base}-${n}`;
}

/** Key in `Track.processed` for an incoming output: `<spur>#<ausgang>`. */
export function inflowKey(track: string, output: OutputName): string {
  return `${track}#${output}`;
}

export function trackById(stack: ProjectStack, id: string): Track {
  const track = stack.tracks.find((s) => s.id === id);
  if (!track) throw new StackError(`Workflow „${id}“ ist nicht im Projekt.`);
  return track;
}

export function tradeById(stack: ProjectStack, id: string): Trade | undefined {
  return stack.trades.find((g) => g.id === id);
}

/** „Bodenbelag · Mengen & Preise“, or „Grundlagen“ for a project-wide Spur. */
export function trackTitle(stack: ProjectStack, track: Track): string {
  const trade = track.trade ? tradeById(stack, track.trade) : undefined;
  return trade ? `${trade.name} · ${track.name}` : track.name;
}

/** Append a log line and stamp `geaendert`. The only way anything enters the log. */
export function withLog(
  stack: ProjectStack,
  when: When,
  what: string,
  track?: string,
): ProjectStack {
  const entry: LogEntry = { at: when.now, who: when.who ?? 'planer', what: what };
  if (track) entry.track = track;
  return { ...stack, log: [...stack.log, entry], changed: when.now };
}

export function replaceTrack(
  stack: ProjectStack,
  id: string,
  change: (track: Track) => Track,
): ProjectStack {
  trackById(stack, id);
  return { ...stack, tracks: stack.tracks.map((s) => (s.id === id ? change(s) : s)) };
}

/* ---------- creating ---------- */

export interface TradeInput {
  name: string;
  lotNr?: string;
  costGroup?: string;
}

export interface NewStack {
  name: string;
  template: ProjectTemplateKey;
  trades: (string | TradeInput)[];
  now: string;
  who?: string;
  /** Defaults to a slug of the name. */
  id?: string;
}

function initialSteps(phase: PhaseKey, workflow: Workflow): Step[] {
  return workflow.blocks.length > 0
    ? stepsFromWorkflow(workflow, undefined, phase)
    : waitingSteps(phase);
}

function newTrack(
  stack: ProjectStack,
  phase: PhaseKey,
  trade: string | null,
  name: string,
  now: string,
): Track {
  const id = freeId(
    trade ? `${trade}/${phase}` : phase,
    stack.tracks.map((s) => s.id),
  );
  const tradeName = trade ? tradeById(stack, trade)?.name : undefined;
  const workflow = {
    ...startWorkflow(stack.template, phase, tradeName ? `${name} · ${tradeName}` : name),
    id,
  };
  return {
    id,
    phase,
    trade: trade,
    name,
    workflow,
    steps: initialSteps(phase, workflow),
    processed: {},
    notes: [],
    created: now,
    changed: now,
  };
}

function hasInflow(
  stack: ProjectStack,
  from: string,
  output: OutputName,
  after: string,
): boolean {
  return stack.inflows.some(
    (z) => z.from.track === from && z.from.output === output && z.to.track === after,
  );
}

/** Do two Spuren belong together for a template rule? Same Gewerk, or one is project-wide. */
function belongTogether(a: Track, b: Track): boolean {
  return a.trade === null || b.trade === null || a.trade === b.trade;
}

/** Add the template's Zuflüsse that touch `neu` (silently skipping one that would close a cycle). */
function wireUp(stack: ProjectStack, created: Track): ProjectStack {
  let out = stack;
  for (const rule of inflowRules(stack.template)) {
    for (const others of out.tracks) {
      if (others.id === created.id || !belongTogether(others, created)) continue;
      const pairs: [Track, Track][] = [];
      if (rule.from === created.phase && rule.to === others.phase) pairs.push([created, others]);
      if (rule.to === created.phase && rule.from === others.phase) pairs.push([others, created]);
      for (const [von, after] of pairs) {
        if (hasInflow(out, von.id, rule.output, after.id)) continue;
        if (inflowProblem(out, von.id, rule.output, after.id)) continue;
        out = {
          ...out,
          inflows: [
            ...out.inflows,
            { from: { track: von.id, output: rule.output }, to: { track: after.id } },
          ],
        };
      }
    }
  }
  return out;
}

function insertTrack(
  stack: ProjectStack,
  phase: PhaseKey,
  trade: string | null,
  name: string,
  now: string,
): { stack: ProjectStack; track: Track } {
  const track = newTrack(stack, phase, trade, name, now);
  return { stack: wireUp({ ...stack, tracks: [...stack.tracks, track] }, track), track: track };
}

export function createStack(input: NewStack): ProjectStack {
  const template = projectTemplate(input.template);
  const when: When = { now: input.now, who: input.who ?? 'planer' };
  let stack: ProjectStack = {
    format: STACK_FORMAT,
    id: input.id ?? slug(input.name),
    name: input.name,
    template: input.template,
    phases: DEFAULT_PROCESS_PHASES.map((p) => ({ ...p })),
    trades: [],
    tracks: [],
    inflows: [],
    outputs: [],
    openItems: [],
    snapshots: [],
    tools: {},
    hints: [],
    log: [],
    created: input.now,
    changed: input.now,
  };
  stack = withLog(stack, when, `Projekt „${input.name}“ angelegt (Vorlage ${template.label})`);
  for (const phase of template.project) {
    stack = insertTrack(stack, phase, null, phaseOf(phase).label, input.now).stack;
  }
  for (const g of input.trades) {
    const r = addTrade(stack, typeof g === 'string' ? { name: g } : g, when);
    if (r.ok) stack = r.stack;
  }
  return stack;
}

/** Add a Gewerk with the template's Spuren for it, wired to what is there. */
export function addTrade(stack: ProjectStack, input: TradeInput, when: When): Result {
  const name = input.name.trim();
  if (!name) return { ok: false, reason: 'Ein Gewerk braucht einen Namen.' };
  if (stack.trades.some((g) => g.name.toLowerCase() === name.toLowerCase())) {
    return { ok: false, reason: `Das Gewerk „${name}“ gibt es in diesem Projekt schon.` };
  }
  const trade: Trade = {
    id: freeId(
      slug(name),
      stack.trades.map((g) => g.id),
    ),
    name,
  };
  if (input.lotNr) trade.lot = input.lotNr;
  if (input.costGroup) trade.costGroup = input.costGroup;
  let out: ProjectStack = { ...stack, trades: [...stack.trades, trade] };
  for (const phase of projectTemplate(stack.template).trade) {
    out = insertTrack(out, phase, trade.id, phaseOf(phase).label, when.now).stack;
  }
  return { ok: true, stack: withLog(out, when, `Gewerk „${name}“ angelegt`) };
}

/** Why `name` cannot be the name of the Vergabeeinheit `id` (empty, or another one's), or `null`. */
export function tradeNameProblem(stack: ProjectStack, id: string, name: string): string | null {
  const wanted = name.trim();
  if (!wanted) return 'Eine Vergabeeinheit braucht einen Namen.';
  const other = stack.trades.find((g) => g.id !== id && g.name.trim().toLowerCase() === wanted.toLowerCase());
  return other ? `Die Vergabeeinheit „${other.name}“ gibt es in diesem Projekt schon.` : null;
}

/**
 * Rename a Gewerk (a Vergabeeinheit). Its id stays, so every Workflow, wire and file that names it
 * keeps naming it; whatever shows the name reads it from here. Same name: nothing changes and nothing
 * is logged. An empty name or one another VE has (upper and lower case as one) is refused.
 */
export function renameTrade(stack: ProjectStack, id: string, name: string, when: When): Result {
  const old = tradeById(stack, id);
  if (!old) throw new StackError(`Vergabeeinheit „${id}“ ist nicht im Projekt.`);
  const wanted = name.trim();
  if (wanted === old.name) return { ok: true, stack };
  const problem = tradeNameProblem(stack, id, wanted);
  if (problem) return { ok: false, reason: problem };
  const out: ProjectStack = { ...stack, trades: stack.trades.map((g) => (g.id === id ? { ...g, name: wanted } : g)) };
  return { ok: true, stack: withLog(out, when, `Vergabeeinheit „${old.name}“ umbenannt in „${wanted}“`) };
}

export interface TrackInput {
  phase: PhaseKey;
  /** Gewerk id; `null` for a project-wide phase. */
  trade: string | null;
  name?: string;
}

/**
 * Add a Spur (a phase the template left out, a second Vergabe). It is wired by the template's rules.
 * The old LV kinds are not offered (`lvprojekt/4`): they are Workflow nodes in the LV
 * track; and a Gewerk has one LV track.
 */
export function addTrack(stack: ProjectStack, input: TrackInput, when: When): Result {
  const phase = phaseOf(input.phase);
  if (isOldLvKind(phase.key)) {
    return {
      ok: false,
      reason: `„${phase.label}“ ist ein Workflow in der LV-Erstellung des Gewerks, kein eigener Workflow. Im Baukasten der LV-Erstellung lässt er sich hinzufügen.`,
    };
  }
  if (phase.key === 'lv-erstellung' && input.trade !== null && lvTrackOf(stack, input.trade)) {
    return { ok: false, reason: 'Dieses Gewerk hat schon eine LV-Erstellung. Weitere Workflows kommen in ihren Baukasten.' };
  }
  if (phase.scope === 'projekt' && input.trade !== null) {
    return {
      ok: false,
      reason: `„${phase.label}“ gilt für das ganze Projekt, nicht für ein Gewerk.`,
    };
  }
  if (phase.scope === 'gewerk') {
    if (input.trade === null) {
      return {
        ok: false,
        reason: `„${phase.label}“ gehört zu einem Gewerk. Bitte ein Gewerk wählen.`,
      };
    }
    if (!tradeById(stack, input.trade)) {
      return { ok: false, reason: 'Dieses Gewerk ist nicht im Projekt.' };
    }
  }
  const name = input.name?.trim() || phase.label;
  const r = insertTrack(stack, phase.key, input.trade, name, when.now);
  return {
    ok: true,
    stack: withLog(r.stack, when, `Workflow „${trackTitle(r.stack, r.track)}“ angelegt`, r.track.id),
  };
}

export function renameSpur(stack: ProjectStack, id: string, name: string, when: When): Result {
  const track = trackById(stack, id);
  const created = name.trim();
  if (!created) return { ok: false, reason: 'Ein Workflow braucht einen Namen.' };
  if (created === track.name) return { ok: true, stack: stack };
  const out = replaceTrack(stack, id, (s) => ({
    ...s,
    name: created,
    workflow: { ...s.workflow, name: created },
    changed: when.now,
  }));
  return { ok: true, stack: withLog(out, when, `Workflow „${track.name}“ umbenannt in „${created}“`, id) };
}

/** Why a Spur cannot be removed, or `null`. Handing hints to Offene Punkte does not count as consuming. */
export function removeTrackProblem(stack: ProjectStack, id: string): string | null {
  const track = stack.tracks.find((s) => s.id === id);
  if (!track) return 'Workflow nicht im Projekt.';
  const reader = stack.inflows
    .filter((z) => z.from.track === id)
    .map((z) => stack.tracks.find((s) => s.id === z.to.track))
    .filter((s): s is Track => !!s && s.phase !== 'offen');
  if (reader.length > 0) {
    const nameList = [...new Set(reader.map((s) => trackTitle(stack, s)))].join(', ');
    return `„${trackTitle(stack, track)}“ wird noch gelesen von: ${nameList}. Erst diese Zuflüsse lösen.`;
  }
  return null;
}

/**
 * Remove a Spur that nothing reads from. Its incoming Zuflüsse go with it;
 * its published outputs stay in `ausgaenge` as history, and the log says so.
 */
export function removeSpur(stack: ProjectStack, id: string, when: When): Result {
  const problem = removeTrackProblem(stack, id);
  if (problem) return { ok: false, reason: problem };
  const track = trackById(stack, id);
  const title = trackTitle(stack, track);
  const out: ProjectStack = {
    ...stack,
    tracks: stack.tracks.filter((s) => s.id !== id),
    inflows: stack.inflows.filter((z) => z.from.track !== id && z.to.track !== id),
  };
  return { ok: true, stack: withLog(out, when, `Workflow „${title}“ entfernt`, id) };
}

/* ---------- Zuflüsse ---------- */

function reachable(stack: ProjectStack, start: string, target: string): boolean {
  const seen = new Set<string>();
  const pending = [start];
  while (pending.length > 0) {
    const current = pending.pop() as string;
    if (current === target) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const z of stack.inflows) if (z.from.track === current) pending.push(z.to.track);
  }
  return false;
}

/** Why a Zufluss cannot be made, in the planner's words. `null` means it can (like `connectionProblem`). */
export function inflowProblem(
  stack: ProjectStack,
  from: string,
  output: OutputName,
  after: string,
): string | null {
  if (from === after) return 'Ein Workflow kann sich nicht selbst speisen.';
  const a = stack.tracks.find((s) => s.id === from);
  const b = stack.tracks.find((s) => s.id === after);
  if (!a || !b) return 'Workflow nicht im Projekt.';
  if (!output.trim()) return 'Der Zufluss braucht einen benannten Ausgang.';
  if (hasInflow(stack, from, output, after)) return 'Dieser Zufluss besteht bereits.';
  if (reachable(stack, after, from)) {
    return `Das ergäbe einen Kreis: „${trackTitle(stack, b)}“ speist bereits „${trackTitle(stack, a)}“.`;
  }
  return null;
}

export function connectInflow(
  stack: ProjectStack,
  from: string,
  output: OutputName,
  after: string,
  when: When,
): Result {
  const problem = inflowProblem(stack, from, output, after);
  if (problem) return { ok: false, reason: problem };
  const inflow: Inflow = { from: { track: from, output: output }, to: { track: after } };
  const out = { ...stack, inflows: [...stack.inflows, inflow] };
  const title = `${trackTitle(stack, trackById(stack, from))} → ${trackTitle(stack, trackById(stack, after))}`;
  return {
    ok: true,
    stack: withLog(out, when, `Zufluss ${outputLabel(output)}: ${title}`, after),
  };
}

export function disconnectInflow(
  stack: ProjectStack,
  from: string,
  output: OutputName,
  after: string,
  when: When,
): Result {
  if (!hasInflow(stack, from, output, after))
    return { ok: false, reason: 'Diesen Zufluss gibt es nicht.' };
  const out: ProjectStack = {
    ...stack,
    inflows: stack.inflows.filter(
      (z) => !(z.from.track === from && z.from.output === output && z.to.track === after),
    ),
  };
  const title = `${trackTitle(stack, trackById(stack, from))} → ${trackTitle(stack, trackById(stack, after))}`;
  return {
    ok: true,
    stack: withLog(out, when, `Zufluss ${outputLabel(output)} gelöst: ${title}`, after),
  };
}

/* ---------- content ---------- */

function equal(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** The Fahrplan as the app reports it. Unchanged steps change nothing and log nothing. */
export function setSteps(
  stack: ProjectStack,
  trackId: string,
  steps: Step[],
  when: When,
): ProjectStack {
  const track = trackById(stack, trackId);
  if (equal(track.steps, steps)) return stack;
  const out = replaceTrack(stack, trackId, (s) => ({
    ...s,
    steps: steps.map((x) => ({ ...x })),
    changed: when.now,
  }));
  const short = steps.map((s) => `${s.label} ${s.state}`).join(', ');
  return withLog(out, when, `Fahrplan ${trackTitle(stack, track)}: ${short}`, trackId);
}

/** Store the Spur's project (a plain `.gbn` object). `undefined` empties it. */
export function setContent(
  stack: ProjectStack,
  trackId: string,
  content: unknown,
  when: When,
): ProjectStack {
  const track = trackById(stack, trackId);
  if (equal(track.content, content)) return stack;
  const out = replaceTrack(stack, trackId, (s) => {
    const { content: _alt, ...rest } = s;
    return content === undefined
      ? { ...rest, changed: when.now }
      : { ...rest, content: content, changed: when.now };
  });
  return withLog(out, when, `Inhalt ${trackTitle(stack, track)} gespeichert`, trackId);
}

/** Store the Spur's workflow as edited in the Baukasten. */
export function setWorkflow(
  stack: ProjectStack,
  trackId: string,
  workflow: Workflow,
  when: When,
): ProjectStack {
  const track = trackById(stack, trackId);
  if (equal(track.workflow, workflow)) return stack;
  const out = replaceTrack(stack, trackId, (s) => ({ ...s, workflow, changed: when.now }));
  return withLog(
    out,
    when,
    `Workflow ${trackTitle(stack, track)}: ${workflow.blocks.length} ${workflow.blocks.length === 1 ? 'Baustein' : 'Bausteine'}`,
    trackId,
  );
}

/** Spuren of one Gewerk (plus the project-wide ones) in data-flow order. */
export function tracksFor(stack: ProjectStack, trade: string | null): Track[] {
  return stack.tracks
    .filter((s) => s.trade === null || s.trade === trade)
    .sort((a, b) => phaseIndex(a.phase) - phaseIndex(b.phase));
}
