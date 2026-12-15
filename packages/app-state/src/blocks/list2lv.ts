import { fanPositions } from '@lv-studio/list-lv';
import { listenAt } from '../liste-read.js';
import { fanChoiceOf, fanListeOf, fanListOf } from '../positionsfaecher.js';
import { defineBehaviour } from './behaviour.js';

export const list2lvBehaviour = defineBehaviour('list2lv', {
  kind: 'quantities',
  /**
   * „Listen → Positionen“ (KA6): the Liste on its wire, turned into positions by the Positionsfächer
   * with this block's own choices (`positionsfaecher.ts`). It holds no table: what arrives is what it
   * reads, and two such blocks each read their own Liste. Keys carry the block's id, so their
   * positions never meet in one LV.
   */
  runner: () => ({ instance, inputs }) => {
    const liste = fanListeOf(listenAt(inputs), instance.config);
    const result = fanPositions(fanListOf(liste), fanChoiceOf(instance.config, liste), {
      keyPrefix: `list2lv:${instance.id}`,
    });
    if (result.proposals.length === 0) throw new Error(`Die Liste „${liste.name}“ ergab keine Positionen.`);
    return { positions: [result] };
  },
});
