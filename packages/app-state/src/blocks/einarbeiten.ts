import { incorporateTargets } from '@lv-studio/leselv';
import { valuesOf } from '@lv-studio/workflow';
import { tagged } from '../module-results-run.js';
import type { HintsPayload, IncorporatePayload } from '../module-results.js';
import { defineBehaviour } from './behaviour.js';

export const einarbeitenBehaviour = defineBehaviour('einarbeiten', {
  wireFrom: ['hinweistabelle', 'lv'],
  /** The target per open row; marking one done is the planner's (`hinweisEingearbeitet`). */
  runner: (context) => ({ inputs }) => {
    const arrived = tagged<HintsPayload>(valuesOf(inputs, 'notes'), 'hinweise').flatMap(
      (p) => p.zeilen,
    );
    const rows = arrived.length > 0 ? arrived : [...(context.hints ?? [])];
    if (rows.length === 0) throw new Error('Keine Hinweistabelle angekommen.');
    const targets = incorporateTargets(rows);
    const payload: IncorporatePayload = { kind: 'einarbeiten', ziele: targets, findings: targets };
    return { findings: [payload] };
  },
});
