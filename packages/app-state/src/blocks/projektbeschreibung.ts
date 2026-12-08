import { projectText } from '@lv-studio/projekt';
import { defineBehaviour } from './behaviour.js';

export const projektbeschreibungBehaviour = defineBehaviour('projektbeschreibung', {
  /**
   * The project's master data as a text block.
   *
   * A source that holds rather than computes, like every other source. It
   * refuses only when there is nothing at all to say — an LV head with a
   * heading and no content under it is worse than none.
   */
  runner: (context) => () => {
    const text = projectText(context.info);
    if (text === '') throw new Error('Noch keine Projektangaben eingetragen.');
    return { text: [text] };
  },
});
