/**
 * „Graph gesperrt“: while it is on, the Baukasten's graph keeps its shape — no
 * node moves, no wire is drawn or loosened, no block is added or removed. Clicking, choosing, a
 * double-click, ↻, „alle aktualisieren“, downloads, previews and the node window stay.
 *
 * The switch belongs to the person, not to the project: it is remembered in this browser only, like
 * „Dateien am Knoten“ (a failing storage changes nothing but the start). The store actions that
 * change the graph's shape ask `graphLockProblem()` first, so every way in — the graph, the list,
 * the keyboard, a catalogue, the palette — is refused with the same reason.
 */
import { create } from 'zustand';

const KEY = 'lvs.graph-locked';

/** The reason every refused change gives. */
export const GRAPH_LOCKED_REASON = 'Graph gesperrt: Bausteine lassen sich nicht verschieben, verbinden, lösen, einsetzen oder entfernen.';

function recall(): boolean {
  try {
    return globalThis.localStorage?.getItem(KEY) === 'on';
  } catch {
    return false;
  }
}

interface GraphLock {
  locked: boolean;
  setLocked: (on: boolean) => void;
}

export const useGraphLock = create<GraphLock>((set) => ({
  locked: recall(),
  setLocked: (on) => {
    try {
      globalThis.localStorage?.setItem(KEY, on ? 'on' : 'off');
    } catch {
      /* storage blocked: the switch holds for this session */
    }
    set({ locked: on });
  },
}));

/** The reason a change of the graph's shape is refused now, or `null` while the graph is open. */
export function graphLockProblem(): string | null {
  return useGraphLock.getState().locked ? GRAPH_LOCKED_REASON : null;
}
