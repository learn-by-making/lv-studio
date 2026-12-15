/**
 * Moving in the outline from the screen (GL.4), shared by the LV table and the window „Gliederung“:
 * what is being dragged (one gesture, so a drag from the window can be dropped in the table), the plan
 * of each drop target asked **before** the drop (`planOutlineMove` of the store, which writes nothing),
 * and one step by the keyboard (`outlineStepDrop` of core). Every move is written by the store's
 * `moveInOutline`: one log line, one undo step. A target the plan refuses is shown as refused with its
 * German reason and never takes the drop.
 */
import { type LvResult, useStore } from '@lv-studio/app-state';
import { type OutlineDrag, type OutlineDrop, type OutlinePlan, type OutlineStep, outlineStepDrop } from '@lv-studio/core';
import { useSyncExternalStore } from 'react';

/** The words of a move, in the layout's voice: the four steps, their keys, the sign of a refused target. */
export interface OutlineMoveWords {
  /** „Nach oben“, „Nach unten“, „Eine Ebene höher“, „Eine Ebene tiefer“. */
  steps: Record<OutlineStep, string>;
  /** The keys of each step for a Gliederungspunkt („Alt+Umschalt+↑“ …), said in the tooltip. */
  keys: Record<OutlineStep, string>;
  /** Before the plan's sentence while a target takes the drop („Ablegen:“). */
  drop: string;
  /** Before the reason while a target refuses the drop („Nicht möglich:“), with a sign of its own. */
  refused: string;
}

/** Where on a row the pointer stands: before it, after it, or (a Gliederungspunkt) into it. */
export type DropZone = 'before' | 'after' | 'into';

/** The note at the pointer while dragging: the plan's sentence, or the reason of a refused target; `where` the part that shows it. */
export interface DropNoteState {
  x: number;
  y: number;
  ok: boolean;
  text: string;
  where: 'tabelle' | 'gliederung';
}

let note: DropNoteState | null = null;
const noteListeners = new Set<() => void>();

/** Show the note (or none); a note at nearly the same place with the same words is not drawn again. */
export function showDropNote(next: DropNoteState | null): void {
  if (next === note) return;
  if (next && note && next.text === note.text && next.where === note.where && Math.abs(next.x - note.x) < 40 && Math.abs(next.y - note.y) < 12) return;
  if (!next && !note) return;
  note = next;
  for (const l of noteListeners) l();
}

const subscribeNote = (l: () => void) => {
  noteListeners.add(l);
  return () => noteListeners.delete(l);
};

/** The note while it belongs to `where`. */
export function useDropNote(where: DropNoteState['where']): DropNoteState | null {
  const now = useSyncExternalStore(subscribeNote, () => note, () => note);
  return now?.where === where ? now : null;
}

/** What is being dragged now: one gesture, the table's and the window's. */
let dragging: OutlineDrag | null = null;
/** The plans of the targets asked during this gesture, by target. */
const plans = new Map<string, OutlinePlan>();

export function startOutlineDrag(drag: OutlineDrag): void {
  dragging = drag;
  plans.clear();
}

export function endOutlineDrag(): void {
  dragging = null;
  plans.clear();
  showDropNote(null);
}

export function outlineDragNow(): OutlineDrag | null {
  return dragging;
}

/** The plan of dropping what is dragged at `drop`, asked once per target and gesture; null while nothing is dragged. */
export function planDropNow(drop: OutlineDrop): OutlinePlan | null {
  if (!dragging) return null;
  const at = JSON.stringify(drop);
  const known = plans.get(at);
  if (known) return known;
  const plan = useStore.getState().planOutlineMove(dragging, drop);
  plans.set(at, plan);
  return plan;
}

/**
 * The zone of a row the pointer is over: on a Gliederungspunkt the upper quarter is before it, the
 * lower quarter after it and the middle into it; on a position or a text the upper half before, the
 * lower after.
 */
export function dropZone(e: { clientY: number; currentTarget: Element }, row: 'gliederungspunkt' | 'position' | 'text'): DropZone {
  const box = e.currentTarget.getBoundingClientRect();
  const y = e.clientY - box.top;
  if (row !== 'gliederungspunkt') return y > box.height / 2 ? 'after' : 'before';
  if (y < box.height / 4) return 'before';
  if (y > (box.height * 3) / 4) return 'after';
  return 'into';
}

/** The drop of a zone on a Gliederungspunkt (`title`), a position (`position`) or a text beside Gliederungspunkte (`text`). */
export function dropAt(zone: DropZone, at: { title: string } | { position: string } | { text: string }): OutlineDrop {
  if ('title' in at) return zone === 'into' ? { kind: 'into', title: at.title } : { kind: zone, title: at.title };
  if ('text' in at) return { kind: zone === 'after' ? 'after' : 'before', text: at.text };
  return { kind: zone === 'after' ? 'after' : 'before', position: at.position };
}

/** What a drag event offers here (React's and the DOM's alike). */
export interface DragLike {
  clientX: number;
  clientY: number;
  altKey: boolean;
  preventDefault(): void;
  dataTransfer: DataTransfer | null;
}

/**
 * The pointer is over a drop target: its plan is asked (once per target and gesture); a target the plan
 * takes accepts the drop (the event's default is prevented), one it refuses does not. The note at the
 * pointer says the plan's sentence or the reason. Answers whether the target takes the drop; null while
 * nothing of the outline is dragged.
 */
export function overTarget(e: DragLike, drop: OutlineDrop, where: DropNoteState['where']): boolean | null {
  const plan = planDropNow(drop);
  if (!plan) return null;
  if (plan.ok) {
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = e.altKey && dragging?.kind === 'positionen' ? 'copy' : 'move';
  } else if (e.dataTransfer) {
    e.dataTransfer.dropEffect = 'none';
  }
  showDropNote({ x: e.clientX, y: e.clientY, ok: plan.ok, text: plan.ok ? plan.text : plan.grund, where });
  return plan.ok;
}

/** Drop what is dragged at `drop`: planned again on the LV as it is now and written once (one undo step). */
export function dropNow(drop: OutlineDrop): LvResult | null {
  const drag = dragging;
  endOutlineDrag();
  if (!drag) return null;
  return useStore.getState().moveInOutline(drag, drop);
}

/** One step by the keyboard (or the menu): the drop the step makes, written as a drop is; or why there is none. */
export function stepInOutline(drag: OutlineDrag, step: OutlineStep): LvResult {
  const project = useStore.getState().project;
  if (!project) return { ok: false, grund: 'Kein Projekt geöffnet.' };
  const target = outlineStepDrop(project, drag, step);
  if (!target.ok) return target;
  return useStore.getState().moveInOutline(drag, target.drop);
}

/** The plan of one step without writing it: for a menu that says beforehand what a step would do. */
export function planStep(drag: OutlineDrag, step: OutlineStep): OutlinePlan {
  const project = useStore.getState().project;
  if (!project) return { ok: false, grund: 'Kein Projekt geöffnet.' };
  const target = outlineStepDrop(project, drag, step);
  if (!target.ok) return target;
  return useStore.getState().planOutlineMove(drag, target.drop);
}

/** The keys of a step on a focused row: Alt+↑/↓ up and down, Alt+Umschalt+←/→ a level higher or deeper; else null. */
export function stepOfKey(e: { key: string; altKey: boolean; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }): OutlineStep | null {
  if (!e.altKey || e.ctrlKey || e.metaKey) return null;
  if (e.key === 'ArrowUp') return 'up';
  if (e.key === 'ArrowDown') return 'down';
  if (!e.shiftKey) return null;
  if (e.key === 'ArrowLeft') return 'out';
  if (e.key === 'ArrowRight') return 'in';
  return null;
}
