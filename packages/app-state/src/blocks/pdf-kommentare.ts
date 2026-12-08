import { oneHeldFile, readComments } from '../module-results-run.js';
import type { CommentsPayload } from '../module-results.js';
import { defineBehaviour } from './behaviour.js';

export const pdfKommentareBehaviour = defineBehaviour('pdf-kommentare', {
  wireTo: ['hinweistabelle'],
  runner: (context) => async ({ instance }) => {
    const file = oneHeldFile(context, instance.id, instance.config, 'PDF- oder Anmerkungsdatei');
    const r = await readComments(
      file,
      context.existing.filter((p) => !p.flags.isRemoved).map((p) => p.oz),
    );
    if (!r.ok) throw new Error(r.fehler);
    const payload: CommentsPayload = {
      kind: 'kommentare',
      datei: file.name,
      kommentare: r.ergebnis.kommentare,
      bericht: r.ergebnis.bericht,
    };
    return { notes: [payload] };
  },
});
