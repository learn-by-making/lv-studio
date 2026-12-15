import { carryBlockText } from '@lv-studio/core';
import { outlineDepthOf, plainText } from '@lv-studio/lv-model';
import { projectText, textFieldsOf } from '@lv-studio/projekt';
import { defineBehaviour } from './behaviour.js';

export const projektbeschreibungBehaviour = defineBehaviour('projektbeschreibung', {
  /** The source of its text (NE12.5, a Hauptbaustein): the project's master data as a text. */
  textSource: ({ info }) => projectText(info),
  /**
   * The Projektbeschreibung as a text: what the planner wrote in this block (by report id), never overwritten
   * by a run; until she writes, the master data. It refuses only when there is nothing at all to say — an LV
   * head with a heading and no content under it is worse than none.
   */
  runner: (context) => ({ instance }) => {
    const now = carryBlockText(context.blockTextOf?.(instance.id), projectText(context.info));
    // The numbers of its outline at the block's depth (NF5c, `outlineDepth` in its config; default 1).
    const text = plainText(now.text, { fields: textFieldsOf(context.info, context.projectName ?? ''), outlineDepth: outlineDepthOf(instance.config.outlineDepth) });
    if (text.trim() === '') throw new Error(now.kind === 'quelle' ? 'Noch keine Projektangaben eingetragen.' : 'Der Text dieser Projektbeschreibung ist leer.');
    return { text: [text] };
  },
});
