import { preview as morphVorschau } from '@lv-studio/vorlagen';
import { lvFrom, morphPlanFrom } from '../areas/templates-run.js';
import type { MorphPayload } from '../areas/templates.js';
import { defineBehaviour } from './behaviour.js';

export const lvMorphBehaviour = defineBehaviour('lv-morph', {
  wireFrom: ['lv'],
  /** The preview of the block's plan against the LV on the wire. Applying is `morphAnwenden`. */
  runner: (context) => ({ instance, inputs }) => {
    const plan = morphPlanFrom(instance.config);
    if (!plan) throw new Error('Kein Umbauplan im Baustein (Masken, Titelregeln, Nummerierung).');
    const lv = lvFrom(inputs, context);
    if (lv.positions.length === 0) throw new Error('Kein LV angekommen.');
    const v = morphVorschau(lv, plan, context.lvName ?? 'LV');
    const payload: MorphPayload = {
      kind: 'lv-morph',
      titles: v.planung.ziel?.titles ?? [],
      positions: v.planung.ziel?.positions ?? [],
      block: instance.id,
      plan,
      vorschau: v,
      findings: v.planung.befunde,
    };
    return { lv: [payload] };
  },
});
