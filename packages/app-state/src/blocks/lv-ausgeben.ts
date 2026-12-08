import { lvAtInput, lvOutputs } from '../output.js';
import { fallbackLv } from '../runner-helpers.js';
import { defineBehaviour } from './behaviour.js';

export const lvAusgebenBehaviour = defineBehaviour('lv-ausgeben', {
  wireFrom: ['lv'],
  /**
   * „LV ausgeben“ (KA2.4): the LV on the wire (without one, the open LV) kept once per ticked format
   * (`lvOutputs`, see `output.ts`). The result files are made from these by `resultFilesOf`, one per
   * format, with the Export-Station's writers; „Schreiben“ puts one into the project. A table is no
   * input here: Tabelle → GAEB is the Wandler's (Decision 8).
   */
  runner: (context) => ({ instance, inputs }) => ({
    list: lvOutputs(instance, lvAtInput(inputs, fallbackLv(context))),
  }),
});
