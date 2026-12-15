/**
 * The hints' stored state (NF8a, finding 34), pure: whether hints are shown at all (the one switch „Hinweise“,
 * remembered in this browser, on at the first start), which hints were hidden one by one („ausblenden“, by a
 * stable id), and whether one hint shows now. No DOM, no React: `hint.tsx` keeps the store and draws the box.
 *
 * The switch replaced „Erklärungen zu den Bausteinen“ (`lvs.frame.createExplanation`, „open“ | „folded“): a
 * browser that switched that off keeps hints off until the new switch is set.
 */

/** Where the switch „Hinweise“ is remembered: „an“ or „aus“. */
export const HINTS_KEY = 'lvs.hinweise';

/** Where the hints hidden one by one are remembered: a JSON list of hint ids. */
export const HINTS_HIDDEN_KEY = 'lvs.hinweise.ausgeblendet';

/** The old switch „Erklärungen zu den Bausteinen“, read while the new one was never set. */
export const OLD_EXPLANATIONS_KEY = 'lvs.frame.createExplanation';

/** What the hints read and write of the browser's storage (`localStorage`, or a stand-in in a test). */
export interface HintStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/**
 * A hint's id: stable, lower case, words joined by „-“ or „.“ (`ablage.ordner-browser`), so a hidden hint stays
 * hidden across versions. A text is never an id.
 */
export function isHintId(id: string): boolean {
  return /^[a-z0-9]+(?:[.-][a-z0-9]+)*$/.test(id);
}

/** Whether hints are switched on: the new switch, else the old one, else on. Blocked storage: on. */
export function readHintsOn(storage: HintStorage | null | undefined): boolean {
  try {
    const now = storage?.getItem(HINTS_KEY);
    if (now === 'an') return true;
    if (now === 'aus') return false;
    return storage?.getItem(OLD_EXPLANATIONS_KEY) !== 'folded';
  } catch {
    return true;
  }
}

/** The ids hidden one by one; anything unreadable is no id. */
export function readHiddenHints(storage: HintStorage | null | undefined): readonly string[] {
  try {
    const raw = storage?.getItem(HINTS_HIDDEN_KEY);
    if (!raw) return [];
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return [...new Set(list.filter((x): x is string => typeof x === 'string' && isHintId(x)))];
  } catch {
    return [];
  }
}

/** Remember the switch (blocked storage is fine: it holds for this visit). */
export function writeHintsOn(storage: HintStorage | null | undefined, on: boolean): void {
  try {
    storage?.setItem(HINTS_KEY, on ? 'an' : 'aus');
  } catch {
    /* only not remembered */
  }
}

/** Remember the hidden ids (blocked storage is fine). */
export function writeHiddenHints(storage: HintStorage | null | undefined, hidden: readonly string[]): void {
  try {
    storage?.setItem(HINTS_HIDDEN_KEY, JSON.stringify(hidden));
  } catch {
    /* only not remembered */
  }
}

/** The hidden ids with one more (once). */
export function withHidden(hidden: readonly string[], id: string): readonly string[] {
  return hidden.includes(id) ? hidden : [...hidden, id];
}

/** Whether the hint `id` may show: hints on, the id valid and not hidden one by one. */
export function hintShows(on: boolean, hidden: readonly string[], id: string): boolean {
  return on && isHintId(id) && !hidden.includes(id);
}
