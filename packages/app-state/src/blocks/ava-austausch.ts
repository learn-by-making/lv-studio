import {
  changesSinceDispatch,
  checklist,
  lastDispatch,
  syncState,
  type WritablePhase,
} from '@lv-studio/ava-austausch';
import type { GenerationResult } from '@lv-studio/core';
import { valuesOf } from '@lv-studio/workflow';
import { avaProtocolFrom } from '../ava/ava-exchange-run.js';
import type { AvaExchangePayload } from '../ava/ava-exchange.js';
import { defineBehaviour } from './behaviour.js';

export const avaAustauschBehaviour = defineBehaviour('ava-austausch', {
  /**
   * The block „AVA-Datenaustausch“ (Export phase): reports where the LV on its
   * wire stands against the exchange log, and the Prüfliste. It writes nothing —
   * dispatch and re-import are the store actions in ava/ava-exchange.ts.
   */
  runner: (context) => ({ inputs, instance }) => {
    const lv = valuesOf<GenerationResult>(inputs, 'lv');
    const positions = lv.length > 0 ? lv.flatMap((x) => x.positions) : [...context.existing];
    if (positions.length === 0) throw new Error('Kein LV angekommen.');
    const stack = context.stack?.() ?? context.state?.().stackAccess?.read() ?? null;
    const read = stack
      ? avaProtocolFrom(stack)
      : { fehler: 'Kein Projekt (Stapel) geöffnet.' };
    const p = 'fehler' in read ? null : read;
    const trade = context.trade ?? null;
    const phase: WritablePhase = instance.config.phase === 'X82' ? 'X82' : 'X83';
    const profilId = typeof instance.config.profil === 'string' ? instance.config.profil : null;
    const list = checklist({
      positionen: positions,
      phase,
      profil: p?.profile.find((x) => x.id === profilId) ?? null,
      ozMaske: context.state?.().lvOptions.mask ?? null,
      aenderungen: p ? changesSinceDispatch(positions, lastDispatch(p, trade)) : null,
      synchron: p ? syncState(positions, p, trade) : null,
      blockieren: false,
    });
    const payload: AvaExchangePayload = {
      kind: 'ava-austausch',
      synchron: p ? syncState(positions, p, trade) : null,
      aenderungen: p ? changesSinceDispatch(positions, lastDispatch(p, trade)) : null,
      pruefliste: list,
      ohneProtokoll: 'fehler' in read ? read.fehler : null,
      findings: [],
    };
    // An Ausgabe: no wire leaves it. The report is read from the run the way a
    // viewer's is; `findings` is only the key it is filed under.
    return { findings: [payload] };
  },
});
