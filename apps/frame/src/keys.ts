/**
 * The frame's own keys, in one place (NE17.2): `useFrameKeys` and `useUndoKeys` in `layout.tsx` bind
 * them through these chords, the top bar's buttons and the rail's search name them by them, and a command
 * shows its key from here or from the grid's table (`LV_KEYS`). What is shown beside a command is so the
 * key that runs it. `keyLabel` says a chord in the frame's words.
 */
import { ctrlChord, type KeyChord, plainChord } from '@lv-studio/gemeinsam/lv';
import { KEY_WORDS } from './strings.js';

export const FRAME_KEYS = {
  /** The palette, Strg+K. */
  palette: ctrlChord('k', 'Control+K'),
  /** Rückgängig: Strg+Z without Umschalt. */
  undo: {
    aria: 'Control+Z',
    matches: (e) =>
      (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 'z',
  } satisfies KeyChord,
  /** Wiederholen: Strg+Y, or Strg+Umschalt+Z. */
  redo: {
    aria: 'Control+Y Control+Shift+Z',
    matches: (e) =>
      (e.ctrlKey || e.metaKey) &&
      !e.altKey &&
      (e.key.toLowerCase() === 'y' || (e.shiftKey === true && e.key.toLowerCase() === 'z')),
  } satisfies KeyChord,
  /** Escape: closes the palette, else the Fahrplan's legend. */
  escape: plainChord('Escape', 'Escape'),
} as const;

/** A chord in the frame's words: `Control+Shift+Z` is „Strg+Umschalt+Z“; alternatives stand with „ / “. */
export function keyLabel(chord: Pick<KeyChord, 'aria'>): string {
  return chord.aria
    .split(' ')
    .map((one) =>
      one
        .split('+')
        .map((k) => KEY_WORDS[k] ?? k)
        .join('+'),
    )
    .join(' / ');
}
