import { PROCESS_PHASE_OF, phaseIdOfTrack, phaseLockOf, phasesOf, processPhaseById } from './phases.js';
import { freeId, withLog, StackError, slug, trackTitle } from './stack.js';
import type { ProcessPhase, Result, ProjectStack, Track, When } from './types.js';

/**
 * Editing the phases of a project:
 * anlegen, umbenennen, verschieben, entfernen. The list stays in `ProjectStack.phases`
 * (`lvprojekt/2`, `{ id, name, order }`), so no new file format is needed.
 *
 * Every change works on the project's effective list (`phasenVon`, which adds a default phase a
 * workflow still needs), writes it back numbered 1 … n and appends one log line. A refusal comes
 * back as `{ ok: false, grund }` in German; an id that is not in the project throws `StapelFehler`.
 * Only an empty phase can be removed: a workflow is never left without its phase.
 *
 * A workflow can be put into any phase of the project (`setWorkflowPhase`,
 * `Track.phaseId`); without that it stays in its kind's phase. A locked phase (`phaseLockOf`: the
 * LV-Erstellung and the old LV kinds by their kind, any other workflow when the planner locked it, `setWorkflowPhaseLock`)
 * does not move.
 */

/** The result of `createPhase`: the new phase's id, so a caller (the Palette) can go on with it. */
export type PhaseCreated = { ok: true; stack: ProjectStack; id: string } | { ok: false; reason: string };

export interface NewPhase {
  name: string;
  /** Insert after this phase; missing: at the end. */
  after?: string;
  /** A wished id (e.g. from a palette file); taken when it is free, otherwise derived from the name. */
  id?: string;
}

export type PhaseDirection = 'hoch' | 'runter';

function withPhases(stack: ProjectStack, phaseList: readonly ProcessPhase[]): ProjectStack {
  return { ...stack, phases: phaseList.map((p, i) => ({ id: p.id, name: p.name, order: i + 1 })) };
}

function phaseById(stack: ProjectStack, id: string): ProcessPhase {
  const p = phasesOf(stack).find((x) => x.id === id);
  if (!p) throw new StackError(`Phase „${id}“ ist nicht im Projekt.`);
  return p;
}

/** The workflows (Spuren) that belong to a phase, in the order of the project. */
export function workflowsOfPhase(stack: ProjectStack, id: string): Track[] {
  return stack.tracks.filter((s) => phaseIdOfTrack(s) === id);
}

function trackById(stack: ProjectStack, trackId: string): Track {
  const track = stack.tracks.find((s) => s.id === trackId);
  if (!track) throw new StackError(`Workflow „${trackId}“ ist nicht im Projekt.`);
  return track;
}

/**
 * Why a workflow's phase cannot be changed now, in German, or `null`: the LV-Erstellung and a
 * workflow of an old LV kind (part of the LV-Erstellung) belong to the Ausschreibung always (named
 * as the project names that phase), a locked one until it is unlocked.
 */
export function phaseLockReason(stack: ProjectStack, trackId: string): string | null {
  const track = trackById(stack, trackId);
  const lock = phaseLockOf(track);
  if (lock === 'kind') {
    const what = track.phase === 'lv-erstellung' ? 'eine LV-Erstellung' : 'ein Workflow der LV-Erstellung';
    return `„${trackTitle(stack, track)}“ ist ${what} und gehört immer zur Phase „${processPhaseById(stack, PROCESS_PHASE_OF[track.phase]).name}“.`;
  }
  if (lock === 'set') return `Die Phase von „${trackTitle(stack, track)}“ ist gesperrt. Zum Ändern zuerst entsperren.`;
  return null;
}

/**
 * Put a workflow (Spur) into a phase of the project. The phase of its kind is the default and
 * is not written down (`phaseId` is dropped), any other is. Same phase: nothing changes and nothing
 * is logged. A phase not in the project is refused, so is a locked workflow (`phaseLockReason`);
 * an unknown Spur throws `StapelFehler`.
 */
export function setWorkflowPhase(stack: ProjectStack, trackId: string, phaseId: string, when: When): Result {
  const track = trackById(stack, trackId);
  const phaseList = phasesOf(stack);
  const target = phaseList.find((p) => p.id === phaseId);
  if (!target) return { ok: false, reason: 'Diese Phase ist nicht im Projekt.' };
  const previous = phaseIdOfTrack(track);
  if (previous === phaseId) return { ok: true, stack: stack };
  const locked = phaseLockReason(stack, trackId);
  if (locked) return { ok: false, reason: locked };
  const old = phaseList.find((p) => p.id === previous);
  const { phaseId: _weg, ...without } = track;
  const created: Track = PROCESS_PHASE_OF[track.phase] === phaseId ? without : { ...without, phaseId };
  const tracks = stack.tracks.map((s) => (s.id === trackId ? { ...created, changed: when.now } : s));
  const merged = { ...stack, tracks: tracks };
  // Written back as the effective list after the move, so a default phase only the moved workflow
  // needed is not kept, and the target is in the file even when it was only a default.
  return {
    ok: true,
    stack: withLog(
      withPhases(merged, phasesOf(merged)),
      when,
      `Workflow „${trackTitle(stack, track)}“ der Phase „${target.name}“ zugeordnet${old ? ` (vorher „${old.name}“)` : ''}`,
      trackId,
    ),
  };
}

/**
 * Lock or unlock a workflow's phase. Locked, `setWorkflowPhase` refuses to move it; the flag is
 * written only while locked (`phaseLocked: true`). The LV-Erstellung (and an old LV kind) is locked by its kind: locking it
 * changes nothing, unlocking it is refused. Same state: nothing changes and nothing is logged. An
 * unknown Spur throws `StapelFehler`.
 */
export function setWorkflowPhaseLock(stack: ProjectStack, trackId: string, locked: boolean, when: When): Result {
  const track = trackById(stack, trackId);
  const lock = phaseLockOf(track);
  if (lock === 'kind') return locked ? { ok: true, stack } : { ok: false, reason: phaseLockReason(stack, trackId) as string };
  if ((lock === 'set') === locked) return { ok: true, stack };
  const { phaseLocked: _weg, ...without } = track;
  const created: Track = locked ? { ...without, phaseLocked: true } : without;
  const tracks = stack.tracks.map((s) => (s.id === trackId ? { ...created, changed: when.now } : s));
  const phase = processPhaseById(stack, phaseIdOfTrack(track)).name;
  return {
    ok: true,
    stack: withLog({ ...stack, tracks }, when, `Phase von Workflow „${trackTitle(stack, track)}“ ${locked ? 'gesperrt' : 'entsperrt'} („${phase}“)`, trackId),
  };
}

/** Why a name cannot be a phase's name, or `null`. `ausser`: the phase being renamed. */
export function phaseNameProblem(stack: ProjectStack, name: string, except?: string): string | null {
  const created = name.trim();
  if (!created) return 'Eine Phase braucht einen Namen.';
  const equal = phasesOf(stack).find((p) => p.id !== except && p.name.trim().toLocaleLowerCase('de') === created.toLocaleLowerCase('de'));
  return equal ? `Eine Phase „${equal.name}“ gibt es schon.` : null;
}

/** Add a phase. Returns its id; refused when the name is empty or taken. */
export function createPhase(stack: ProjectStack, input: NewPhase, when: When): PhaseCreated {
  const problem = phaseNameProblem(stack, input.name);
  if (problem) return { ok: false, reason: problem };
  const name = input.name.trim();
  const phaseList = phasesOf(stack);
  const awarded = phaseList.map((p) => p.id);
  const wish = input.id?.trim();
  const id = wish && !awarded.includes(wish) ? wish : freeId(slug(name), awarded);
  let insertAt = phaseList.length;
  if (input.after !== undefined) {
    phaseById(stack, input.after);
    insertAt = phaseList.findIndex((p) => p.id === input.after) + 1;
  }
  const created = [...phaseList.slice(0, insertAt), { id, name, order: 0 }, ...phaseList.slice(insertAt)];
  return { ok: true, id, stack: withLog(withPhases(stack, created), when, `Phase „${name}“ angelegt`) };
}

/** Rename a phase. Same name: nothing changes and nothing is logged. */
export function renamePhase(stack: ProjectStack, id: string, name: string, when: When): Result {
  const old = phaseById(stack, id);
  const created = name.trim();
  if (created === old.name) return { ok: true, stack: stack };
  const problem = phaseNameProblem(stack, created, id);
  if (problem) return { ok: false, reason: problem };
  const phaseList = phasesOf(stack).map((p) => (p.id === id ? { ...p, name: created } : p));
  return { ok: true, stack: withLog(withPhases(stack, phaseList), when, `Phase „${old.name}“ umbenannt in „${created}“`) };
}

/** Move a phase one place up or down in the order. */
export function movePhase(stack: ProjectStack, id: string, direction: PhaseDirection, when: When): Result {
  const p = phaseById(stack, id);
  const phaseList = phasesOf(stack);
  const i = phaseList.findIndex((x) => x.id === id);
  const j = direction === 'hoch' ? i - 1 : i + 1;
  if (j < 0) return { ok: false, reason: `„${p.name}“ steht schon an erster Stelle.` };
  if (j >= phaseList.length) return { ok: false, reason: `„${p.name}“ steht schon an letzter Stelle.` };
  const created = [...phaseList];
  [created[i], created[j]] = [created[j] as ProcessPhase, created[i] as ProcessPhase];
  const whereTo = direction === 'hoch' ? 'nach oben' : 'nach unten';
  return { ok: true, stack: withLog(withPhases(stack, created), when, `Phase „${p.name}“ ${whereTo} verschoben (Stelle ${j + 1} von ${phaseList.length})`) };
}

/** Why a phase cannot be removed, or `null`: it still holds workflows (by kind or put in), or it is the last one. */
export function removePhaseProblem(stack: ProjectStack, id: string): string | null {
  const phaseList = phasesOf(stack);
  const p = phaseList.find((x) => x.id === id);
  if (!p) return 'Phase nicht im Projekt.';
  const wf = workflowsOfPhase(stack, id);
  if (wf.length > 0) {
    const nameList = wf.map((s) => trackTitle(stack, s)).join(', ');
    const count = wf.length === 1 ? '1 Workflow' : `${wf.length} Workflows`;
    return `„${p.name}“ enthält ${count}: ${nameList}. Nur eine leere Phase lässt sich entfernen; die Workflows vorher einer anderen Phase zuordnen.`;
  }
  if (phaseList.length === 1) return `„${p.name}“ ist die einzige Phase; ein Projekt braucht mindestens eine.`;
  return null;
}

/** Remove an empty phase. A phase that still holds workflows is refused with their names. */
export function removePhase(stack: ProjectStack, id: string, when: When): Result {
  const p = phaseById(stack, id);
  const problem = removePhaseProblem(stack, id);
  if (problem) return { ok: false, reason: problem };
  const phaseList = phasesOf(stack).filter((x) => x.id !== id);
  return { ok: true, stack: withLog(withPhases(stack, phaseList), when, `Phase „${p.name}“ entfernt`) };
}
