/**
 * Der Rahmen: das gemeinsame Navigationsmodell als Hook, und ein Weg, zu
 * einem Ziel zu springen, den jedes Layout einmal anmeldet. Welche Seiten es gibt, was gesperrt
 * ist, was Arbeit braucht und wohin ein Sprung führt, rechnet `navigationsModell` in
 * `@lv-studio/app-state`; hier wird es nur bereitgestellt. Wie es aussieht — Schalter, Reiter,
 * Baum —, entscheidet das Layout.
 *
 * ```ts
 * setzeNavigator((ziel) => { … Spur öffnen, Station zeigen … });   // einmal, beim Start des Layouts
 * const nav = useNavigation();                                    // im Navigationsbild
 * nav?.workflows.map((w) => <button onClick={() => navigiere(w.ziel)}>{w.nr} {w.label}</button>);
 * ```
 */
import { type NavModel, type NavTarget, navigationModel, useStack, useStore, withLiveGraph } from '@lv-studio/app-state';
import { useMemo } from 'react';

/** Das Navigationsbild des offenen Projekts; `null` ohne Projekt. Folgt Stapel, Workflow und Gewerk. */
export function useNavigation(): NavModel | null {
  const stack = useStack((s) => s.stack);
  const activeTrack = useStack((s) => s.activeTrack);
  const trade = useStack((s) => s.activeTrade);
  const node = useStack((s) => s.activeNode);
  const live = useStore((s) => s.workflow);
  return useMemo(() => (stack ? navigationModel(withLiveGraph(stack, activeTrack, live), activeTrack, trade, node) : null), [stack, activeTrack, trade, node, live]);
}

/** Dasselbe außerhalb von React (Tastatur, Befehle). */
export function navigationNow(): NavModel | null {
  const sp = useStack.getState();
  return sp.stack ? navigationModel(withLiveGraph(sp.stack, sp.activeTrack, useStore.getState().workflow), sp.activeTrack, sp.activeTrade, sp.activeNode) : null;
}

type Navigator = (target: NavTarget) => void | Promise<void>;

let navigator: Navigator | null = null;

/** Das Layout meldet an, wie es ein Ziel öffnet (Spur öffnen, Reiter wählen, Station zeigen). Gibt das Abmelden zurück. */
export function setNavigator(fn: Navigator): () => void {
  navigator = fn;
  return () => {
    if (navigator === fn) navigator = null;
  };
}

/** Zu einem Ziel springen, im gerade gezeigten Layout. Ohne angemeldetes Layout geschieht nichts. */
export function navigate(target: NavTarget): void {
  void navigator?.(target);
}

/** As `navigate`, done when the jump is: what is selected after it holds after the jump's own selection. */
export function navigateDone(target: NavTarget): Promise<void> {
  return Promise.resolve(navigator?.(target));
}
