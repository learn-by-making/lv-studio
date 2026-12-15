/**
 * The keys of the LV grid, in one place (NE17.2): the grid binds them through these chords
 * (`keyCtrl`, `keyCell` in `lv-table.ts`, `!` in `lv-grid.tsx`), and a layout that shows a key beside
 * a command reads the same chord. No word here: `aria` is the key in the form of `aria-keyshortcuts`;
 * the layout says it in its own words.
 */

/** What a chord reads of a key event. */
export interface KeyPress {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey?: boolean;
}

/** One key: its `aria-keyshortcuts` form and whether an event is it. */
export interface KeyChord {
  readonly aria: string;
  matches(e: KeyPress): boolean;
}

/** Strg (or ⌘) with a letter, without Alt. */
export function ctrlChord(letter: string, aria: string): KeyChord {
  return {
    aria,
    matches: (e) => (e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === letter,
  };
}

/** A key alone: no Strg, ⌘ or Alt (Umschalt may be needed to type it, as for „!“). */
export function plainChord(key: string, aria: string): KeyChord {
  return { aria, matches: (e) => !e.ctrlKey && !e.metaKey && !e.altKey && e.key === key };
}

/** The grid's keys that run a function of their own (the arrows and Tab only move the cursor). */
export const LV_KEYS = {
  search: ctrlChord('f', 'Control+F'),
  markAll: ctrlChord('a', 'Control+A'),
  copy: ctrlChord('c', 'Control+C'),
  cut: ctrlChord('x', 'Control+X'),
  duplicate: ctrlChord('d', 'Control+D'),
  edit: plainChord('Enter', 'Enter'),
  remove: plainChord('Delete', 'Delete'),
  newPosition: plainChord('+', '+'),
  mark: plainChord('!', '!'),
} as const;
