import type { GenerationResult } from '@lv-studio/core';
import { findReferences, referenceFindings, referenceSettingsOf } from '@lv-studio/lv-vergleich';
import { valuesOf } from '@lv-studio/workflow';
import type { ReferencePayload } from '../reference-positions.js';
import { defineBehaviour } from './behaviour.js';

export const bezugspositionenBehaviour = defineBehaviour('bezugspositionen', {
  wireFrom: ['lv'],
  /**
   * „Bezugspositionen finden“ (NE11.3): every LV on the wire is looked through for positions that could refer
   * to an earlier one (`findReferences`, deterministic, the settings of the block's config with their
   * defaults). Each proposal names the LV block it came from (the `teilLv` stamp every LV block gives its LV),
   * so adopting writes there. It gives out Befunde and nothing else: it cannot write the LV.
   */
  runner: () => ({ instance, inputs }) => {
    const lvs = valuesOf<GenerationResult & { teilLv?: { block: string } }>(inputs, 'lv');
    if (lvs.length === 0) throw new Error('Kein LV angekommen.');
    const settings = referenceSettingsOf(instance.config);
    const proposals = lvs.flatMap((lv) =>
      findReferences({ lvBlock: lv.teilLv?.block ?? null, positions: lv.positions }, settings),
    );
    const payload: ReferencePayload = {
      kind: 'bezugspositionen',
      proposals,
      findings: referenceFindings(proposals),
      settings,
    };
    return { findings: [payload] };
  },
});
