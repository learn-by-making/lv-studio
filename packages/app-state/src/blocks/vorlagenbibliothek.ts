import { chosenEntries, chosenEntryIds, libraryProposals } from '../areas/templates-run.js';
import { defineBehaviour } from './behaviour.js';

/**
 * Retired (KA2.7): the library is in the Eigene Einstellungen and „Übernehmen“ chooses from it. A
 * project that has the block keeps it, and it runs as before.
 */
export const vorlagenbibliothekBehaviour = defineBehaviour('vorlagenbibliothek', {
  // Proposals into the LV.
  wireTo: ['lv'],
  /**
   * The chosen entries (config `eintraege`, entry ids) as proposals with a
   * missing quantity and no price; text blocks on `text`. Reads the own
   * library from the store (`kontext.zustand`).
   */
  runner: (context) => ({ instance }) => {
    const ids = chosenEntryIds(instance.config);
    if (ids.length === 0) throw new Error('Keine Vorlage gewählt (Einträge der Bibliothek).');
    const { result, texte: texts } = libraryProposals(chosenEntries(ids, context.state?.().library));
    return {
      ...(result.proposals.length > 0 ? { positions: [result] } : {}),
      ...(texts.length > 0 ? { text: texts } : {}),
    };
  },
});
