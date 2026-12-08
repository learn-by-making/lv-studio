import { defaultPlanning, defaultWageRows, proposeHourlyRate } from '@lv-studio/uebergeordnet';
import { inputsFrom, overarchingPayload, tradeFrom } from '../areas/overarching-run.js';
import type { HourlyRateInputs } from '../areas/overarching.js';
import { defineBehaviour } from './behaviour.js';

export const stundenlohnBehaviour = defineBehaviour('stundenlohn', {
  // Proposals into the LV.
  wireTo: ['lv'],
  takesOverarchingInputs: true,
  runner: (context) => ({ instance }) => {
    const trade = tradeFrom(context, instance.config);
    const e = inputsFrom<HourlyRateInputs>(instance.config);
    const r = proposeHourlyRate({
      lohn: defaultWageRows(),
      planung: defaultPlanning(),
      ...e,
      gewerk: trade,
    });
    return {
      positions: [
        overarchingPayload('stundenlohn', instance.id, r, { bauzeit: null, text: 'ohne Bauzeit' }),
      ],
    };
  },
});
