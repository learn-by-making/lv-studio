import { qualityCheck } from '@lv-studio/qualitaet';
import type { QualityPayload } from '../areas/quality.js';
import { lvFrom, ownListsOf, referenceProductsFromRun } from '../areas/quality-run.js';
import { defineBehaviour } from './behaviour.js';

export const lvQualitaetBehaviour = defineBehaviour('lv-qualitaet', {
  wireFrom: ['lv', 'liste'],
  runner: (context) => ({ inputs }) => {
    const { titles, positions } = lvFrom(inputs, context);
    if (positions.length === 0) throw new Error('Kein LV angekommen.');
    const { normen: standards, neben: besides } = ownListsOf(context);
    const lead = referenceProductsFromRun(context, inputs);
    const report = qualityCheck({
      positions,
      titles,
      produkte: {
        ...(lead.length > 0 ? { leitfabrikate: lead } : {}),
        gleichwertig: context.equivalent ?? '',
      },
      nebenleistungen: {
        listen: besides,
        ...(context.trade ? { gewerk: context.trade } : {}),
      },
      normen: { liste: standards },
    });
    const payload: QualityPayload = { kind: 'qualitaet', bericht: report, findings: report.befunde };
    return { findings: [payload] };
  },
});
