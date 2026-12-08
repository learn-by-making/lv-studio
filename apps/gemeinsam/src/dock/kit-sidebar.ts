/**
 * Whether the Baukasten's own „Eigenschaften“ bar is open: docked at
 * the right of the Baukasten window, it shows only the block chosen there. While it is open, a click in
 * the Baukasten does not select for the global window „Eigenschaften“, which stays with the view
 * (position, station); closed, a click in the Baukasten selects for that window. Kept per browser.
 */
import { useSyncExternalStore } from 'react';

const KEY = 'lvs-baukasten-leiste';

function read(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1';
  } catch {
    return false;
  }
}

let open = read();
const listeners = new Set<() => void>();

/** Open or close the Baukasten's bar; remembered for the next start. */
export function showKitSidebar(on: boolean): void {
  if (open === on) return;
  open = on;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(KEY, on ? '1' : '0');
  } catch {
    // A browser without storage keeps it for the session.
  }
  for (const l of listeners) l();
}

/** Whether the bar is open now, outside React. */
export function kitSidebarOpen(): boolean {
  return open;
}

/** Whether the bar is open, redrawn when it changes. */
export function useKitSidebar(): boolean {
  return useSyncExternalStore(
    (h) => {
      listeners.add(h);
      return () => listeners.delete(h);
    },
    () => open,
    () => open,
  );
}
