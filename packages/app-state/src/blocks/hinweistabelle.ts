import { hintTable } from '@lv-studio/leselv';
import { valuesOf } from '@lv-studio/workflow';
import { tagged } from '../module-results-run.js';
import type { CommentsPayload, HintsPayload } from '../module-results.js';
import { defineBehaviour } from './behaviour.js';

export const hinweistabelleBehaviour = defineBehaviour('hinweistabelle', {
  wireFrom: ['pdf-kommentare'],
  /** Existing rows keep Nr, answer and status; the same comment twice is not added twice. */
  runner: (context) => ({ inputs }) => {
    const comments = tagged<CommentsPayload>(valuesOf(inputs, 'notes'), 'kommentare').flatMap(
      (p) => p.kommentare,
    );
    if (comments.length === 0 && (context.hints ?? []).length === 0) {
      throw new Error('Keine Kommentare angekommen.');
    }
    const r = hintTable(comments, {
      spur: context.track ?? null,
      positionen: context.existing,
      bestehend: context.hints ?? [],
    });
    const payload: HintsPayload = { kind: 'hinweise', zeilen: r.zeilen, bericht: r.bericht };
    return { notes: [payload] };
  },
});
