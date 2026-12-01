/**
 * The toggle „Ansicht | Baukasten“: one place, in Stapel and Reiter, directly left
 * of the fixed switch top right, in the app's first bar — where no window ever lies (`--window-top`,
 * `window-frame.tsx`). It always works, whatever the Baukasten window does:
 *
 * - „Ansicht“ gives the page view back: the Baukasten window goes small (its bar at the foot, its
 *   state kept, like 759), and so does any window that fills the browser window.
 * - „Baukasten“ shows the Baukasten window: opens it when closed, brings it back when small, to the
 *   top when behind, and to the front when it is in a browser window of its own.
 *
 * Which one is current is `aria-pressed`; the layout's CSS marks it by more than colour. Like every
 * shared part it writes no class, no colour and no word: the words are the Gestaltung's
 * (`texts.window.toggle…`), the layout says how it opens its Baukasten and how it returns to its page.
 */
import { useDesign } from './design.js';
import { KIT_WINDOW_ID, showWindow, useWindowMode, windowsToView } from './window-frame.js';

/** Whether the Baukasten window is the thing in front: open, and neither small nor in another browser window. */
export function useKitShown(open: boolean): boolean {
  const mode = useWindowMode(KIT_WINDOW_ID);
  return open && (mode === null || mode === 'float' || mode === 'max');
}

export function ViewToggle({
  kitOpen,
  openKit,
  toView,
}: {
  /** The layout's Baukasten window is open (its `bkWindow`). */
  kitOpen: boolean;
  /** The layout goes to its Baukasten (Stapel's layer, Reiter's view); this opens the window. */
  openKit: () => void;
  /** The layout goes back to its page (keys to the page). */
  toView: () => void;
}) {
  const { texts } = useDesign();
  const t = texts.window;
  const shown = useKitShown(kitOpen);
  return (
    <span data-view-toggle="" role="group" aria-label={t.toggleLabel}>
      <button
        type="button"
        data-view-toggle-to="view"
        aria-pressed={!shown}
        title={t.toggleViewTitle}
        onClick={() => {
          windowsToView(KIT_WINDOW_ID);
          toView();
        }}
      >
        {t.toggleView}
      </button>
      <button
        type="button"
        data-view-toggle-to="kit"
        aria-pressed={shown}
        title={t.toggleKitTitle}
        onClick={() => {
          openKit();
          showWindow(KIT_WINDOW_ID);
        }}
      >
        {t.toggleKit}
      </button>
    </span>
  );
}
