import { reportOutput } from '../output.js';
import { defineBehaviour } from './behaviour.js';

export const berichtSchreibenBehaviour = defineBehaviour('bericht-schreiben', {
  /**
   * An Ausgabe-Baustein that only prepares (see `output.ts`): what arrived is kept for
   * „Schreiben“, nothing is written here. The LV's Ausgabe is „LV ausgeben“ (`lv-ausgeben.ts`).
   */
  runner: (context) => ({ instance, inputs }) => ({
    list: [reportOutput(instance, inputs, `Befunde ${context.lvName ?? 'LV'}`)],
  }),
});
