import { placeholdersOf } from '@lv-studio/projekt';
import { notesText } from '@lv-studio/vorbemerkungen';
import { defineBehaviour } from './behaviour.js';

export const vorbemerkungenBehaviour = defineBehaviour('vorbemerkungen', {
  /**
   * The preliminary notes as a text block.
   *
   * Placeholders are filled from the master data, and a line whose
   * placeholder has no value is **left out** rather than printed with a gap
   * in it. An LV that says „Abzustimmen mit " has said something, and not
   * what anyone meant.
   */
  runner: (context) => () => {
    const text = notesText(context.notes, placeholdersOf(context.info));
    if (text === '') throw new Error('Keine Vorbemerkungen aktiv.');
    return { text: [text] };
  },
});
