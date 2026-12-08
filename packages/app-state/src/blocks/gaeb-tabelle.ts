import { readGaebLv } from '../gaeb-read.js';
import { fileOf } from '../runner-helpers.js';
import { defineBehaviour } from './behaviour.js';

export const gaebTabelleBehaviour = defineBehaviour('gaeb-tabelle', {
  /**
   * „LV lesen“ (id `gaeb-tabelle`): the LV of a GAEB file on the `lv` wire, read by `readGaebLv`
   * (the reader IN uses), carrying its file for a block behind that reads GAEB.
   */
  runner: (context) => ({ instance }) => ({ lv: [readGaebLv(fileOf(context, instance.id))] }),
});
