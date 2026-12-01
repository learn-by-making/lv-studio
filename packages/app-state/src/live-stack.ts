/**
 * The stack with the open Spur's graph as the engine holds it now. The Baukasten edits
 * `useStore.workflow`; the stack only gets it back on `zurueckschreiben` (save, track switch). Tabs,
 * stations, Fahrplan and project graph all read through this one function, so a block added in the
 * Baukasten shows in all of them before anything is written back. Pure.
 */
import type { ProjectStack } from '@lv-studio/stapel';
import type { Workflow } from '@lv-studio/workflow';

export function withLiveGraph(stack: ProjectStack, activeTrack: string | null, live: Workflow): ProjectStack {
  const open = activeTrack ? stack.tracks.find((t) => t.id === activeTrack) : undefined;
  if (!open || open.workflow === live) return stack;
  return { ...stack, tracks: stack.tracks.map((t) => (t === open ? { ...t, workflow: live } : t)) };
}
