import { aPdf, EMPTY_PDF_MEASUREMENT, heldFilesOf, pdfMeasurementEvaluate } from '../areas/plans-run.js';
import { listeFromTable } from '@lv-studio/wandler';
import { onWire } from '../liste-read.js';
import { sourceToTable } from '../runner-helpers.js';
import { defineBehaviour } from './behaviour.js';

export const mengenAusPdfBehaviour = defineBehaviour('mengen-aus-pdf', {
  kind: 'quantities',
  wireTo: ['list2lv'],
  /**
   * The takeoff, recomputed from the PDF and the planner's state. Only the
   * table of the unit handed to „Listen → LV" goes on the wire — that block
   * checks the headings against the list it was given.
   */
  runner: (context) => async ({ instance }) => {
    const file = aPdf(heldFilesOf(context, instance.id), instance.config);
    const s = context.state?.();
    const state = s?.pdfMeasurement[instance.id] ?? EMPTY_PDF_MEASUREMENT;
    const payload = await pdfMeasurementEvaluate(instance.id, file, state, s?.rooms ?? []);
    const list: unknown[] = [payload];
    const t = state.einheit
      ? payload.tabellen.find((x) => x.einheit === state.einheit)
      : undefined;
    if (t) list.push(onWire(listeFromTable(sourceToTable(t.table, t.note), 'bauteile'), t.note));
    return { list };
  },
});
