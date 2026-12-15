import { quantityFanPositions } from '@lv-studio/mengenfaecher';
import { listenAt } from '../liste-read.js';
import { quantityGroupsOf, quantityListeOf, quantityTableOf } from '../mengenfaecher.js';
import { defineBehaviour } from './behaviour.js';

export const mengenfaecherBehaviour = defineBehaviour('mengenfaecher', {
  kind: 'quantities',
  /**
   * Mengenfächer (B5.24): the Liste on its wire, one position per filter of each of the block's own
   * groups (`mengenfaecher.ts`: the groups in its config, else the table's suggestion). It holds no
   * table: what arrives is what it reads, and two Mengenfächer each read their own Liste. Keys carry
   * the block's id, so their positions never meet in one LV.
   */
  runner: () => ({ instance, inputs }) => {
    const liste = quantityListeOf(listenAt(inputs), instance.config);
    const table = quantityTableOf(liste);
    const result = quantityFanPositions(table, quantityGroupsOf(instance.config, table), {
      keyPrefix: `mengenfaecher:${instance.id}`,
    });
    if (result.proposals.length === 0) throw new Error(`Die Liste „${liste.name}“ ergab keine Positionen.`);
    return { positions: [result] };
  },
});
