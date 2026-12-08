import { pageCount } from '@lv-studio/plaene';
import { aPdf, bytesOf, heldFilesOf, modelFrom, notEvaluatedRows, text } from '../areas/plans-run.js';
import type { PlanViewPayload } from '../areas/plans.js';
import { defineBehaviour } from './behaviour.js';

export const planAnsichtPdfBehaviour = defineBehaviour('plan-ansicht-pdf', {
  kind: 'planning',
  // Files held, nothing wired. The empty list keeps it out of the generic wiring.
  wireTo: [],
  /** The render model of one page; on no wire, reachable through `modulErgebnisse.planAnsichten`. */
  runner: (context) => async ({ instance }) => {
    const file = aPdf(heldFilesOf(context, instance.id), instance.config);
    const page = typeof instance.config.seite === 'number' ? instance.config.seite : 1;
    const count = await pageCount(bytesOf(file));
    if (!count.ok) throw new Error(`${file.name}: ${count.fehler}`);
    const model = await modelFrom(file, page);
    const payload: PlanViewPayload = {
      kind: 'plan-ansicht',
      block: instance.id,
      datei: file.name,
      seite: page,
      seiten: count.ergebnis,
      modell: model,
      nichtAusgewertet: notEvaluatedRows(model),
      bericht: [
        ...text(model.bericht),
        ...(model.bilder.length > 0
          ? [`${model.bilder.length} Rasterbild(er), nicht messbar.`]
          : []),
        ...(model.unlesbareTexte.length > 0
          ? [`${model.unlesbareTexte.length} Text(e) nicht lesbar.`]
          : []),
      ],
    };
    return { list: [payload] };
  },
});
