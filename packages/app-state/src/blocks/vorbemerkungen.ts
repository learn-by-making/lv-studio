import { carryBlockText } from '@lv-studio/core';
import { outlineDepthOf, plainText } from '@lv-studio/lv-model';
import { placeholdersOf, textFieldsOf } from '@lv-studio/projekt';
import { notesText } from '@lv-studio/vorbemerkungen';
import { defineBehaviour } from './behaviour.js';

export const vorbemerkungenBehaviour = defineBehaviour('vorbemerkungen', {
  /**
   * The source of its text (NE12.5, a Hauptbaustein): the active blocks of the Vorbemerkungen, their
   * placeholders filled from the master data, and a line whose placeholder has no value is **left out**
   * rather than printed with a gap in it. An LV that says „Abzustimmen mit " has said something, and not
   * what anyone meant.
   */
  textSource: ({ notes, info }) => notesText(notes, placeholdersOf(info)),
  /**
   * The Vorbemerkungen as a text: what the planner wrote in this block (by report id), never overwritten by a
   * run; until she writes, the source. Handed on in plain words with every field's value now.
   */
  runner: (context) => ({ instance }) => {
    const source = notesText(context.notes, placeholdersOf(context.info));
    const now = carryBlockText(context.blockTextOf?.(instance.id), source);
    // The numbers of its outline at the block's depth (NF5c, `outlineDepth` in its config; default 1).
    const text = plainText(now.text, { fields: textFieldsOf(context.info, context.projectName ?? ''), outlineDepth: outlineDepthOf(instance.config.outlineDepth) });
    if (text.trim() === '') throw new Error(now.kind === 'quelle' ? 'Keine Vorbemerkungen aktiv.' : 'Der Text dieser Vorbemerkungen ist leer.');
    return { text: [text] };
  },
});
