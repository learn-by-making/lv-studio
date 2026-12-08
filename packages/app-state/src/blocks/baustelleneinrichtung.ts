import { proposeSiteSetup } from '@lv-studio/uebergeordnet';
import { constructionTimeFor, inputsFrom, overarchingPayload, stackOf, tradeFrom } from '../areas/overarching-run.js';
import type { BeInputs } from '../areas/overarching.js';
import { defineBehaviour } from './behaviour.js';

export const baustelleneinrichtungBehaviour = defineBehaviour('baustelleneinrichtung', {
  // Proposals into the LV.
  wireTo: ['lv'],
  takesOverarchingInputs: true,
  runner: (context) => ({ instance }) => {
    const trade = tradeFrom(context, instance.config);
    const e = inputsFrom<BeInputs>(instance.config);
    const bz = constructionTimeFor(trade, stackOf(context), e.bauzeit);
    const { bauzeit: _o, ...rest } = e;
    const r = proposeSiteSetup({ ...rest, gewerk: trade, bauzeit: bz.bauzeit });
    return { positions: [overarchingPayload('baustelleneinrichtung', instance.id, r, bz)] };
  },
});
